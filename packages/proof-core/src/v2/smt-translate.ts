// SMT-LIB 翻译层（spec §7.2）。判定域：Real/Int 上的线性算术（Real×Real 乘积交 QF_NRA）；
// 域外一律 refuse（失败方向保守——refuse 在上层落 unknown，永不静默判绿）。
//
// 域约定（语义 pin）：ℕ = Int 且 ≥1（题库区间列 [0,1/n] 隐含 n 从 1 起）；ℤ 同；ℚ/ℝ → Real。
// 指标区间代数（Task 5）：context 里 eq(指标名, interval) 定义原子经 extractIntervalDefs 提取为
// defs（不再断言）；subset(Iₐ,I_b) / in(x,Iₐ) 按各自端点开闭展开为端点比较；比较原子两侧的
// `/` 若分母为域正项则交叉相乘消去（例 2 的 1/(n+1) ≤ 1/n 由此化为线性 Int 算术 n ≤ n+1，
// 真 Z3 才能确定性判绿）。消不动的保留 `/`（/0=0 约定下可能 unknown——失败方向保守）。
import type { Sort, Stmt, Term } from '../types';
import { num, vr } from '../statement';
import { conjuncts } from '../matcher';

// —— 公共接口 ——

export type IntervalClo = 'open' | 'closed' | 'leftOpen' | 'rightOpen';

/** 指标区间定义（extractIntervalDefs 从 context 的 eq(指标名, interval) 原子产出，调用方也可直接注入） */
export interface IntervalDef {
  base: string;
  /** 下标记号：'ₙ'（Unicode）或 '_n'（ASCII）；ₖ/_k 同作占位 */
  indexName: string;
  lo: Term;
  hi: Term;
  clo: IntervalClo;
  /** 同基名重复定义时后覆盖前（附注字段；现库每基名至多一个 def） */
  note?: string;
}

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

// —— SMT 符号转义（终审 C1） ——

/**
 * v2 变量名可含下标 Unicode（x₀/aₙ/Iₙ₊₁，spec §10 走查记法），直译进 SMT 脚本后
 * z3 逐行报 unexpected character 并丢弃该断言——CAD 通道对 spec 自己的记法静默失效。
 * SMT-LIB 的 quoted symbol（|…|）承载任意字符（z3 5.4.1 实测 |x₀| 声明/引用/模型全通）：
 * 纯 [A-Za-z0-9_] 名保持裸写（可读性），其余一律 |name|。账本侧内部状态（intVars/
 * declared 等）仍用裸名，只在脚本产出点经本助手转义。
 */
const smtSym = (name: string): string => (/^[A-Za-z0-9_]+$/.test(name) ? name : `|${name}|`);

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

/**
 * 可作数值项的排序（spec §7.2 判定域）：实数值排序之外的一切对象——数列（Seq：ℕ→ℝ 函数）、
 * 区间列（IntSeq/IntvSeq 族：ℕ→区间 函数）、集合/区间（RSet/Intv 族）、命题——都**不得**
 * 作为算术/关系项进 CAD。曾把它们压成单个 Real 常量：指标从语句体中消失，量词空壳化，
 * 「∃ℝ M, ∀ℕ n, aₙ≤M」这类非永真式被错判 holds（健全性洞，2026-12-03 随裁决 #10 暴露）。
 * 唯一安全出路是 refuse → CAD unknown（上游按无法判定处理，notice 落黄、判断走结构通道）。
 */
const VALUE_SORTS: ReadonlySet<Sort> = new Set(['Real', 'RealPos', 'Rat', 'RatPos', 'Int', 'Nat', 'NatPos']);

/**
 * 项是否整体由实值对象构成（in(·,ℝ) 恒真捷径的准入判定）：变量**严格**查 originSort ∈
 * VALUE_SORTS（未登记不进——捷径在断言数学真理，存疑即拒；内建数集名在首参位置正是
 * var 形对象）；num 实值；const 是数集常量（RSet）→ false；复合项递归（pow 连 exp）；
 * apply/rangeOf/interval/setComp 非数值复合（lim(·) 存在性未知、rng/区间/集概括是集合）→ false。
 */
function isRealValuedTerm(st: TrState, t: Term): boolean {
  switch (t.kind) {
    case 'var': {
      // 严格：未登记变量（内建数集名 ℕ/ℚ/ℤ/ℝ 在首参位置是 var 形对象、非账本值变量）
      // 不得借"按 Real 兜底"进恒真捷径——捷径在断言数学真理，存疑即拒
      const os = st.originSort.get(t.name);
      return os !== undefined && VALUE_SORTS.has(os);
    }
    case 'num': return true;
    case 'const': return false;   // const 是数集常量（RSet）——trTerm 对它作数值项本就 refuse，捷径同口径
    case 'abs': return isRealValuedTerm(st, t.inner);
    case 'binop': return isRealValuedTerm(st, t.left) && isRealValuedTerm(st, t.right);
    case 'pow': return isRealValuedTerm(st, t.base) && isRealValuedTerm(st, t.exp);   // exp 位置也可能是对象项（2**aₙ）
    case 'rangeOf': case 'interval': case 'apply': case 'setComp': return false;
  }
}

// —— 指标区间 defs 提取（Task 5） ——

type IntervalTerm = Extract<Term, { kind: 'interval' }>;

/** 指标下标记法（按序尝试，先长后短）：ₙ/ₖ 与 _n/_k 为占位，₊₁ / +1 为 +1 偏移 */
const IDX_SUFFIX: ReadonlyArray<{ re: RegExp; offset: '+1' | null }> = [
  { re: /^(.+)[ₙₖ]₊₁$/, offset: '+1' },
  { re: /^(.+)_\{[nk]\+1\}$/, offset: '+1' },
  { re: /^(.+)[ₙₖ]$/, offset: null },
  { re: /^(.+?)_[nk]$/, offset: null },
];

/** 名字 → { base, offset }；不匹配指标记法（含 I₁ 等具体下标）→ null */
function splitIndexed(name: string): { base: string; offset: '+1' | null } | null {
  for (const { re, offset } of IDX_SUFFIX) {
    const m = re.exec(name);
    if (m !== null) return { base: m[1]!, offset };
  }
  return null;
}

/** def 的指标变元名（lo/hi 项里被量词绑定的自由变元）：'ₙ'→'n'、'_n'→'n'、'ₖ'→'k'、'_k'→'k' */
function indexVarOf(indexName: string): string {
  if (indexName.startsWith('_')) return indexName.slice(1);
  return indexName === 'ₖ' ? 'k' : 'n';
}

/** eq 原子是否为指标区间定义原子：lhs 是指标名 var（Iₙ/_n 形，无偏移）、rhs 是 interval 项 */
function intervalDefAtom(s: Stmt): { base: string; indexName: string; rhs: IntervalTerm } | null {
  if (!(s.kind === 'atom' && s.pred === 'eq')) return null;
  const l = s.args[0];
  const r = s.args[1];
  if (l === undefined || r === undefined || l.kind !== 'var' || r.kind !== 'interval') return null;
  const split = splitIndexed(l.name);
  // 定义点只收无偏移下标（eq(Iₙ₊₁, …) 不是定义原子——偏移无从在端点项中表达 → 留给 eq 翻译 refuse）
  if (split === null || split.offset !== null) return null;
  return { base: split.base, indexName: l.name.slice(split.base.length), rhs: r };
}

/** 深访语句树里的全部原子（and/or/implies/not/量词体逐层下探） */
function walkAtoms(s: Stmt, f: (a: Stmt) => void): void {
  switch (s.kind) {
    case 'atom': f(s); return;
    case 'and': case 'or': s.parts.forEach((p) => walkAtoms(p, f)); return;
    case 'implies': walkAtoms(s.antecedent, f); walkAtoms(s.consequent, f); return;
    case 'not': walkAtoms(s.inner, f); return;
    case 'forall': case 'exists': walkAtoms(s.body, f); return;
  }
}

/** 剔除已被 defs 消费的 eq(指标名, interval) 定义原子（仅沿顶层 and 合取结构下探）；全空 → null */
function stripIntervalDefs(s: Stmt): Stmt | null {
  if (intervalDefAtom(s) !== null) return null;
  if (s.kind === 'and') {
    const parts = s.parts.map(stripIntervalDefs).filter((p): p is Stmt => p !== null);
    if (parts.length === 0) return null;
    return parts.length === 1 ? parts[0]! : { kind: 'and', parts };
  }
  return s;
}

/** 扫描 context 语句树提取指标区间定义（eq(指标名, interval)）；同基名后者覆盖前者并附注 */
export function extractIntervalDefs(context: Stmt[]): IntervalDef[] {
  const order: string[] = [];
  const byBase = new Map<string, IntervalDef>();
  for (const s of context) {
    walkAtoms(s, (a) => {
      const d = intervalDefAtom(a);
      if (d === null) return;
      const prev = byBase.get(d.base);
      byBase.set(d.base, {
        base: d.base,
        indexName: d.indexName,
        lo: d.rhs.lo,
        hi: d.rhs.hi,
        clo: d.rhs.clo ?? 'closed',
        ...(prev !== undefined ? { note: '同基名重复定义：后者覆盖前者' } : {}),
      });
      if (prev === undefined) order.push(d.base);
    });
  }
  return order.map((b) => byBase.get(b)!);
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
  /** 指标区间 defs（基名 → def；同基名后者覆盖） */
  defs: Map<string, IntervalDef>;
  /** 当前打开的量词绑定名栈（指标区间端点算术取栈顶为指标 SMT 名） */
  quantStack: string[];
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
  const sym = smtSym(name);
  st.declarations.push(`(declare-const ${sym} ${dom})`);
  if (dom === 'Int') st.declarations.push(`(assert (>= ${sym} 1))`);
  else if (POS_REAL_SORTS.has(sort)) st.declarations.push(`(assert (> ${sym} 0))`);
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
  interval: '区间项（区间仅在 eq 定义 / in / subset 中消费，不可作算术项）',
};

/** 项 → SMT 片段 */
function trTerm(st: TrState, t: Term): string {
  switch (t.kind) {
    case 'var': {
      // 函数/集合语义对象不得作数值项（VALUE_SORTS 注）：数列/区间列/集合变量在语句体里
      // 被压成单个常量 = 指标消失、量词空壳化，判定结果不健全 → refuse
      const os = st.originSort.get(t.name);
      if (os !== undefined && !VALUE_SORTS.has(os)) {
        throw new TranslateRefuse(`超出判定域：${t.name}（${os}）是函数/集合语义对象，不可作数值项参与判定`);
      }
      if (!st.declared.has(t.name)) {
        // 自由变量兜底：调用方 sortEnv 未登记（如 Task 5 的 sortEnv={} 场景）按 Real 兜底声明
        declareVar(st, t.name, 'Real', 'Real');
      }
      return smtSym(t.name);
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

// —— 指标区间端点解析（Task 5） ——

const loClosed = (clo: IntervalClo): boolean => clo === 'closed' || clo === 'rightOpen';
const hiClosed = (clo: IntervalClo): boolean => clo === 'closed' || clo === 'leftOpen';

/** 用法名 → def（基名匹配即可，ₖ 与 ₙ 同作指标占位）；记法不支持 / 无此基名 → null */
function matchIndexed(st: TrState, name: string): IntervalDef | null {
  const split = splitIndexed(name);
  if (split === null) return null;
  return st.defs.get(split.base) ?? null;
}

/** 把 def 项里的指标变元替换为指标项（当前量词绑定名 / (+ 绑定名 1)）；setComp 深处不代换 */
function subIndex(t: Term, idxVar: string, idxTerm: Term): Term {
  switch (t.kind) {
    case 'var': return t.name === idxVar ? idxTerm : t;
    case 'num': case 'const': return t;
    case 'abs': return { kind: 'abs', inner: subIndex(t.inner, idxVar, idxTerm) };
    case 'binop': return { kind: 'binop', op: t.op, left: subIndex(t.left, idxVar, idxTerm), right: subIndex(t.right, idxVar, idxTerm) };
    case 'rangeOf': return { kind: 'rangeOf', seq: subIndex(t.seq, idxVar, idxTerm) };
    case 'interval': return { kind: 'interval', lo: subIndex(t.lo, idxVar, idxTerm), hi: subIndex(t.hi, idxVar, idxTerm), ...(t.clo !== undefined ? { clo: t.clo } : {}) };
    case 'pow': return { kind: 'pow', base: subIndex(t.base, idxVar, idxTerm), exp: subIndex(t.exp, idxVar, idxTerm) };
    case 'apply': return { kind: 'apply', f: subIndex(t.f, idxVar, idxTerm), arg: subIndex(t.arg, idxVar, idxTerm) };
    case 'setComp': return t;
  }
}

/** 当前指标项：用量词栈顶绑定名（指标区间用法必须位于量词体内，否则保守 refuse） */
function currentIndexTerm(st: TrState, offset: '+1' | null): Term {
  const v = st.quantStack[st.quantStack.length - 1];
  if (v === undefined) throw new TranslateRefuse('指标区间用法缺少量词指标：subset/in 须在绑定指标变量的 ∀/∃ 体内');
  const base = vr(v, 'Int');
  return offset === null ? base : { kind: 'binop', op: 'plus', left: base, right: num('1') };
}

/** resolveBounds：用法名 + def → 端点项（指标已按当前量词代换，Iₙ₊₁ → 端点含 (+ n 1)）与 clo */
function resolveBounds(st: TrState, usage: string, def: IntervalDef): { lo: Term; hi: Term; clo: IntervalClo } {
  // 嵌套量词下指标归属有歧义（栈顶绑定名未必是 def 的指标绑定，会静默顶替产生语义错误的
  // 端点比较）→ 保守 refuse；现库单指标形状不可达（Review fix round 1）
  if (st.quantStack.length > 1) {
    throw new TranslateRefuse('嵌套量词下的指标区间不支持（保守拒绝）');
  }
  const split = splitIndexed(usage);
  if (split === null) throw new TranslateRefuse(`指标区间名记法不支持：${usage}（支持 Iₙ / Iₙ₊₁ / I_n / I_{n+1}）`);
  const idxTerm = currentIndexTerm(st, split.offset);
  const idxVar = indexVarOf(def.indexName);
  return { lo: subIndex(def.lo, idxVar, idxTerm), hi: subIndex(def.hi, idxVar, idxTerm), clo: def.clo };
}

// —— 域内除法消解（Task 5） ——
// 比较原子（lt/le/gt/ge）两侧 `/` 的分母若为「域正项」（Int 域变量恒 ≥1、正数字面量、
// (+ 域变量 字面量)、全正系数的线性组合），两边同乘该分母即可消去（正分母同向乘，不等号
// 方向不变）。eq/ne 不消（等式两边乘会引入增根——保守）。消不动的（分母非域正项、pow 底数
// 含除法、消解后会造 Int×变量混合积）保留 `/`——/0=0 约定下可能 unknown，永不静默判绿。

/** 项是否为「域正项」（结构可证 > 0；不 provable → false 保守） */
function isDomPosTerm(st: TrState, t: Term): boolean {
  switch (t.kind) {
    case 'num': return Number(t.value) > 0;
    case 'var': return st.intVars.has(t.name);   // Int 域变量按声明不变式恒 ≥1
    case 'binop':
      if (t.op === 'plus') return isDomPosTerm(st, t.left) && isDomPosTerm(st, t.right);
      if (t.op === 'times') {
        const lPos = t.left.kind === 'num' && Number(t.left.value) > 0;
        const rPos = t.right.kind === 'num' && Number(t.right.value) > 0;
        return (lPos && isDomPosTerm(st, t.right)) || (rPos && isDomPosTerm(st, t.left));
      }
      return false;
    default: return false;
  }
}

/** 收集项内全部 `/` 的分母项（含嵌套） */
function divSites(t: Term, acc: Term[]): void {
  switch (t.kind) {
    case 'binop':
      if (t.op === 'div') acc.push(t.right);
      divSites(t.left, acc);
      divSites(t.right, acc);
      return;
    case 'abs': divSites(t.inner, acc); return;
    case 'pow': divSites(t.base, acc); divSites(t.exp, acc); return;
    case 'rangeOf': divSites(t.seq, acc); return;
    case 'interval': divSites(t.lo, acc); divSites(t.hi, acc); return;
    default: return;   // var/num/const/apply/setComp
  }
}

function divSitesOf(t: Term): Term[] {
  const acc: Term[] = [];
  divSites(t, acc);
  return acc;
}

/** 项结构相等（分母匹配用；仅覆盖算术项形，其余形返回 false 保守） */
function termEqual(a: Term, b: Term): boolean {
  if (a.kind !== b.kind) return false;
  switch (a.kind) {
    case 'var': return a.name === (b as typeof a).name;
    case 'num': return a.value === (b as typeof a).value;
    case 'const': return a.name === (b as typeof a).name;
    case 'binop': {
      const bb = b as typeof a;
      return a.op === bb.op && termEqual(a.left, bb.left) && termEqual(a.right, bb.right);
    }
    case 'abs': return termEqual(a.inner, (b as typeof a).inner);
    case 'pow': {
      const bb = b as typeof a;
      return termEqual(a.base, bb.base) && termEqual(a.exp, bb.exp);
    }
    default: return false;
  }
}

/** 乘法构造 + 平凡化（×0 → 原字面量 0、×1 → 另一侧；不重排因子序） */
function mulSimp(a: Term, b: Term): Term {
  if (a.kind === 'num' && Number(a.value) === 0) return a;
  if (b.kind === 'num' && Number(b.value) === 0) return b;
  if (a.kind === 'num' && Number(a.value) === 1) return b;
  if (b.kind === 'num' && Number(b.value) === 1) return a;
  return { kind: 'binop', op: 'times', left: a, right: b };
}

/** t·d 且把 t 内分母恰为 d 的除法站点消去；pow 底数含该除法 → null（(a^e)·d 消不入底数） */
function mulByClear(st: TrState, t: Term, d: Term): Term | null {
  if (t.kind === 'binop' && t.op === 'div') {
    if (termEqual(t.right, d)) return t.left;   // (a/d)·d → a（a 内残余除法站点留待后续/保留）
    const inner = mulByClear(st, t.left, d);
    return inner === null ? null : { kind: 'binop', op: 'div', left: inner, right: t.right };   // (a/e)·d → (a·d)/e
  }
  if (t.kind === 'binop' && t.op === 'times') {
    // d 只乘一次：乘在含除法站点的那一侧（两侧都无站点 → 整体乘 d）
    if (divSitesOf(t.left).some((x) => termEqual(x, d))) {
      const li = mulByClear(st, t.left, d);
      return li === null ? null : mulSimp(li, t.right);
    }
    if (divSitesOf(t.right).some((x) => termEqual(x, d))) {
      const ri = mulByClear(st, t.right, d);
      return ri === null ? null : mulSimp(t.left, ri);
    }
    return mulSimp(t, d);
  }
  if (t.kind === 'binop' && (t.op === 'plus' || t.op === 'minus')) {
    const l = mulByClear(st, t.left, d);
    if (l === null) return null;
    const r = mulByClear(st, t.right, d);
    return r === null ? null : { kind: 'binop', op: t.op, left: l, right: r };
  }
  if (t.kind === 'abs') {
    const inner = mulByClear(st, t.inner, d);
    return inner === null ? null : { kind: 'abs', inner };
  }
  if (t.kind === 'pow') {
    if (divSitesOf(t.base).some((x) => termEqual(x, d))) return null;
    return mulSimp(t, d);
  }
  return mulSimp(t, d);   // var/num/const
}

/** trTerm 的 * 线性检查镜像：项里是否出现 Int×变量混合积（消解结果若触发则放弃消解） */
function tripsIntNonlinear(st: TrState, t: Term): boolean {
  if (t.kind === 'binop' && t.op === 'times') {
    if (mentionsAnyVar(t.left) && mentionsAnyVar(t.right)
      && (mentionsIntVar(st, t.left) || mentionsIntVar(st, t.right))) return true;
    return tripsIntNonlinear(st, t.left) || tripsIntNonlinear(st, t.right);
  }
  if (t.kind === 'binop') return tripsIntNonlinear(st, t.left) || tripsIntNonlinear(st, t.right);
  if (t.kind === 'abs') return tripsIntNonlinear(st, t.inner);
  if (t.kind === 'pow') return tripsIntNonlinear(st, t.base) || tripsIntNonlinear(st, t.exp);
  return false;
}

/** lt/le/gt/ge 两侧同乘全部域正分母（迭代至站点消尽/不可消）；消不动或会造非法乘积 → 原样 */
function clearDivAtom(st: TrState, l: Term, r: Term): { l: Term; r: Term } {
  const dens: Term[] = [];
  for (const t of [l, r]) {
    for (const d of divSitesOf(t)) {
      if (isDomPosTerm(st, d) && !dens.some((x) => termEqual(x, d))) dens.push(d);
    }
  }
  if (dens.length === 0 || dens.length > 8) return { l, r };
  let cl: Term | null = l;
  let cr: Term | null = r;
  for (const d of dens) {
    cl = cl === null ? null : mulByClear(st, cl, d);
    cr = cr === null ? null : mulByClear(st, cr, d);
    if (cl === null || cr === null) return { l, r };
  }
  if (cl === null || cr === null) return { l, r };
  if (tripsIntNonlinear(st, cl) || tripsIntNonlinear(st, cr)) return { l, r };
  return { l: cl, r: cr };
}

/** 比较项构造：先域内除法消解再翻 SMT（subset/in 端点与普通比较原子共用） */
function clearCmp(st: TrState, rel: 'lt' | 'le', l: Term, r: Term): string {
  const c = clearDivAtom(st, l, r);
  return `(${REL_OP[rel]} ${trTerm(st, c.l)} ${trTerm(st, c.r)})`;
}

// —— 原子翻译 ——

function trAtom(st: TrState, pred: string, args: Term[]): string {
  if (pred === 'lt' || pred === 'le' || pred === 'gt' || pred === 'ge') {
    const l = args[0];
    const r = args[1];
    if (l === undefined || r === undefined) throw new TranslateRefuse(`超出判定域：${pred} 实参数不对`);
    // 域内除法消解：正分母交叉相乘（gt/ge 先按 pred 直译再消，方向由 REL_OP 承担）
    const c = clearDivAtom(st, l, r);
    return `(${REL_OP[pred]} ${trTerm(st, c.l)} ${trTerm(st, c.r)})`;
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
      // 指标区间成员（Task 5）：两端点按各自 clo 夹 x
      if (S.kind !== 'var') throw new TranslateRefuse('超出判定域：in 第二实参须为数集/区间名');
      const def = matchIndexed(st, S.name);
      if (def === null) {
        throw new TranslateRefuse(`超出判定域：in(·, ${S.name}) 既非内建数集也非已定义指标区间`);
      }
      const b = resolveBounds(st, S.name, def);
      const lo = clearCmp(st, loClosed(b.clo) ? 'le' : 'lt', b.lo, l);
      const hi = clearCmp(st, hiClosed(b.clo) ? 'le' : 'lt', l, b.hi);
      return `(and ${lo} ${hi})`;
    }
    if (setName === 'ℝ') {
      // 域即 Real，恒真——但仅当首参整体是实值对象：项内含函数/集合语义变量（aₙ∈ℝ 类，
      // 类型错语）或非数值复合项（lim(aₙ)∈ℝ、rng(aₙ)∈ℝ——存在性未知/是集合）→ 恒真捷径
      // 不适用，refuse（健全性同 VALUE_SORTS，2026-12-03：曾无条件 true 使 aₙ∈ℝ 误判绿）
      if (!isRealValuedTerm(st, l)) {
        throw new TranslateRefuse('超出判定域：in(·,ℝ) 首参含函数/集合语义对象，恒真捷径不适用');
      }
      return 'true';
    }
    if (l.kind === 'var' && st.intVars.has(l.name)) return 'true';   // Int 域变量：ℕ=ℤ=Int≥1、Int⊂ℚ⊂ℝ，域已承担
    // ℚ 成员：Rat 排序变量按 ℚ→ℝ 嵌入约定视为有理数（域声明承担）；其余 Real 项 refuse
    if (setName === 'ℚ' && l.kind === 'var') {
      const os = st.originSort.get(l.name);
      if (os !== undefined && RAT_SORTS.has(os)) return 'true';
    }
    throw new TranslateRefuse(`${setName} 成员约束超出 Real 域：in(·, ${setName}) 不可在 Real 域判定`);
  }
  if (pred === 'subset') {
    // 指标区间包含（Task 5）：A ⊆ B ⇔ loB ≤ loA ∧ hiA ≤ hiB，
    // A 闭端碰 B 开端 → 该端严格 <（闭端点落入开端须真属于）。
    const A = args[0];
    const B = args[1];
    if (A === undefined || B === undefined || A.kind !== 'var' || B.kind !== 'var') {
      throw new TranslateRefuse('超出判定域：subset 实参须为指标区间名（Iₙ 形 var）');
    }
    const defA = matchIndexed(st, A.name);
    const defB = matchIndexed(st, B.name);
    if (defA === null || defB === null) {
      throw new TranslateRefuse(`指标区间未定义：${defA === null ? A.name : B.name}（基名无 defs 提取，或下标形不支持）`);
    }
    const bA = resolveBounds(st, A.name, defA);
    const bB = resolveBounds(st, B.name, defB);
    const lo = clearCmp(st, loClosed(bA.clo) && !loClosed(bB.clo) ? 'lt' : 'le', bB.lo, bA.lo);
    const hi = clearCmp(st, hiClosed(bA.clo) && !hiClosed(bB.clo) ? 'lt' : 'le', bA.hi, bB.hi);
    return `(and ${lo} ${hi})`;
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
  // 指标区间端点算术取栈顶为当前指标 SMT 名（内层量词遮蔽外层）
  st.quantStack.push(s.var);
  let inner: string;
  try {
    inner = dropGuard ? (guard!.rest === null ? 'true' : trStmt(st, guard!.rest)) : trStmt(st, s.body);
  } finally {
    st.quantStack.pop();
  }
  // Int 域下限随量词内联：binder 遮蔽全局声明时 (>= v 1) 仍精确成立（词法上不依赖全局断言）
  const sym = smtSym(s.var);
  const wrapped = dom === 'Int'
    ? (s.kind === 'forall' ? `(=> (>= ${sym} 1) ${inner})` : `(and (>= ${sym} 1) ${inner})`)
    : inner;
  const out = `(${s.kind} ((${sym} ${dom})) ${wrapped})`;
  return out;
}

// —— 主流程 ——

/** 构建完整脚本片段；域外抛 TranslateRefuse */
function buildScript(input: TranslateInput): { declarations: string[]; assertions: string[] } {
  const st: TrState = {
    intVars: new Set(),
    originSort: new Map(),
    declared: new Map(),
    defs: new Map(),
    quantStack: [],
    declarations: [],
    assertions: [],
  };
  // 0. 指标区间 defs：调用方注入 + context/premises 提取（同基名后者覆盖前者）——
  //    premises 侧提取与 satisfiable 的取 defs 口径一致（灰前提的定义原子同样可承载 defs）
  for (const d of [...input.defs, ...extractIntervalDefs(input.context), ...extractIntervalDefs(input.premises)]) {
    st.defs.set(d.base, d);
  }
  // 1. 域声明：sortEnv 变量经 classifySorts 装桶（单一分类出处，Int → (>= v 1)，见 declareVar 注）
  const { realVars, intVars } = classifySorts(input.sortEnv);
  for (const v of intVars) declareVar(st, v, 'Int', input.sortEnv[v]!);
  for (const v of realVars) declareVar(st, v, 'Real', input.sortEnv[v]!);
  // 2. 断言：context 与 premises 的 eq(指标名, interval) 定义原子都已被 defs 消费、不再断言
  //    （区间项超出判定域；Task 8 走查例 2：账级 judge 把构造语句的 Iₙ.init 黄性质同时放
  //    context 与 premises——premises 侧不同样剥定义原子则整条蕴含查询 refuse → unknown，
  //    CAD 通道被误伤。defs 提取本就覆盖 premises（satisfiable ② 注），消费协议两侧一致）
  //    conclusion 存在 → ¬结论（蕴含检查化为前提∧¬结论的不可满足）
  for (const s of [...input.context, ...input.premises]) {
    const stripped = stripIntervalDefs(s);
    if (stripped !== null) st.assertions.push(`(assert ${trStmt(st, stripped)})`);
  }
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
