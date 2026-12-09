// v2 命题可读文本（前端右栏/步骤区渲染用；非 LaTeX，纯文本）
import type { Stmt, Term, Sort } from '../types';
import { freeTermVars } from '../matcher';

// Sort 中文名表（终审 M4 单一出处：原 core 只列 7 个数值域、LeftPanel 自持全表含 Seq/Intv 族，
// 两份已漂移。现归一为此处全表并导出——量词域渲染与左栏变量列表同源，右栏公式的
// Seq/Intv 族量词域随之获得中文。全 Record 对 Sort 联合穷尽：将来加 Sort 编译期即逼着补中文）
export const SORT_ZH: Record<Sort, string> = {
  Real: 'ℝ', RealPos: 'ℝ⁺', Rat: 'ℚ', RatPos: 'ℚ⁺', Nat: 'ℕ', NatPos: 'ℕ*', Int: 'ℤ',
  Seq: '数列', RSet: '实数集', IntSeq: '闭区间列', Cover: '覆盖',
  Intv: '区间', IntvOpen: '开区间', IntvClosed: '闭区间',
  IntvSeq: '区间列', IntvSeqOpen: '开区间列', IntvSeqClosed: '闭区间列',
};

const BINOP_SYM: Record<'plus' | 'minus' | 'times' | 'div', string> = { plus: '+', minus: '-', times: '·', div: '/' };
const REL_SYM: Record<string, string> = { lt: '<', le: '≤', gt: '>', ge: '≥', eq: '=', ne: '≠' };

export function termPretty(t: Term): string {
  switch (t.kind) {
    case 'var': return t.name;
    case 'num': return t.value;
    case 'const': return t.name;
    // R2：abs 内层的整项 binop 省最外层括号——|(aₙ-aₘ)| → |aₙ-aₘ|
    case 'abs': return `|${operandPretty(t.inner)}|`;
    case 'binop': {
      const sym = BINOP_SYM[t.op];
      return `(${termPretty(t.left)}${sym}${termPretty(t.right)})`;
    }
    case 'pow': return `${termPretty(t.base)}^${termPretty(t.exp)}`;
    case 'rangeOf': return `rng(${termPretty(t.seq)})`;
    case 'interval': {
      const l = t.clo === 'open' || t.clo === 'leftOpen' ? '(' : '[';
      const r = t.clo === 'open' || t.clo === 'rightOpen' ? ')' : ']';
      return `${l}${termPretty(t.lo)},${termPretty(t.hi)}${r}`;
    }
    case 'apply': return `${termPretty(t.f)}(${termPretty(t.arg)})`;
    // 集合构造器的体由花括号界定辖域，量词可按自然形渲染
    case 'setComp': return `{${t.v.name} | ${stmtPretty(t.body)}}`;
  }
}

/**
 * R2：作为关系原子操作数 / abs 内层的**整项** binop 省最外层括号：(s-b) → s-b、(2·n)>M → 2·n>M。
 * 只省这一层——binop 内部的 binop 仍带括号（(aₙ-s)-b、b-(c-y)：减法不结合，内层括号不可省；
 * 保守起见 aₙ+(s·b) 的内层也不动）。其它语境（一般谓词参数、函数实参、pow 底数、区间端点、∈/⊂ 操作数）
 * 不走此规则，binop 一律带括号。
 */
function operandPretty(t: Term): string {
  if (t.kind !== 'binop') return termPretty(t);
  return `${termPretty(t.left)}${BINOP_SYM[t.op]}${termPretty(t.right)}`;
}

export function stmtPretty(s: Stmt): string {
  return render(s, true);
}

/**
 * 渲染规则 R1–R5（量词自然化）只作用于**辖域有界定**的量词：顶层、或位于另一量词的体（其辖域同样延伸到
 * 末尾）之内。嵌在 ∩/∪/⟶/¬ 之下的量词保持原来的 `∀v∈dom,(体)` 写法（quantNatural=false 的整个子树）：
 * 去掉体括号后 `∀n∈ℕ, aₙ>s ∩ b>0`（and[∀n aₙ>s, b>0]）会被读成 ∀n 管到 `b>0`，`∀n∈ℕ, aₙ>s ⟶ b>0`
 * 同理——旧写法的体括号正是辖域界定符，不能在这些位置省。
 */
function render(s: Stmt, quantNatural: boolean): string {
  switch (s.kind) {
    case 'atom': {
      if (s.pred === 'in') return `${termPretty(s.args[0]!)}∈${termPretty(s.args[1]!)}`;
      if (s.pred === 'subset') return `${termPretty(s.args[0]!)}⊂${termPretty(s.args[1]!)}`;
      const sym = REL_SYM[s.pred];
      if (sym !== undefined) {
        // 关系读法取紧凑形（x>0，无空格）——与简报测试断言「∀n∈ℕ,(n>0)」一致，
        // 简报实现里的空格 join 是其自身笔误；R2：操作数整项 binop 省最外层括号
        return s.args.map(operandPretty).join(sym);
      }
      return `${s.pred}(${s.args.map(termPretty).join(', ')})`;
    }
    case 'and': return s.parts.map((p) => render(p, false)).join(' ∩ ');
    case 'or': return s.parts.map((p) => render(p, false)).join(' ∪ ');
    case 'implies': return `${render(s.antecedent, false)} ⟶ ${render(s.consequent, false)}`;
    case 'not': return `¬(${render(s.inner, false)})`;
    case 'forall':
    case 'exists':
      return quantPretty(s, quantNatural);
  }
}

type Quant = Extract<Stmt, { kind: 'forall' | 'exists' }>;
const QUANT_MARK: Record<Quant['kind'], string> = { forall: '∀', exists: '∃' };
/** R1 可并入 binder 的界关系（eq/ne 不并入：`∀v=0` 不是量词限制） */
const BOUND_RELS: ReadonlySet<string> = new Set(['gt', 'ge', 'lt', 'le']);

/** in(v, S)：首参须恰为名为 v 的变量、S 不含 v（否则 binder 歧义）→ 返回 S；否则 null */
function inSet(g: Stmt, v: string): Term | null {
  if (g.kind !== 'atom' || g.pred !== 'in' || g.args.length !== 2) return null;
  const [x, set] = g.args;
  if (x?.kind !== 'var' || x.name !== v || set === undefined) return null;
  return freeTermVars(set).includes(v) ? null : set;
}

/** rel(v, rhs)：rel ∈ {gt,ge,lt,le}、v 只作第一参、rhs 不含 v → 返回该原子；否则 null */
function boundGuard(g: Stmt, v: string): Extract<Stmt, { kind: 'atom' }> | null {
  if (g.kind !== 'atom' || !BOUND_RELS.has(g.pred) || g.args.length !== 2) return null;
  const [x, rhs] = g.args;
  if (x?.kind !== 'var' || x.name !== v || rhs === undefined) return null;
  return freeTermVars(rhs).includes(v) ? null : g;
}

/**
 * 可折叠 binder（R1/R3）：识别不出返回 null，调用方保持 `∈排序` 的原样渲染（保守——只认严格形状）。
 * - R1：界条件 rel(v,rhs) 并入 binder（关系符原样保留），**按量词分流**（裁决 #20，与解析层 parse.ts
 *   quantified 带界分支的两形一致——#12 对 x∈S binder 的同款）：
 *   ∀ v:Real, rel(v,rhs) ⟹ X → `∀v>0, X`（前件形——全称弱化；解析层对 `∀ℝ b>0, X` 即产此形）；
 *   ∃ v:Real, rel(v,rhs) ∩ X → `∃v>0, X`（合取形——存在强化；and 恰两支、至少一支是界条件，取首支；
 *   解析层对 `∃ℝ ε>0, X` 自裁决 #20 起产此形）。
 *   **∃ 的 implies 形不折**：`∃v, rel(v,rhs) ⟹ X` 是恒真式（取 v 使前件假即真），与 `∃v>0, X` 语义不同——
 *   折回去会把空洞真式显示成有内容的命题（T5 曾按「忠实回显旧解析产物」折过，随 #20 收回；#20 只让
 *   解析层对**带界记号**不再产前件形——显式写 `∃ℝ ε, ε>0 ⟶ X` 的箭头形仍产此形，「不折」非可拆除的历史包袱）。
 *   只认 Real 排序：`∀ℕ n>0` 并入会丢域信息。
 * - R3：∀v, v∈S ⟹ P → `∀v∈S, P`（解析层 binder 形与 canonQuant 的 ℕ 成员形式均产此形）；
 *   ∃v, v∈S ∩ P → `∃v∈S, P`（and 恰两支、恰一支为 in(v,S)——裁决 #12 的 ∃∈ 合取化产物）。
 *   ∃ 的 implies 形**不折**：`∃t, t∈A ⟹ P` 与 `∃t∈A, P` 语义不同（∃ 绝不前件化）。
 *   R3 先于 R1 合取形判定：两形都认时（`∃t, t∈A ∩ t>0`）成员限制作 binder、界条件留体。
 */
function foldedBinder(s: Quant): { binder: string; body: Stmt } | null {
  const v = s.var;
  const mark = QUANT_MARK[s.kind];
  const body = s.body;
  const boundBinder = (g: Extract<Stmt, { kind: 'atom' }>): string =>
    `${mark}${v}${REL_SYM[g.pred]!}${operandPretty(g.args[1]!)}`;
  // R1 前件形（∀ 专属）
  if (s.kind === 'forall' && s.sort === 'Real' && body.kind === 'implies') {
    const g = boundGuard(body.antecedent, v);
    if (g !== null) return { binder: boundBinder(g), body: body.consequent };
  }
  // R3
  if (s.kind === 'forall' && body.kind === 'implies') {
    const set = inSet(body.antecedent, v);
    if (set !== null) return { binder: `${mark}${v}∈${termPretty(set)}`, body: body.consequent };
  }
  if (s.kind === 'exists' && body.kind === 'and' && body.parts.length === 2) {
    const [p0, p1] = body.parts;
    const set0 = p0 === undefined ? null : inSet(p0, v);
    const set1 = p1 === undefined ? null : inSet(p1, v);
    if (set0 !== null && set1 === null) return { binder: `${mark}${v}∈${termPretty(set0)}`, body: p1! };
    if (set1 !== null && set0 === null) return { binder: `${mark}${v}∈${termPretty(set1)}`, body: p0! };
  }
  // R1 合取形（∃ 专属；置于 R3 之后——两形都认时成员限制作 binder）
  if (s.kind === 'exists' && s.sort === 'Real' && body.kind === 'and' && body.parts.length === 2) {
    const [p0, p1] = body.parts;
    if (p0 === undefined || p1 === undefined) return null;
    const g0 = boundGuard(p0, v);
    if (g0 !== null) return { binder: boundBinder(g0), body: p1 };
    const g1 = boundGuard(p1, v);
    if (g1 !== null) return { binder: boundBinder(g1), body: p0 };
  }
  return null;
}

/**
 * 自然形量词体的接续文本。R5：体为单原子 → `, X`（去外层括号）。binder 已折叠/合并（R1/R3/R4）时，体除 ⟶ 外
 * 同样直接接（`∀b>0, ∃n∈ℕ, …`、`∀x,y∈ℝ, x≤c ∩ c≤y`）；⟶ 一律保留括号以明示量词辖域
 * （`∀x,y∈ℝ,(x≤y ⟶ P(y))`——去掉括号会被读成 `(∀x,y∈ℝ, x≤y) ⟶ P(y)`）。其余保持原样 `,(X)`。
 * 体内的 ⟶ 两侧、∩/∪ 各支仍是 quantNatural=false（辖域由这里的括号 / 量词自身界定）。
 */
function quantBody(body: Stmt, bare: boolean): string {
  const text = render(body, true);
  if (body.kind === 'atom') return ` ${text}`;
  if (bare && body.kind !== 'implies') return ` ${text}`;
  return `(${text})`;
}

function quantPretty(s: Quant, natural: boolean): string {
  const mark = QUANT_MARK[s.kind];
  const dom = SORT_ZH[s.sort];
  // 辖域无界定（嵌在 ∩/∪/⟶/¬ 之下）：原样 `∀v∈dom,(体)`——体括号即辖域界定符，不得省
  if (!natural) return `${mark}${s.var}∈${dom},(${render(s.body, false)})`;
  const folded = foldedBinder(s);
  if (folded !== null) return `${folded.binder},${quantBody(folded.body, true)}`;
  // R4：相邻同类同排序量词递归合并（`∀x,y∈ℝ, P`）——内层须是**未折叠**的 ∈排序 binder
  // （可折叠者各自渲染，如 `∀x∈ℝ,(∀y>0, …)`），且变量名不与已收集者重名（遮蔽不合并）；
  // 排序不同 / 种类不同不合并
  const vars = [s.var];
  let body: Stmt = s.body;
  while (body.kind === 'forall' || body.kind === 'exists') {
    const inner: Quant = body;
    if (inner.kind !== s.kind || inner.sort !== s.sort || foldedBinder(inner) !== null || vars.includes(inner.var)) break;
    vars.push(inner.var);
    body = inner.body;
  }
  if (vars.length > 1) return `${mark}${vars.join(',')}∈${dom},${quantBody(body, true)}`;
  // 原样 `∀v∈dom,(…)`；R5：体为单原子去外层括号
  return `${mark}${s.var}∈${dom},${quantBody(s.body, false)}`;
}
