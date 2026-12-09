// 结构一致工具箱（spec §6.0）：§2 六条 + 规则 7/8 + 背景规则 sup_least / seq_nonempty
import type { Stmt, Term } from '../types';
import { alphaEqualSym, alphaTermEqual, substStmt, normalizeStmt, freeTermVars, freeStmtVars } from '../matcher';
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

/**
 * 自由子项收集（裁决 #17，规则 7 专用）：与 subStmtTerms 同一遍历序，但带**绑定器集**——
 * forall/exists 下探体时把量词变量加入集（嵌套量词递归累积），项只在「不含绑定器集内变量」时入列；
 * 复合项含绑定变量（如 ∀ℕ n, aₙ≤n+1 的 n+1）整体不入列，其闭子项（1）照常入列。
 * 动因：规则 7 取**事实**的子项作 ∃ 的见证，哑变量不是「上下文已有的具体项」——W = ∀ℕ n, aₙ≤n 的 n
 * 是 Nat 排序（过 #16 实数值守卫），代入 ∃M, ∀ℕ n, aₙ≤M 得 ∀n, aₙ≤n＝W 自身（subst 只查 map 键遮蔽、
 * alphaTerm 按名比对，哑变量被 target 的内层 ∀n 捕获）→ 「存在引入（M:=n）」；而 W 不蕴含有界（aₙ=n−1 反例）。
 * setComp 的 v 是项内绑定器：freeTermVars 已排除它，故 setComp 项按其真自由变量判定。
 * 规则 6 的候选（cands = subStmtTerms(target)）**仍用旧函数**——那里候选是 target 的子项、被代进事实的
 * 量词位置，含哑变量是合法的（走查例 1 步骤 9 的 m 即靶命题内层 ∃ 的见证）；规则 6 自裁决 #21 起在比较循环内
 * 另挂两道候选卫生守卫（实数值项 + 不与事实体绑定器撞名），见 matchEstablished 规则 6 注释。
 */
export function freeSubStmtTerms(s: Stmt): Term[] {
  const acc: Term[] = [];
  const walk = (x: Stmt, bound: ReadonlySet<string>): void => {
    switch (x.kind) {
      case 'atom': x.args.forEach((t) => freeSubTermsOf(t, bound, acc)); break;
      case 'and': case 'or': x.parts.forEach((p) => walk(p, bound)); break;
      case 'implies': walk(x.antecedent, bound); walk(x.consequent, bound); break;
      case 'not': walk(x.inner, bound); break;
      case 'forall': case 'exists': walk(x.body, new Set(bound).add(x.var)); break;
    }
  };
  walk(s, new Set());
  return acc;
}

function freeSubTermsOf(t: Term, bound: ReadonlySet<string>, acc: Term[]): void {
  if (!freeTermVars(t).some((v) => bound.has(v))) acc.push(t);
  switch (t.kind) {
    case 'abs': freeSubTermsOf(t.inner, bound, acc); break;
    case 'binop': freeSubTermsOf(t.left, bound, acc); freeSubTermsOf(t.right, bound, acc); break;
    case 'pow': freeSubTermsOf(t.base, bound, acc); freeSubTermsOf(t.exp, bound, acc); break;
    case 'rangeOf': freeSubTermsOf(t.seq, bound, acc); break;
    case 'interval': freeSubTermsOf(t.lo, bound, acc); freeSubTermsOf(t.hi, bound, acc); break;
    case 'apply': freeSubTermsOf(t.f, bound, acc); freeSubTermsOf(t.arg, bound, acc); break;
    default: break;
  }
}

/**
 * 语句内全部绑定变量名（裁决 #17 同名检查、#18 事实侧检查共用）：forall/exists 的量词变量（递归）+ 项内 setComp 的 v。
 * 见证项的自由变量若与此集同名，代入 target.body 时会被内层绑定器捕获（subst 对量词体只查 map 键遮蔽、
 * 不改名；aₙ 等下标不透明名更无法靠改名规避）——这是「见证须自由于来源事实」之外的第二道保险：
 * n 在另一事实 F2 中自由（如规则 8 激活的 ℕ 见证变量）仍会被 target 的 ∀n 捕获。
 * 规则 7 对两侧各查一次：target.body 的集（#17，见证代入前的过滤）与**每个被匹配事实**的集（#18，
 * 比较循环内按配对查——alphaEqualSym 把 inst 的绑定器映射到事实的绑定器上，见证里的自由 x 会按名
 * 撞上事实的绑定 x）。
 */
function binderNames(s: Stmt, acc: Set<string>): void {
  switch (s.kind) {
    case 'atom': s.args.forEach((t) => termBinderNames(t, acc)); break;
    case 'and': case 'or': s.parts.forEach((p) => binderNames(p, acc)); break;
    case 'implies': binderNames(s.antecedent, acc); binderNames(s.consequent, acc); break;
    case 'not': binderNames(s.inner, acc); break;
    case 'forall': case 'exists': acc.add(s.var); binderNames(s.body, acc); break;
  }
}

function termBinderNames(t: Term, acc: Set<string>): void {
  switch (t.kind) {
    case 'abs': termBinderNames(t.inner, acc); break;
    case 'binop': termBinderNames(t.left, acc); termBinderNames(t.right, acc); break;
    case 'pow': termBinderNames(t.base, acc); termBinderNames(t.exp, acc); break;
    case 'rangeOf': termBinderNames(t.seq, acc); break;
    case 'interval': termBinderNames(t.lo, acc); termBinderNames(t.hi, acc); break;
    case 'apply': termBinderNames(t.f, acc); termBinderNames(t.arg, acc); break;
    case 'setComp': acc.add(t.v.name); binderNames(t.body, acc); break;
    default: break;
  }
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
    // 裁决 #21（规则 6 候选卫生——#16/#18 在规则 6 一侧的对偶；终审 I1）：候选 t 是 **target 的子项**，被代进事实的
    // 量词位置。此前不查排序也不查撞名，两洞（先于本分支，BASE 3645a68 均已复现）：
    // (a) 候选须为**实数值项**（isRealValuedWitness，与规则 7 的 #16 守卫同一判据）：FA = (ℝ M) ∀ℕ n, aₙ≤M 的断言闭包
    //     ∀M∀n. aₙ≤M 对每个 M 都成立——假命题（提案 #12「M 当形参」）；以 Seq 排序项 aₙ₊₁ 实例化 M 得 ∀n, aₙ≤aₙ₊₁，
    //     正是 mono_bounded 条件②——没写单调性也拿到 lim(aₙ)=L（黄前提可入池，裁决 #8）。
    // (b) 候选的自由变量不得与**事实体**的绑定器撞名（binderNames，#18 事实侧检查的对偶）：subst 对量词体只查代入表
    //     键遮蔽、不改名，候选里名为 y 的变量落进事实体的 ∃y 辖域即被捕获——∀ℝ v, ∃ℝ y, v<y 以 target 自己的绑定
    //     变量 y 实例化 v 得 ∃y, y<y ＝ target 自身，假命题被「推出」（judge 染绿）。
    //     **前置「v 在事实体内自由出现」不可省**：v 不在体内出现时代入恒等、无捕获；不带前置会误杀空洞全称的合法
    //     承载（theoremfn.test ⑩⑪㉜：F1 = ∀k, aₙ∈ℕ ⟹ ∀n, … 的 k 不在体内，候选 n 恰与 F1 内层 ∀n 撞名）。
    // 不换成 freeSubStmtTerms(target)：候选含 target 的绑定变量是合法的（走查例 1 步骤 9 的 m 是 target 内层 ∃ 的见证；
    // 「∀v.B(v) ⊢ ∃d.B(d)」是合法推理形）——守卫只拦非实数值项与按名捕获。
    const fb6 = new Set<string>();
    if (freeStmtVars(f.stmt.body).includes(v)) binderNames(f.stmt.body, fb6);
    for (const t of cands) {
      if (fb6.size > 0 && freeTermVars(t).some((w) => fb6.has(w))) continue;   // (b) #18 的对偶
      if (!isRealValuedWitness(t)) continue;                                     // (a) #16 的对偶
      let inst = substStmt(f.stmt.body, { [v]: t });
      if (inst.kind === 'implies') {
        const g = inst.antecedent;
        if (trivialGuard(g, sortOf) || (depth < GUARD_DEPTH_MAX && matchEstablished(g, facts, st, depth + 1) !== null)) inst = inst.consequent;
      }
      if (alphaEqualSym(target, inst)) return { propId: f.propId, via: `全称消去（${v}:=${termKey(t)}）` };
    }
  }
  // 规则 7：存在引入（target 本身是 ∃，由具体事实充当例子）。
  // 见证候选取自**事实**的子项（简报原稿误用 target 子项）——spec §6.0 规则 7：
  // "上下文已有具体项 t（现有变量或表达式）使 P(t) 可结构匹配"，例子只能来自上下文事实
  // （如 ∃t,t∈ℕ 由事实 1∈ℕ 消解，见证 1 不在 target 的子项里）。
  // 裁决 #16：见证须为**实数值项**（isRealValuedWitness，与 boundShape 的 isRealValuedBound 同口径：
  // 值排序 / num / abs·binop·pow 递归，拒 const·apply·rangeOf·interval·setComp）。此前不查排序，
  // ∀ℕ n, aₙ≤aₙ₊₁（单调条件）的 Seq 排序项 aₙ₊₁ 会顶替 ∃ℝ M 的见证——P(aₙ₊₁) 正是该事实自身，
  // 「只给单调、不给有界」即 mono_bounded/sup(seq) 过前提关且染蓝（aₙ=n 是反例）。
  // 裁决 #17（同根第二洞——哑变量不是具体项）：见证须为**被匹配事实的自由子项**，两道守卫——
  // ① 候选改用 freeSubStmtTerms（带绑定器集）：事实内绑定的变量（forall/exists 量词变量，含嵌套；复合项
  //    含绑定变量如 n+1 同拒）不入候选。#16 的排序守卫挡不住它：W = ∀ℕ n, aₙ≤n 的 n 是 Nat 排序，
  //    代入 ∃M, ∀ℕ n, aₙ≤M 得 ∀n, aₙ≤n＝W 自身（subst 只查 map 键遮蔽、alphaTerm 按名比对，哑变量被
  //    target 的内层 ∀n 捕获），而 W 不蕴含有界（aₙ=n−1 反例）；
  // ② 同名检查（双保险）：见证项的自由变量与 target.**body** 内层绑定变量（binderNames）同名 → 跳过——
  //    n 在另一事实 F2 中自由（如规则 8 激活的 ℕ 见证变量）仍会被 target 的 ∀n 捕获。
  //    不查 target 自己的 v：见证若是事实里自由的同名变量 M，代入 {M: M} 是恒等代入，健全。
  // 不加 isRealValuedBound 的「≠ 量词变量 v」检查：那里的 v 是 boundShape 所在语句自己的哑变量；
  // 这里要求的是见证自由于**来源事实**（①②），与是否和 target 的 v 同名无关。
  // 保留：num 见证（1∈A 对 ∃t:Real，Nat 的 1 对 Real 目标）、Real 变量见证（sup 输出 s.p=∀ℕ n, aₙ≤s 的 s）、
  // 事实里自由的账本变量 M（∀n, aₙ≤M 对 ∃M′, ∀n, aₙ≤M′，恒等代入）。
  // 裁决 #18（同根第三洞——**事实侧**绑定器捕获，#17 ② 的对偶）：上面两道守卫都只看 target 一侧；但
  // alphaEqualSym(inst, f.stmt) 把 inst 的绑定器（继承自 target.body，如 ∀t）映射到**被匹配事实**的绑定器
  //（如 ∀x）上，此后见证里名为 x 的**自由**变量按名与事实的**绑定** x 比对（matcher alphaTerm：
  // (m[a.name] ?? a.name) === b.name，m 无 'x' 键 → 恒比原名）→ 命中：E2 = x∈A（x 自由）+ U = ∀x, x∈A ⟹ x≤x
  // 两条恒真式 → ∃M, ∀t, t∈A ⟹ t≤M 命中 {U, 存在引入（M:=x）}（inst = ∀t, t∈A ⟹ t≤x 被当成 U 自身）；
  // 反模型 A=ℕ、x=1：两事实皆真而 A 无界。α 改名关不住（aₙ 等下标不透明名）。
  // 守卫：内层比较循环对每个 (t, f) 配对查 freeTermVars(t) ∩ binderNames(f.stmt) ≠ ∅ → 跳过、不比较
  //（各事实的绑定器集按 facts 下标预计算一次，不随见证数重算）。严格保守：被匹配事实若真在谈论见证里的
  // 自由变量 x，x 在该事实中必是**自由**出现（parse 拒绝量词绑定器与账本变量撞名），不会触发守卫；
  // 触发的只会是按名混淆的配对。可达性低（学生须在 x 入账本前写下恒真式），但先于本分支存在。
  if (target.kind === 'exists') {
    const v = target.var;
    const wits: Term[] = [];
    const factBinders: ReadonlySet<string>[] = [];   // 与 facts 同下标：该事实内全部绑定变量名（裁决 #18）
    for (const f of facts) {
      wits.push(...freeSubStmtTerms(f.stmt));
      const fb = new Set<string>();
      binderNames(f.stmt, fb);
      factBinders.push(fb);
    }
    const innerBinders = new Set<string>();
    binderNames(target.body, innerBinders);
    const realWits = wits.filter((t) => isRealValuedWitness(t) && !freeTermVars(t).some((w) => innerBinders.has(w)));
    for (const t of realWits) {
      const inst = substStmt(target.body, { [v]: t });
      const tFree = freeTermVars(t);
      for (let i = 0; i < facts.length; i++) {
        // 裁决 #18：见证的自由变量与**被匹配事实**的绑定变量同名 → 按名比对会被事实的绑定器「捕获」，不比较
        if (tFree.some((w) => factBinders[i]!.has(w))) continue;
        const f = facts[i]!;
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
 * 审查修复（Ruling P5）：boundShape 的 bound X 须为**实数值项**——否则 ∀ℕ n, aₙ≤aₙ₊₁（单调递增条件，
 * mono_bounded 流程里与 s.p 并存）会被当成「aₙ 以 aₙ₊₁ 为上界」，s≤aₙ₊₁ 假阳性。判据两条：
 * ① X 不含**量词变量 v**（∀ℕ n, aₙ≤n 的 bound 是哑变量 n）；② 递归遍历，每个 var 的 sort ∈ VALUE_SORTS
 *（aₙ₊₁ 的下标含 n 但引擎视为不透明名，「v 出现」抓不到，须靠排序判）。复合项递归；
 * const/apply/rangeOf/interval/setComp 非实数值项 → 拒（与 smt-translate 的 isRealValuedTerm 同口径）。
 * P5 时只挂指标形两支；裁决 #17 起成员支 / ℕ 哨兵支同挂（四支同口径）。
 */
const VALUE_SORTS: ReadonlySet<Sort> = new Set(['Real', 'RealPos', 'Rat', 'RatPos', 'Int', 'Nat', 'NatPos']);

/**
 * 实数值项判定（单一递归，两处共用，裁决 #16 起；与 smt-translate 的同名函数同口径，同样不跨模块 import，
 * 差别是这里 var 的排序取 Term 自带 sort 字段——boundShape 是纯函数，不查账本）：
 * num 通过；var 交 varOk 判定；abs/binop/pow（含指数）递归；const/apply/rangeOf/interval/setComp 非实数值项 → 拒。
 * 两个调用方只差 varOk：
 * - isRealValuedBound（boundShape 四支的 bound 守卫，Ruling P5 + 裁决 #17）：另拒量词变量 v 本身；
 * - isRealValuedWitness（matchEstablished 规则 7 的见证守卫，裁决 #16；规则 6 的候选守卫，裁决 #21）：只查排序。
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

/** boundShape 用：另拒量词变量 v（∀ℕ n, aₙ≤n / ∀t∈A ⟹ t≤t+1 的 bound 含哑变量 v，不是上界）——判据自 Ruling P5 起逐字不变，裁决 #17 起四支同挂 */
function isRealValuedBound(x: Term, v: string): boolean {
  return isRealValuedTerm(x, (y) => y.name !== v && VALUE_SORTS.has(y.sort));
}

/**
 * 规则 7 见证用（裁决 #16）／规则 6 候选用（裁决 #21，#16 的对偶）：项 t 须为实数值项。
 * 规则 7 不加 isRealValuedBound 的「≠ 量词变量」检查——规则 7 的 v 是 **target** 的绑定变量；见证是否为
 *「具体项」不取决于它与 v 是否同名，而取决于它是否自由于来源事实（裁决 #17，由 freeSubStmtTerms +
 * 同名检查把关）：事实里自由的同名变量 M 作见证健全（恒等代入），事实内绑定的 M 则在 freeSubStmtTerms
 * 处即被剔除。规则 6 同理不查「≠ 事实的量词变量 v」：候选若是 target 里自由的同名变量，代入 {v: v} 是
 * 恒等代入；候选是否合法由「实数值」与「不与事实体绑定器撞名」两道守卫把关（matchEstablished 规则 6 注释）。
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
 * **四支的 bound X 均须为实数值项且不含量词变量 v**（isRealValuedBound，审查修复 Ruling P5 + 裁决 #17）：
 * 指标形两支自 Ruling P5 起；旧成员支 / ℕ 哨兵支自裁决 #17 起（T3 遗留收口）——恒真式 ∀t, t∈A ⟹ t≤t+1
 * / ∀ℕ t, t≤t+1 曾被提取为「上界形」（bound = t+1），与学生自由项 t+1 同名即配对 → s≤t+1 假阳性；
 * sup_least 要求 X 是 A 的（与 t 无关的）实数上界，X 含 v 时该语句只是逐点平凡式。
 * 集键取序列项 aₙ 这个 Term 本身——与成员形 in(t, aₙ) 的集键同为 aₙ，两形交叉配对可行。
 * 只认 le（s 是上界 ⟹ s≤X 对 x 取 ≤ 才健全；`<` 不认——s 可能等于上界）。
 */
function boundShape(s: Stmt): { set: Term; bound: Term } | null {
  if (s.kind !== 'forall') return null;
  const v = s.var;
  const body = s.body;
  if (body.kind === 'atom' && body.pred === 'le' && body.args.length === 2) {
    const [l, r] = body.args;
    // ℕ 哨兵支：∀v, v≤X（裁决 #17 起挂守卫：X 须为实数值项且不含 v）
    if (l!.kind === 'var' && l.name === v) return isRealValuedBound(r!, v) ? { set: { kind: 'var', name: `ℕ(${v})`, sort: 'RSet' }, bound: r! } : null;
    if (isSeqVar(l!) && isRealValuedBound(r!, v)) return { set: l!, bound: r! };   // 指标形裸原子（未 canon）：∀v, aₙ≤X
    return null;
  }
  if (body.kind === 'implies') {
    const ante = body.antecedent;
    if (ante.kind === 'atom' && ante.pred === 'in' && ante.args[0]!.kind === 'var' && ante.args[0]!.name === v) {
      const cons = body.consequent;
      if (cons.kind === 'atom' && cons.pred === 'le' && cons.args.length === 2) {
        // 成员支：∀v, v∈A ⟹ v≤X（裁决 #17 起挂守卫：X 须为实数值项且不含 v）
        if (cons.args[0]!.kind === 'var' && cons.args[0]!.name === v) {
          return isRealValuedBound(cons.args[1]!, v) ? { set: ante.args[1]!, bound: cons.args[1]! } : null;
        }
        // 指标形 canon 后：∀v, v∈ℕ ⟹ aₙ≤X（前件须是内建数集 ℕ，普通集合的前件不走此支；X 须为实数值项）
        if (isNatSet(ante.args[1]!) && isSeqVar(cons.args[0]!) && isRealValuedBound(cons.args[1]!, v)) {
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

/**
 * 条件变体生成（机制与数学依据见上方 STRICT_OF 前的说明）。**仅前提关调用，勿入 judge**：唯一调用方是
 * theoremfn.ts 的函数型步骤③与判定型前提侧；判断语句、矛盾语句、反证、证毕一律不得调用——那里 < 与 ≤
 * 的区分是本质的（negationPair 互否判定、sup_least 只认 le）。
 *
 * @internal 本函数经 `export * from './audit'` 出现在包 API 面上，但不是给外部或其它判定入口用的公共
 * 接口（终审 M5）；包外调用一律视为误用。
 */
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
