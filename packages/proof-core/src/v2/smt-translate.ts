// SMT-LIB 翻译层（spec §7.2）。判定域：Real/Int 上的线性算术（Real×Real 乘积交 QF_NRA）；
// 域外一律 refuse（失败方向保守——refuse 在上层落 unknown，永不静默判绿）。
//
// 域约定（语义 pin）：ℕ = Int 且 ≥1（题库区间列 [0,1/n] 隐含 n 从 1 起）；ℤ 同；ℚ/ℝ → Real。
// 本任务（Task 4）不处理指标区间：defs 字段留空，subset / in(x, 指标名) 统一抛
// 「待 Task 5」refuse——Task 5 实装后删除对应分支。
import type { Sort, Stmt, Term } from '../types';
import { num } from '../statement';
import { conjuncts } from '../matcher';

// —— 公共接口 ——

export type IntervalClo = 'open' | 'closed' | 'leftOpen' | 'rightOpen';

/** 指标区间定义（Task 5 的 extractIntervalDefs 产出；本任务允许空数组、不消费） */
export interface IntervalDef { base: string; indexName: string; lo: Term; hi: Term; clo: IntervalClo }

export interface TranslateInput {
  sortEnv: Record<string, Sort>;
  defs: IntervalDef[];
  context: Stmt[];
  premises: Stmt[];
  conclusion?: Stmt;
}

export type TranslateResult =
  | { kind: 'ok'; declarations: string[]; assertions: string[] }   // SMT-LIB 片段（不含 check-sat）
  | { kind: 'refuse'; reason: string };

/** 内部控制流：翻译器深处抛出，translateAudit 统一 catch 转 refuse（不会泄漏部分产物） */
class TranslateRefuse extends Error {
  constructor(reason: string) { super(reason); this.name = 'TranslateRefuse'; }
}

// —— 内建数集与排序桶 ——

/** 内建数集：ℕ/ℤ 走 Int 域（下限 1），ℚ/ℝ 走 Real 域（min=null 无下限断言） */
const BUILTIN_SETS: Record<string, { smt: 'Int' | 'Real'; min: number | null }> = {
  'ℕ': { smt: 'Int', min: 1 },
  'ℤ': { smt: 'Int', min: 1 },
  'ℚ': { smt: 'Real', min: null },
  'ℝ': { smt: 'Real', min: null },
};

/** Int 域排序：Nat/NatPos/Int 一律 Int 且 ≥1 */
const INT_SORTS: ReadonlySet<Sort> = new Set(['Nat', 'NatPos', 'Int']);
/** 正 Real 排序：RealPos/RatPos → Real + (> v 0) */
const POS_REAL_SORTS: ReadonlySet<Sort> = new Set(['RealPos', 'RatPos']);
const RAT_SORTS: ReadonlySet<Sort> = new Set(['Rat', 'RatPos']);

/** 域分类（spec §7.2 域表）：Nat/NatPos/Int → intVars；其余排序（Real/Rat/RatPos/…）→ realVars */
export function classifySorts(sortEnv: Record<string, Sort>): { realVars: string[]; intVars: string[] } {
  const realVars: string[] = [];
  const intVars: string[] = [];
  for (const [name, sort] of Object.entries(sortEnv)) {
    if (INT_SORTS.has(sort)) intVars.push(name);
    else realVars.push(name);
  }
  return { realVars, intVars };
}

// —— 翻译器状态 ——

interface TrState {
  /**
   * Int 域变量名（含量词绑定）。名字级不变式：凡在此集合的名字必有全局
   * (declare-const v Int) + (assert (>= v 1))——绑定 Int 变量按设计也是全局声明，
   * 故成员关系无需随量词退出恢复（Task 5 的域正项判定直接按名字查）。
   */
  intVars: Set<string>;
  /** 变量原始排序（ℚ 成员判定：Rat 排序变量按 ℚ→ℝ 嵌入约定视为有理数） */
  originSort: Map<string, Sort>;
  /** 已产出 declare-const 的变量 → 域（跨域遮蔽 → refuse） */
  declared: Map<string, 'Int' | 'Real'>;
  declarations: string[];
  assertions: string[];
}

/**
 * 声明变量并按域加下限断言。
 * 域下限 1（spec §7.2 + 语义 pin）：ℕ/ℤ/Int 域一律 (>= v 1)——题库区间列 [0,1/n] 在 n≥0
 * 会遇 /0（/0 约定下不可判）。若用户要求 ℕ 含 0，改此处为 (>= v 0)，例 2 将不可判。
 */
function declareVar(st: TrState, name: string, dom: 'Int' | 'Real', sort: Sort): void {
  const prev = st.declared.get(name);
  if (prev !== undefined) {
    if (prev !== dom) {
      // 同名变量两次进入不同域（病态双绑定）：翻译方案无法同时成立，保守 refuse
      throw new TranslateRefuse(`变量遮蔽跨域：${name} 已按 ${prev} 声明，又按 ${dom} 使用`);
    }
    return;
  }
  st.declared.set(name, dom);
  if (dom === 'Int') st.intVars.add(name);
  st.originSort.set(name, sort);
  st.declarations.push(`(declare-const ${name} ${dom})`);
  if (dom === 'Int') st.declarations.push(`(assert (>= ${name} 1))`);
  else if (POS_REAL_SORTS.has(sort)) st.declarations.push(`(assert (> ${name} 0))`);
}

// —— 项翻译 ——

/** 项是否含任一变量（* 线性检查的「因子含变量」判定） */
function mentionsAnyVar(t: Term): boolean {
  switch (t.kind) {
    case 'var': return true;
    case 'num': case 'const': return false;
    case 'abs': return mentionsAnyVar(t.inner);
    case 'binop': return mentionsAnyVar(t.left) || mentionsAnyVar(t.right);
    case 'rangeOf': return mentionsAnyVar(t.seq);
    case 'interval': return mentionsAnyVar(t.lo) || mentionsAnyVar(t.hi);
    case 'pow': return mentionsAnyVar(t.base) || mentionsAnyVar(t.exp);
    case 'apply': return true;
    case 'setComp': return true;
  }
}

/** 项是否含 Int 域变量（isVarInvolved：沿 Term 递归查名字 ∈ intVars） */
function mentionsIntVar(st: TrState, t: Term): boolean {
  switch (t.kind) {
    case 'var': return st.intVars.has(t.name);
    case 'num': case 'const': return false;
    case 'abs': return mentionsIntVar(st, t.inner);
    case 'binop': return mentionsIntVar(st, t.left) || mentionsIntVar(st, t.right);
    case 'rangeOf': return mentionsIntVar(st, t.seq);
    case 'interval': return mentionsIntVar(st, t.lo) || mentionsIntVar(st, t.hi);
    case 'pow': return mentionsIntVar(st, t.base) || mentionsIntVar(st, t.exp);
    case 'apply': case 'setComp': return false;   // 此类项在 trTerm 处已 refuse，不会再到达
  }
}

/**
 * 项的 SMT 静态类型：含 Real 变量（或 Int/Real 混合，SMT 自动提升）→ Real；
 * 仅 Int 变量与整数字面量 → Int。除法分支用它决定 to_real 提升（SMT `/` 在 Int 实参上是整除）。
 */
function smtTypeOf(st: TrState, t: Term): 'Int' | 'Real' {
  switch (t.kind) {
    case 'var': return st.intVars.has(t.name) ? 'Int' : 'Real';
    // 整数字面量 → Int；小数字面量（v2 lexer 接受 /^\d+(\.\d+)?/，parse.ts）→ Real——
    // to_real 定义在 Int→Real，对 0.5 施加会产出 sort 错误的脚本
    case 'num': return /^-?\d+$/.test(t.value) ? 'Int' : 'Real';
    case 'binop': {
      const l = smtTypeOf(st, t.left);
      const r = smtTypeOf(st, t.right);
      return l === 'Real' || r === 'Real' ? 'Real' : 'Int';
    }
    case 'abs': return smtTypeOf(st, t.inner);
    case 'pow': return smtTypeOf(st, t.base);   // 非负整数次幂不改变域
    default: return 'Real';   // const/apply/rangeOf/interval/setComp 会在 trTerm 处 refuse
  }
}

const BIN_OP: Record<'plus' | 'minus' | 'times' | 'div', string> = { plus: '+', minus: '-', times: '*', div: '/' };
const REL_OP: Record<'lt' | 'le' | 'gt' | 'ge', string> = { lt: '<', le: '<=', gt: '>', ge: '>=' };

const TERM_KIND_DESC: Record<string, string> = {
  const: '数集常量项',
  apply: '函数应用项（FUNCS：lim/sup/inf/… 超越域）',
  rangeOf: 'rangeOf 项（∑/∏ 域）',
  setComp: '集合概括项',
  interval: '区间项（指标区间由 Task 5 接管）',
};

/** 项 → SMT 片段 */
function trTerm(st: TrState, t: Term): string {
  switch (t.kind) {
    case 'var': {
      if (!st.declared.has(t.name)) {
        // 自由变量兜底：调用方 sortEnv 未登记（如 Task 5 的 sortEnv={} 场景）按 Real 兜底声明
        declareVar(st, t.name, 'Real', 'Real');
      }
      return t.name;
    }
    case 'num':
      return t.value;
    case 'binop': {
      if (t.op === 'times') {
        // 线性检查只在 `*` 处做（`**` 变量指数已在 pow 分支拒绝）：Int 变量出现在乘积两端
        // 均含变量（(* n n)、(* x n) 混合积——Int×Real 线性判定外）→ refuse；
        // Int×常量（2*n）线性 ✓；Real×Real 变量积交 QF_NRA ✓。 refuse 方向保守。
        if (mentionsAnyVar(t.left) && mentionsAnyVar(t.right)
          && (mentionsIntVar(st, t.left) || mentionsIntVar(st, t.right))) {
          throw new TranslateRefuse('ℕ/ℤ 域非线性：Int 变量出现在乘积两因子（Int×Real 混合积超出线性判定域）');
        }
      }
      const l = trTerm(st, t.left);
      const r = trTerm(st, t.right);
      if (t.op === 'div') {
        // SMT `/` 在 Int 实参上是整除（total 语义），数学语义要 Real 除法——
        // Int 型实参一律 to_real 提升。/0=0 约定：Z3 对 /0 给 total 解释（记 0）；
        // 本翻译不加分母非零守卫（域内除法消解由 Task 5 承担），未消分母只可能导致
        // unknown/反例——永不静默判绿。
        const lSmt = smtTypeOf(st, t.left) === 'Int' ? `(to_real ${l})` : l;
        const rSmt = smtTypeOf(st, t.right) === 'Int' ? `(to_real ${r})` : r;
        return `(/ ${lSmt} ${rSmt})`;
      }
      return `(${BIN_OP[t.op]} ${l} ${r})`;
    }
    case 'pow': {
      // 整数次幂 → 多项式连乘（spec §7.2：`**` 整数次幂进）；分数/小数/负数/含变量指数 → refuse。
      // 指数上限 64：连乘展开是 O(n) 项的乘积树，超大字面量指数会拖死翻译器——
      // 64 次以上的多项式早超出线性/NRA 判定域，保守 refuse。
      const n = t.exp.kind === 'num' && /^[0-9]+$/.test(t.exp.value) ? Number(t.exp.value) : null;
      if (n === null || n > 64) {
        throw new TranslateRefuse(`超越/非线性指数：** 指数须为非负整数字面量且 ≤64（得 ${t.exp.kind === 'num' ? t.exp.value : t.exp.kind}）`);
      }
      // 展开为 * 链后走统一 binop 路径——Int 底数自然计入 * 线性检查（n·n 在 Int 域 refuse）
      let acc: Term | null = null;
      for (let i = 0; i < n; i++) acc = acc === null ? t.base : { kind: 'binop', op: 'times', left: acc, right: t.base };
      return acc === null ? '1' : trTerm(st, acc);   // n=0 → 1
    }
    case 'abs': {
      // |x| 机械展开（spec §7.2：无需学生分支）
      const x = trTerm(st, t.inner);
      return `(ite (>= ${x} 0) ${x} (- ${x}))`;
    }
    default: {
      // const/apply/rangeOf/setComp/interval：判定域外
      const desc = TERM_KIND_DESC[t.kind] ?? t.kind;
      throw new TranslateRefuse(`超出判定域：${desc}`);
    }
  }
}

// —— 原子翻译 ——

function trAtom(st: TrState, pred: string, args: Term[]): string {
  if (pred === 'lt' || pred === 'le' || pred === 'gt' || pred === 'ge') {
    const l = args[0];
    const r = args[1];
    if (l === undefined || r === undefined) throw new TranslateRefuse(`超出判定域：${pred} 实参数不对`);
    return `(${REL_OP[pred]} ${trTerm(st, l)} ${trTerm(st, r)})`;
  }
  if (pred === 'eq') {
    const l = args[0];
    const r = args[1];
    if (l === undefined || r === undefined) throw new TranslateRefuse('超出判定域：eq 实参数不对');
    return `(= ${trTerm(st, l)} ${trTerm(st, r)})`;
  }
  if (pred === 'ne') {
    const l = args[0];
    const r = args[1];
    if (l === undefined || r === undefined) throw new TranslateRefuse('超出判定域：ne 实参数不对');
    return `(not (= ${trTerm(st, l)} ${trTerm(st, r)}))`;
  }
  if (pred === 'in') {
    const l = args[0];
    const S = args[1];
    if (l === undefined || S === undefined) throw new TranslateRefuse('超出判定域：in 实参数不对');
    // 内建数集解析为 var('ℕ', RSet) 形（parse/audit 同约定）
    const setName = S.kind === 'var' && S.name in BUILTIN_SETS ? S.name : null;
    if (setName === null) {
      // in(x, 指标区间名)——Task 5 接管后删除该抛出
      throw new TranslateRefuse('区间成员待 Task 5');
    }
    if (setName === 'ℝ') return 'true';   // 域即 Real，恒真
    if (l.kind === 'var' && st.intVars.has(l.name)) return 'true';   // Int 域变量：ℕ=ℤ=Int≥1、Int⊂ℚ⊂ℝ，域已承担
    // ℚ 成员：Rat 排序变量按 ℚ→ℝ 嵌入约定视为有理数（域声明承担）；其余 Real 项 refuse
    if (setName === 'ℚ' && l.kind === 'var') {
      const os = st.originSort.get(l.name);
      if (os !== undefined && RAT_SORTS.has(os)) return 'true';
    }
    throw new TranslateRefuse(`${setName} 成员约束超出 Real 域：in(·, ${setName}) 不可在 Real 域判定`);
  }
  if (pred === 'subset') {
    // 指标区间包含——Task 5 接管后删除该抛出
    throw new TranslateRefuse('区间代数待 Task 5：subset');
  }
  if (pred === 'covered' || pred === 'coveredAll') {
    throw new TranslateRefuse(`族并语法未支持：${pred}`);
  }
  throw new TranslateRefuse(`超出判定域：未知谓词 ${pred}`);
}

// —— 守卫识别（canon 形：∀v imp(in(v,S), body) / ∃v and(in(v,S), body…)） ——

/**
 * 若 body 顶带被绑定变量 v 的内建数集守卫则返回 { setName, rest }，否则 null。
 * ∀ 形取 implies 前件；∃ 形在 and 合取支中找（conjuncts 展平嵌套 and）。
 */
function builtinGuardOf(body: Stmt, v: string): { setName: string; rest: Stmt | null } | null {
  const guardSetName = (s: Stmt): string | null => {
    if (!(s.kind === 'atom' && s.pred === 'in')) return null;
    const l = s.args[0];
    const S = s.args[1];
    if (l === undefined || S === undefined) return null;
    if (l.kind !== 'var' || l.name !== v || S.kind !== 'var') return null;
    return S.name in BUILTIN_SETS ? S.name : null;
  };
  if (body.kind === 'implies') {
    const setName = guardSetName(body.antecedent);
    return setName !== null ? { setName, rest: body.consequent } : null;
  }
  if (body.kind === 'and') {
    const parts = conjuncts(body);
    const idx = parts.findIndex((p) => guardSetName(p) !== null);
    if (idx < 0) return null;
    const setName = guardSetName(parts[idx]!)!;
    const rest = parts.filter((_, i) => i !== idx);
    return { setName, rest: rest.length === 0 ? null : rest.length === 1 ? rest[0]! : { kind: 'and', parts: rest } };
  }
  return null;
}

// —— Stmt 翻译 ——

function trStmt(st: TrState, s: Stmt): string {
  switch (s.kind) {
    case 'atom':
      return trAtom(st, s.pred, s.args);
    case 'and':
      return `(and ${s.parts.map((p) => trStmt(st, p)).join(' ')})`;
    case 'or':
      return `(or ${s.parts.map((p) => trStmt(st, p)).join(' ')})`;
    case 'implies':
      return `(=> ${trStmt(st, s.antecedent)} ${trStmt(st, s.consequent)})`;
    case 'not':
      return `(not ${trStmt(st, s.inner)})`;
    case 'forall':
    case 'exists':
      return trQuant(st, s);
    default: {
      // 运行期畸形 AST（如 Term 混入 Stmt 位置）——保守 refuse，不崩溃
      throw new TranslateRefuse(`超出判定域：不可翻译的语句形 ${String((s as { kind?: string }).kind)}`);
    }
  }
}

/** 量词：绑定变量域分类 → 声明 → 守卫消解 → 翻译体 */
function trQuant(st: TrState, s: { kind: 'forall' | 'exists'; var: string; sort: Sort; body: Stmt }): string {
  const guard = builtinGuardOf(s.body, s.var);
  const guardSet = guard !== null ? BUILTIN_SETS[guard.setName] : undefined;
  // 域分类：typed Int 排序（Nat/NatPos/Int）或 Int 型内建集守卫（canon 的 in(v,ℕ/ℤ) 前件）→ Int；否则 Real
  const dom: 'Int' | 'Real' = INT_SORTS.has(s.sort) || guardSet?.smt === 'Int' ? 'Int' : 'Real';
  declareVar(st, s.var, dom, s.sort);
  // 守卫已由域声明承担：ℕ/ℤ 守卫（域=Int≥1）与 ℝ 守卫（域=Real）直接丢弃不再翻译；
  // ℚ 守卫不丢（Real 域上并非恒真）——留在体内由 in 原子规则判定（Rat 变量 true、否则 refuse）
  const dropGuard = guard !== null && (guard.setName === 'ℝ' || guardSet?.smt === 'Int');
  const inner = dropGuard ? (guard!.rest === null ? 'true' : trStmt(st, guard!.rest)) : trStmt(st, s.body);
  // Int 域下限随量词内联：binder 遮蔽全局声明时 (>= v 1) 仍精确成立（词法上不依赖全局断言）
  const wrapped = dom === 'Int'
    ? (s.kind === 'forall' ? `(=> (>= ${s.var} 1) ${inner})` : `(and (>= ${s.var} 1) ${inner})`)
    : inner;
  const out = `(${s.kind} ((${s.var} ${dom})) ${wrapped})`;
  return out;
}

// —— 主流程 ——

/** 构建完整脚本片段；域外抛 TranslateRefuse */
function buildScript(input: TranslateInput): { declarations: string[]; assertions: string[] } {
  const st: TrState = {
    intVars: new Set(),
    originSort: new Map(),
    declared: new Map(),
    declarations: [],
    assertions: [],
  };
  // 1. 域声明：sortEnv 变量经 classifySorts 装桶（单一分类出处，Int → (>= v 1)，见 declareVar 注）
  const { realVars, intVars } = classifySorts(input.sortEnv);
  for (const v of intVars) declareVar(st, v, 'Int', input.sortEnv[v]!);
  for (const v of realVars) declareVar(st, v, 'Real', input.sortEnv[v]!);
  // 2. 断言：context、premises 逐条；conclusion 存在 → ¬结论（蕴含检查化为前提∧¬结论的不可满足）
  for (const s of input.context) st.assertions.push(`(assert ${trStmt(st, s)})`);
  for (const s of input.premises) st.assertions.push(`(assert ${trStmt(st, s)})`);
  if (input.conclusion !== undefined) st.assertions.push(`(assert (not ${trStmt(st, input.conclusion)}))`);
  return { declarations: st.declarations, assertions: st.assertions };
}

/** 翻译审计查询为 SMT-LIB 片段（不含 check-sat）；域外 → refuse（上层落 unknown） */
export function translateAudit(input: TranslateInput): TranslateResult {
  try {
    return { kind: 'ok', ...buildScript(input) };
  } catch (e) {
    if (e instanceof TranslateRefuse) return { kind: 'refuse', reason: e.message };
    throw e;
  }
}
