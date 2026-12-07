// 结构一致工具箱（spec §6.0）：§2 六条 + 规则 7/8 + 背景规则 sup_least / seq_nonempty
import type { Stmt, Term } from '../types';
import { alphaEqualSym, alphaTermEqual, substStmt, normalizeStmt } from '../matcher';
import { vr } from '../statement';
import type { LedgerState } from './types';
import type { Sort } from '../types';
import { assertedForm } from './types';

export interface EstablishedFact { propId: string; owner?: string; stmt: Stmt }

export function establishedFacts(st: LedgerState): EstablishedFact[] {
  const out: EstablishedFact[] = [];
  for (const id of st.order) {
    const p = st.props[id]!;
    if (p.color !== 'gray') out.push({ propId: id, owner: p.owner, stmt: assertedForm(p) });
  }
  return out;
}

export function termKey(t: Term): string {
  switch (t.kind) {
    case 'var': return t.name;
    case 'num': return t.value;
    case 'const': return t.name;
    case 'abs': return `|${termKey(t.inner)}|`;
    case 'binop': {
      const sym = { plus: '+', minus: '-', times: '*', div: '/' }[t.op];
      return `(${termKey(t.left)}${sym}${termKey(t.right)})`;
    }
    case 'pow': return `${termKey(t.base)}**${termKey(t.exp)}`;
    case 'rangeOf': return `rng(${termKey(t.seq)})`;
    case 'interval': return `${t.clo === 'open' || t.clo === 'leftOpen' ? '(' : '['}${termKey(t.lo)},${termKey(t.hi)}${t.clo === 'open' || t.clo === 'rightOpen' ? ')' : ']'}`;
    case 'apply': return `${termKey(t.f)}(${termKey(t.arg)})`;
    case 'setComp': return `{${t.v.name}|…}`;
  }
}

function subTermsOf(t: Term, acc: Term[]): void {
  acc.push(t);
  switch (t.kind) {
    case 'abs': subTermsOf(t.inner, acc); break;
    case 'binop': subTermsOf(t.left, acc); subTermsOf(t.right, acc); break;
    case 'pow': subTermsOf(t.base, acc); subTermsOf(t.exp, acc); break;
    case 'rangeOf': subTermsOf(t.seq, acc); break;
    case 'interval': subTermsOf(t.lo, acc); subTermsOf(t.hi, acc); break;
    case 'apply': subTermsOf(t.f, acc); subTermsOf(t.arg, acc); break;
    default: break;
  }
}

export function subStmtTerms(s: Stmt): Term[] {
  const acc: Term[] = [];
  const walk = (x: Stmt): void => {
    switch (x.kind) {
      case 'atom': x.args.forEach((t) => subTermsOf(t, acc)); break;
      case 'and': case 'or': x.parts.forEach(walk); break;
      case 'implies': walk(x.antecedent); walk(x.consequent); break;
      case 'not': walk(x.inner); break;
      case 'forall': case 'exists': walk(x.body); break;
    }
  };
  walk(s);
  return acc;
}

export interface MatchResult { propId: string; via: string }

/**
 * ℕ 约定归一（spec 2.1 注 2）：ℕ/ℤ 排序的量词与"∈ℕ/∈ℤ 前件蕴含"互为同一命题的两种写法。
 * 集合参数的定理模板用成员形式（t∈{A}），学生声明常用排序形式（∀ℕ t）——归一到成员形式后可比
 * （数列参数的 sup/inf 模板——条件自裁决 #10、输出自裁决 #14——直接用指标形式，双方同形可比）。
 * NatPos（ℕ*）与 Nat 同归一（B1，裁决 #11）：引擎语义 ℕ=ℕ*={1,2,…}（语义 pin #1），SMT 层
 * INT_SORTS 早已同等（smt-translate.ts）；同文件 NAT_TRIVIAL/NAT_FAMILY、pretty SORT_ZH 同此约定。
 * 注意：qed.ts 结论组比对不经 canonQuant（用原始 alphaEqualSym）——结论组写 ∃ℕ* 而学生写 ∃ℕ 仍不过，
 * 另案裁决，本归一不改 qed。
 */
export function canonQuant(s: Stmt): Stmt {
  switch (s.kind) {
    case 'forall': case 'exists': {
      if (s.sort === 'Nat' || s.sort === 'NatPos' || s.sort === 'Int') {
        const setName = s.sort === 'Int' ? 'ℤ' : 'ℕ';   // Nat/NatPos → ℕ，Int → ℤ
        const guard: Stmt = { kind: 'atom', pred: 'in', args: [{ kind: 'var', name: s.var, sort: 'Real' }, { kind: 'var', name: setName, sort: 'RSet' }] };
        const inner: Stmt = s.kind === 'forall'
          ? { kind: 'implies', antecedent: guard, consequent: s.body }   // 限制作前件（全称弱化，保持健全）
          : { kind: 'and', parts: [guard, s.body] };                     // 限制作合取（存在强化，防空洞真）
        return { kind: s.kind, var: s.var, sort: 'Real', body: canonQuant(inner) };
      }
      const sort2: Sort = s.sort;   // 上分支已截住 Nat/NatPos/Int，此处恒为原排序（终审 M6：删恒假比较）
      return { kind: s.kind, var: s.var, sort: sort2, body: canonQuant(s.body) };
    }
    case 'atom': return s;
    case 'and': case 'or': return { kind: s.kind, parts: s.parts.map(canonQuant) };
    case 'implies': return { kind: 'implies', antecedent: canonQuant(s.antecedent), consequent: canonQuant(s.consequent) };
    case 'not': return { kind: 'not', inner: canonQuant(s.inner) };
  }
}

/**
 * depth：仅守卫消解递归（规则 6 内对后卫的再匹配）使用的深度上限——
 * 走查例 1 步骤 9 实证：目标 ∃m(m>s-1) 的候选子项 m 使 s.r 的后卫 b>0 代入后变为 m>0，
 * 对它再做规则 6 又会在同一事实同一候选上产出同一后卫 → 无限递归（RangeError）。
 * 深度上限不改变任何「能命中」的匹配（既有 202 用例从不递归），只让不可满足的后卫
 * 保守地视为未消解；走查步骤 9 的正确路径（候选 1：后卫 1>0 平凡真）不受影响。
 */
const GUARD_DEPTH_MAX = 2;

export function matchEstablished(target: Stmt, facts: EstablishedFact[], st: LedgerState, depth = 0): MatchResult | null {
  // 规则 1–3：改名一致 / 关系对称 / 双重否定（alphaEqualSym 内置）
  for (const f of facts) {
    if (alphaEqualSym(target, f.stmt)) return { propId: f.propId, via: '一致' };
  }
  const cands = subStmtTerms(target);
  // 规则 6：全称消去（守卫消解——in 型内建数集后卫按类型约定恒真，num-num 数值后卫数值判定，
  // 其余后卫递归归约；不适用则回退整条比较）
  const isBuiltinSet = (x: Term): boolean => x.kind === 'var' && ['ℕ', 'ℚ', 'ℤ', 'ℝ'].includes(x.name);
  const numVal = (x: Term): number | null => x.kind === 'num' ? Number(x.value) : null;
  // 终审 I3：in(t, 内建数集) 守卫收窄——先前对任意被代项恒真，会把 ℕ 限定的全称实例化到
  // ℝ 排序候选（如 ∀ℕ t,t≤x0 ⟹ x0≥m+1、m 为 ℝ），不健全。改为按被代项排序上下文判定：
  const NAT_FAMILY: Sort[] = ['Nat', 'NatPos', 'Int'];
  // 交接⑤（trivialGuard 收紧）：in(·,ℕ) 的接受集不再并入 Int——ℕ⊆ℤ 不反向，
  // Int 项冒充 ℕ 项剥卫不健全（∀ℕ t 会被实例化到 ℤ 变量）。ℤ 卫只认 Int。
  // 后继闭包（sortOf 的 natish）仍含 Int：n+m 等 ℤ 项保持 Int，供 ℤ 卫剥除。
  const NAT_TRIVIAL: Sort[] = ['Nat', 'NatPos'];
  const RAT_FAMILY: Sort[] = ['Rat', 'RatPos'];
  const SEQ_FAMILY: Sort[] = ['Seq', 'IntSeq', 'IntvSeq', 'IntvSeqOpen', 'IntvSeqClosed'];
  const sortOf = (t: Term): Sort | null => {
    switch (t.kind) {
      case 'var': {
        // 排序上下文：先查账本登记（seq 族按 aₙ 约定落 Real，与 inferSortV2 一致），
        // 未登记时退回解析期嵌入排序（ENV/量词局部；走查 m∈ℕ 见证即走此路）
        const registered = st.vars[t.name]?.sort;
        if (registered !== undefined) return SEQ_FAMILY.includes(registered) ? 'Real' : registered;
        return t.sort;
      }
      case 'num':
        return 'Real';
      case 'binop': {
        if (t.op !== 'plus') return 'Real';
        // 后继闭包：Nat/Int 族项 + 数值字面量/同族项（m+1、n+m）仍是 Nat/Int
        const l = sortOf(t.left); const r = sortOf(t.right);
        const natish = (s: Sort | null): boolean => s !== null && NAT_FAMILY.includes(s);
        if (natish(l) && (t.right.kind === 'num' || natish(r))) return l;
        if (natish(r) && (t.left.kind === 'num' || natish(l))) return r;
        return 'Real';
      }
      default:
        return null;
    }
  };
  const trivialGuard = (g: Stmt, sortOf: (t: Term) => Sort | null): boolean => {
    if (g.kind === 'atom' && g.pred === 'in' && isBuiltinSet(g.args[1]!)) {
      const setName = (g.args[1] as { name: string }).name;
      if (setName === 'ℝ') return true;   // t∈ℝ 恒真
      const s = sortOf(g.args[0]!);
      if (s === null) return false;
      if (setName === 'ℚ') return RAT_FAMILY.includes(s);
      if (setName === 'ℤ') return s === 'Int';            // 交接⑤：ℤ 卫只认 Int
      return NAT_TRIVIAL.includes(s);      // ℕ：Nat/NatPos（交接⑤ 去掉 Int）
    }
    if (g.kind === 'atom' && ['lt', 'le', 'gt', 'ge', 'eq', 'ne'].includes(g.pred) && g.args.length === 2) {
      const a = numVal(g.args[0]!); const b = numVal(g.args[1]!);
      if (a !== null && b !== null) {
        switch (g.pred) { case 'lt': return a < b; case 'le': return a <= b; case 'gt': return a > b; case 'ge': return a >= b; case 'eq': return a === b; case 'ne': return a !== b; }
      }
    }
    return false;
  };
  for (const f of facts) {
    if (f.stmt.kind !== 'forall') continue;
    const v = f.stmt.var;
    for (const t of cands) {
      let inst = substStmt(f.stmt.body, { [v]: t });
      if (inst.kind === 'implies') {
        const g = inst.antecedent;
        if (trivialGuard(g, sortOf) || (depth < GUARD_DEPTH_MAX && matchEstablished(g, facts, st, depth + 1) !== null)) inst = inst.consequent;
      }
      if (alphaEqualSym(target, inst)) return { propId: f.propId, via: `全称消去（${v}:=${termKey(t)}）` };
    }
  }
  // 规则 7：存在引入（target 本身是 ∃，由具体事实充当例子）。
  // 见证候选取自**事实**的全部子项（简报原稿误用 target 子项）——spec §6.0 规则 7：
  // "上下文已有具体项 t（现有变量或表达式）使 P(t) 可结构匹配"，例子只能来自上下文事实
  // （如 ∃t,t∈ℕ 由事实 1∈ℕ 消解，见证 1 不在 target 的子项里）。
  // 裁决 #16：见证须为**实数值项**（isRealValuedWitness，与 boundShape 的 isRealValuedBound 同口径：
  // 值排序 / num / abs·binop·pow 递归，拒 const·apply·rangeOf·interval·setComp）。此前不查排序，
  // ∀ℕ n, aₙ≤aₙ₊₁（单调条件）的 Seq 排序项 aₙ₊₁ 会顶替 ∃ℝ M 的见证——P(aₙ₊₁) 正是该事实自身，
  // 「只给单调、不给有界」即 mono_bounded/sup(seq) 过前提关且染蓝（aₙ=n 是反例）。
  // 不加 isRealValuedBound 的「≠ 量词变量 v」检查：那里的 v 是 boundShape 所在语句自己的哑变量；
  // 这里的 v 是 target 的绑定变量，事实里的同名变量是该事实的自由变量（一个具体的数），作见证健全。
  // 保留：num 见证（1∈A 对 ∃t:Real，Nat 的 1 对 Real 目标）、Real 变量见证（sup 输出 s.p=∀ℕ n, aₙ≤s 的 s）。
  if (target.kind === 'exists') {
    const v = target.var;
    const wits: Term[] = [];
    for (const f of facts) wits.push(...subStmtTerms(f.stmt));
    const realWits = wits.filter(isRealValuedWitness);
    for (const t of realWits) {
      const inst = substStmt(target.body, { [v]: t });
      for (const f of facts) {
        if (alphaEqualSym(inst, f.stmt)) return { propId: f.propId, via: `存在引入（${v}:=${termKey(t)}）` };
      }
    }
  }
  // 规则 8：存在消去（见证变量由该 ∃ 命题激活）
  for (const f of facts) {
    if (f.stmt.kind !== 'exists') continue;
    const w = f.stmt.var;
    const ve = st.vars[w];
    if (ve === undefined || ve.activatedBy !== f.propId) continue;
    const inst = substStmt(f.stmt.body, { [w]: vr(w, ve.sort) });
    if (alphaEqualSym(target, inst)) return { propId: f.propId, via: `存在消去（见证 ${w}）` };
  }
  return null;
}

/** 数列通项 aₙ：按 Term 自带的 sort 字段判 Seq（解析时嵌入；boundShape 是纯函数，不查账本） */
const isSeqVar = (t: Term): boolean => t.kind === 'var' && t.sort === 'Seq';
/** 内建数集 ℕ：parse 约定为 var 形（name 'ℕ'、sort RSet；canonQuant 的 ℕ 守卫同款） */
const isNatSet = (t: Term): boolean => t.kind === 'var' && t.name === 'ℕ' && t.sort === 'RSet';

/**
 * 值排序（与 smt-translate 的 VALUE_SORTS 同口径；本地另立，不跨模块 import）：可作实数值出现的项的变量排序。
 * 审查修复（Ruling P5）：指标形两支的 bound X 须为**实数值项**——否则 ∀ℕ n, aₙ≤aₙ₊₁（单调递增条件，
 * mono_bounded 流程里与 s.p 并存）会被当成「aₙ 以 aₙ₊₁ 为上界」，s≤aₙ₊₁ 假阳性。判据两条：
 * ① X 不含**量词变量 v**（∀ℕ n, aₙ≤n 的 bound 是哑变量 n）；② 递归遍历，每个 var 的 sort ∈ VALUE_SORTS
 *（aₙ₊₁ 的下标含 n 但引擎视为不透明名，「v 出现」抓不到，须靠排序判）。复合项递归；
 * const/apply/rangeOf/interval/setComp 非实数值项 → 拒（与 smt-translate 的 isRealValuedTerm 同口径）。
 */
const VALUE_SORTS: ReadonlySet<Sort> = new Set(['Real', 'RealPos', 'Rat', 'RatPos', 'Int', 'Nat', 'NatPos']);

/**
 * 实数值项判定（单一递归，两处共用，裁决 #16 起；与 smt-translate 的同名函数同口径，同样不跨模块 import，
 * 差别是这里 var 的排序取 Term 自带 sort 字段——boundShape 是纯函数，不查账本）：
 * num 通过；var 交 varOk 判定；abs/binop/pow（含指数）递归；const/apply/rangeOf/interval/setComp 非实数值项 → 拒。
 * 两个调用方只差 varOk：
 * - isRealValuedBound（boundShape 的 bound 守卫，Ruling P5）：另拒量词变量 v 本身；
 * - isRealValuedWitness（matchEstablished 规则 7 的见证守卫，裁决 #16）：只查排序。
 */
function isRealValuedTerm(x: Term, varOk: (y: Extract<Term, { kind: 'var' }>) => boolean): boolean {
  switch (x.kind) {
    case 'num': return true;
    case 'var': return varOk(x);
    case 'abs': return isRealValuedTerm(x.inner, varOk);
    case 'binop': return isRealValuedTerm(x.left, varOk) && isRealValuedTerm(x.right, varOk);
    case 'pow': return isRealValuedTerm(x.base, varOk) && isRealValuedTerm(x.exp, varOk);
    default: return false;   // const / rangeOf / interval / apply / setComp：非实数值项
  }
}

/** boundShape 用：另拒量词变量 v（∀ℕ n, aₙ≤n 的 bound 是哑变量 n，不是上界）——行为与提炼前逐字相同 */
function isRealValuedBound(x: Term, v: string): boolean {
  return isRealValuedTerm(x, (y) => y.name !== v && VALUE_SORTS.has(y.sort));
}

/**
 * 规则 7 见证用：见证 t 须为实数值项（裁决 #16）。不加 isRealValuedBound 的「≠ 量词变量」检查——
 * 规则 7 的 v 是 **target** 的绑定变量，事实里的同名变量是该事实的自由变量（一个具体的数），作见证健全。
 */
function isRealValuedWitness(t: Term): boolean {
  return isRealValuedTerm(t, (y) => VALUE_SORTS.has(y.sort));
}

/**
 * 上界命题形状提取：∀t (t∈A ⟶ t≤X) 或 ∀t∈Nat t≤X → { set, X }；非该形状返回 null。
 * 注：无前件的 ℕ 型分支用哨兵集 `ℕ(${v})` 作集合占位——它不是真实集合项，只用于"两条上界命题
 * 是否同一集合"的比较：比较双方都来自 boundShape，同为 ℕ 哨兵时串一致即视为同集（简报括注）。
 *
 * 指标形（裁决 #14）：数列的上界也写作 ∀ℕ n, aₙ≤X——canon 后为 ∀n∈ℝ, n∈ℕ ⟹ aₙ≤X（前件是内建数集
 * ℕ、结论 le 的首参是 Seq 变量 aₙ；数列参数的 sup 自裁决 #14 起输出此形）。两个分支各扩一条：
 * implies 分支认「in(v, ℕ) ⟹ le(T:Seq, X)」，裸原子分支认「le(T:Seq, X)」（学生文本 ∀ℝ n, aₙ≤X 即此形）。
 * 两支均要求 bound X 为实数值项（isRealValuedBound，审查修复 Ruling P5）。
 * 集键取序列项 aₙ 这个 Term 本身——与成员形 in(t, aₙ) 的集键同为 aₙ，两形交叉配对可行。
 * 只认 le（s 是上界 ⟹ s≤X 对 x 取 ≤ 才健全；`<` 不认——s 可能等于上界）。
 */
function boundShape(s: Stmt): { set: Term; bound: Term } | null {
  if (s.kind !== 'forall') return null;
  const v = s.var;
  const body = s.body;
  if (body.kind === 'atom' && body.pred === 'le' && body.args.length === 2) {
    const [l, r] = body.args;
    if (l!.kind === 'var' && l.name === v) return { set: { kind: 'var', name: `ℕ(${v})`, sort: 'RSet' }, bound: r! };
    if (isSeqVar(l!) && isRealValuedBound(r!, v)) return { set: l!, bound: r! };   // 指标形裸原子（未 canon）：∀v, aₙ≤X
    return null;
  }
  if (body.kind === 'implies') {
    const ante = body.antecedent;
    if (ante.kind === 'atom' && ante.pred === 'in' && ante.args[0]!.kind === 'var' && ante.args[0]!.name === v) {
      const cons = body.consequent;
      if (cons.kind === 'atom' && cons.pred === 'le') {
        if (cons.args[0]!.kind === 'var' && cons.args[0]!.name === v) return { set: ante.args[1]!, bound: cons.args[1]! };
        // 指标形 canon 后：∀v, v∈ℕ ⟹ aₙ≤X（前件须是内建数集 ℕ，普通集合的前件不走此支；X 须为实数值项）
        if (cons.args.length === 2 && isNatSet(ante.args[1]!) && isSeqVar(cons.args[0]!) && isRealValuedBound(cons.args[1]!, v)) {
          return { set: cons.args[0]!, bound: cons.args[1]! };
        }
      }
    }
  }
  return null;
}

/**
 * 背景规则 sup_least（spec §6.0，第三轮裁决 #3 确认）：
 * s 有"A 的上界"性质命题（owner=s）∧ x 有同一 A 的上界性质命题 ⟹ s≤x。
 * 走结构通道而非 CAD——CAD 判不了 ∀t∈A。
 * 上界命题的形状由 boundShape 识别：成员形（∀t, t∈A ⟹ t≤X）与指标形（∀ℕ n, aₙ≤X，裁决 #14）都认，
 * 集键相同即视为同集——数列的 s.p（指标形）可与成员形/指标形的学生上界命题交叉配对。
 * 指标形的 X 须为实数值项（审查修复 Ruling P5：∀ℕ n, aₙ≤aₙ₊₁ 是单调条件，不是上界命题）。
 */
export function supLeastMatch(target0: Stmt, facts0: EstablishedFact[]): MatchResult | null {
  const target = canonQuant(target0);
  const facts = facts0.map((f) => ({ ...f, stmt: canonQuant(f.stmt) }));
  if (target.kind !== 'atom' || target.pred !== 'le' || target.args.length !== 2) return null;
  const [s, x] = target.args;
  const sShape = facts.find((f) => f.owner !== undefined && termKeyOfVar(f.owner) === termKey(s!) && boundShape(f.stmt) !== null);
  if (sShape === undefined) return null;
  const sSet = boundShape(sShape.stmt)!.set;
  const xFact = facts.find((f) => {
    if (f === sShape) return false;
    const sh = boundShape(f.stmt);
    // set/bound 是 **Term**，用项级 alpha 等价（简报原稿误用 alphaEqualSym——它是 Stmt
    // 比较器，switch 无 var/num 等项分支，对 Term 恒返回 undefined → 本函数永远 null）
    return sh !== null && alphaTermEqual(sh.set, sSet) && alphaTermEqual(sh.bound, x!);
  });
  if (xFact === undefined) return null;
  return { propId: sShape.propId, via: 'sup_least（上确界不超过任一同集上界）' };
}

function termKeyOfVar(name: string): string { return name; }

/**
 * 背景规则 seq_nonempty（spec §6.0，2026-12-03 裁决 #9）：
 * 数列对象默认非空——数列按定义对一切指标有项（ℕ 非空），自然语言证明不对这类
 * 平凡存在性作证明。目标 ∃ℝ t, t∈A 且 A 为账本数列变量（Seq）→ 结构满足。
 * 集合/区间列对象不默认（可能为空；IntSeq 虽名含 Seq，人读释名为"闭区间列"），
 * 仍须经规则 7 见证或所给命题承载。
 * 注意：本规则**不计色**（无承重前提，调用方不得借它染色）——仅用于定理函数前提关放行。
 */
const SEQ_NONEMPTY_SORTS: Sort[] = ['Seq'];

export function seqNonemptyMatch(target: Stmt, st: LedgerState): MatchResult | null {
  if (target.kind !== 'exists' || target.sort !== 'Real') return null;
  const body = target.body;
  if (body.kind !== 'atom' || body.pred !== 'in' || body.args.length !== 2) return null;
  const [t, a] = body.args;
  if (t!.kind !== 'var' || t.name !== target.var) return null;   // 须为 ∃t, t∈A 形状
  if (a!.kind !== 'var') return null;
  const sort = st.vars[a.name]?.sort;
  if (sort === undefined || !SEQ_NONEMPTY_SORTS.includes(sort)) return null;
  return { propId: `结构:${a.name}非空`, via: '数列默认非空（背景规则 seq_nonempty）' };
}

/**
 * 条件变体生成（裁决 #15 B2：≤/≥ 正位置逐原子严格化）——**只供定理函数前提关调用**
 * （theoremfn.ts applyTheoremFn 步骤③ / applyJudgedFn 前提侧），不进 matchEstablished 全局比较器：
 * 判断语句里 < 与 ≤ 的区分是本质的（negationPair 互否判定、sup_least 只认 le）。
 *
 * 数学依据：把子式换成逻辑更强的式子，在**单调位置**上整体更强——量词体、∩/∪ 各支、⟹ 右侧。
 * 学生对条件模板写严格形式（`aₙ<M`、`m<aₙ ∩ aₙ<M`）是比模板（`aₙ≤M`、`m≤aₙ ∩ aₙ≤M`）更强的
 * 前提，「所给命题 ⟹ 严格变体 ⟹ 模板」链保持健全，任一变体被承载即条件成立。
 * - 极性：¬ 之下、⟹ 左侧为反调位置，**不替换**（`¬(x≤y)` 换成 `¬(x<y)` 是削弱：≡x>y 变 ≡x≥y）。
 * - 单向：只 ≤→<、≥→>；模板本身是 < 的**不**生成 ≤（≤ε 版 Cauchy 是更弱前提，接受它不健全）。
 * - 逐原子：k 个正位置 ≤/≥ 原子生成 2^k 个变体（子集全枚举，原式居首；不同子集的变体必不同，
 *   无须去重）；k=0 → 仅原式；k>RELAX_MAX_ATOMS 退化为 [原式, 全严格] 两档（注册表最大 k=2，
 *   上限只防将来模板爆炸）。
 * - 项（含 setComp 的 body）不下探：极性在项内无定义；注册表条件模板的 ≤/≥ 都是语句原子。
 * AST 不可变：未改动的原子按引用共享，输入不被修改。
 */
const STRICT_OF: Record<string, string> = { le: 'lt', ge: 'gt' };
const RELAX_MAX_ATOMS = 4;

function isRelaxable(s: Stmt, positive: boolean): boolean {
  // 显式比较而非 `pred in STRICT_OF`：`in` 走原型链（'constructor' in {} 为真），非内建谓词名不得漏进表
  return positive && s.kind === 'atom' && s.args.length === 2 && (s.pred === 'le' || s.pred === 'ge');
}

/** 按前序收集正位置可严格化的原子（与 rewriteStrict 的遍历顺序一致，变体按下标对位） */
function collectRelaxSites(s: Stmt, positive: boolean, out: Stmt[]): void {
  if (isRelaxable(s, positive)) out.push(s);
  switch (s.kind) {
    case 'and': case 'or': s.parts.forEach((p) => collectRelaxSites(p, positive, out)); break;
    case 'implies':
      collectRelaxSites(s.antecedent, !positive, out);
      collectRelaxSites(s.consequent, positive, out);
      break;
    case 'not': collectRelaxSites(s.inner, !positive, out); break;
    case 'forall': case 'exists': collectRelaxSites(s.body, positive, out); break;
    case 'atom': break;
  }
}

/** 按极性重写：正位置 ≤/≥ 原子逐个询问 nextSite()（仅在这些原子处调用，与收集同序）决定是否严格化 */
function rewriteStrict(s: Stmt, positive: boolean, nextSite: () => boolean): Stmt {
  switch (s.kind) {
    case 'atom':
      return isRelaxable(s, positive) && nextSite() ? { ...s, pred: STRICT_OF[s.pred]! } : s;
    case 'and': case 'or':
      return { kind: s.kind, parts: s.parts.map((p) => rewriteStrict(p, positive, nextSite)) };
    case 'implies':
      return {
        kind: 'implies',
        antecedent: rewriteStrict(s.antecedent, !positive, nextSite),
        consequent: rewriteStrict(s.consequent, positive, nextSite),
      };
    case 'not': return { kind: 'not', inner: rewriteStrict(s.inner, !positive, nextSite) };
    case 'forall': case 'exists':
      return { kind: s.kind, var: s.var, sort: s.sort, body: rewriteStrict(s.body, positive, nextSite) };
  }
}

export function relaxVariants(stmt: Stmt): Stmt[] {
  const sites: Stmt[] = [];
  collectRelaxSites(stmt, true, sites);
  const k = sites.length;
  if (k === 0) return [stmt];
  // 每个变体＝一个「哪些原子严格化」的布尔表；k 在上限内按位掩码全枚举（掩码 0 即原式，居首）
  const subsets: boolean[][] = k > RELAX_MAX_ATOMS
    ? [sites.map(() => false), sites.map(() => true)]
    : Array.from({ length: 2 ** k }, (_, mask) => sites.map((_, i) => ((mask >>> i) & 1) === 1));
  return subsets.map((strict) => {
    if (strict.every((s) => !s)) return stmt;   // 掩码 0：原式本体（AST 不可变，按引用共享）
    let i = 0;
    return rewriteStrict(stmt, true, () => strict[i++]!);
  });
}

/** 经典否定互斥（spec §10 机械否定后比对，双向对称） */
export function negationPair(a: Stmt, b: Stmt): boolean {
  const na = normalizeStmt({ kind: 'not', inner: a });
  const nb = normalizeStmt({ kind: 'not', inner: b });
  return alphaEqualSym(na, normalizeStmt(b)) || alphaEqualSym(normalizeStmt(a), nb);
}
