import { describe, it, expect } from 'vitest';
import { vr, num, gt, ge, le, lt, inA, fa, ex, imp, andS, atom } from '../../src/v2/builders';
import { bin, notS, orS } from '../../src/statement';
import type { Stmt, Sort, Term } from '../../src/types';
import { matchEstablished, supLeastMatch, negationPair, establishedFacts, seqNonemptyMatch, canonQuant, relaxVariants, subStmtTerms, freeSubStmtTerms, type EstablishedFact } from '../../src/v2/audit';
import { alphaEqualSym } from '../../src/matcher';
import { initLedger, assertedForm } from '../../src/v2/types';
import { declareProp, declareVar, setColor, activateVar } from '../../src/v2/ledger';
import { mkLedger } from './helpers';

const F = (propId: string, stmt: Stmt, owner?: string): EstablishedFact => ({ propId, owner, stmt });

describe('规则 6 全称消去', () => {
  it('∀t∈ℕ t≤x0 ⟹ x0≥m+1（对称 + 复合项实例）', () => {
    const U = fa('t', 'Nat', le(vr('t', 'Nat'), vr('x0', 'Real')));
    // 订正：简报原稿写 gt（x0>m+1），但其标题与 spec 走查 #11 均为 x₀≥m+1；
    // 由 ∀t t≤x0 只能得 x0≥m+1（规则 2 关系对称 le(m+1,x0)≡ge(x0,m+1)），gt 不成立。
    const target = ge(vr('x0', 'Real'), { kind: 'binop', op: 'plus', left: vr('m', 'Nat'), right: num('1') });
    const r = matchEstablished(target, [F('U', U)], initLedger({ conditionGroups: [], conclusionGroups: [], allowedTheoremFns: [] }));
    expect(r).not.toBeNull();
    expect(r!.propId).toBe('U');
    expect(r!.via).toContain('全称消去');
  });
});

describe('规则 7 存在引入 / 规则 8 存在消去', () => {
  it('非空：∃t,t∈ℕ 由事实 1∈ℕ 消解', () => {
    const target = ex('t', 'Nat', inA(vr('t', 'Nat'), vr('ℕ', 'RSet')));
    const facts = [F('N1', inA(num('1'), vr('ℕ', 'RSet')))];
    const r = matchEstablished(target, facts, initLedger({ conditionGroups: [], conclusionGroups: [], allowedTheoremFns: [] }));
    expect(r).not.toBeNull();
    expect(r!.via).toContain('存在引入');
  });
  it('见证绑定：M1 的 m 由 M1 激活 → (m+1>s) 可从 ∃m(m>s-1)… ', () => {
    // 构造：事实 ∃m∈ℕ m>s-1；账本里 m 由 M1 激活；target = m>s-1
    const body = gt(vr('m', 'Nat'), { kind: 'binop', op: 'minus', left: vr('s', 'Real'), right: num('1') });
    let st = mkLedger();
    st = declareVar(st, { name: 'm', sort: 'Nat', active: true, activatedBy: 'M1', props: [] });
    const facts = [F('M1', { kind: 'exists', var: 'm', sort: 'Nat', body })];
    const r = matchEstablished(body, facts, st);
    expect(r).not.toBeNull();
    expect(r!.via).toContain('存在消去');
  });
});

describe('规则 7 见证排序守卫（裁决 #16：见证须为实数值项）', () => {
  // 手推：规则 7 让 ∃v P(v) 由**事实的子项** t 承载（P(t) 结构匹配某事实）。t 必须是实数值项——否则
  // ∀ℕ n, aₙ≤aₙ₊₁（单调条件）里的 Seq 排序项 aₙ₊₁ 会被当成 ∃ℝ M 的见证：P(aₙ₊₁)=∀n, aₙ≤aₙ₊₁ 正是
  // MB 自身 → 「只给单调、不给有界」即宣称有界（aₙ=n 是反例）。口径与 boundShape 的 isRealValuedBound
  //（审查修复 Ruling P5）同：var 排序 ∈ VALUE_SORTS、num 通过、abs/binop/pow 递归、const/apply/rangeOf/
  // interval/setComp 拒；差别只在 isRealValuedBound 另拒量词变量 v——规则 7 的 v 是 **target** 的绑定变量，
  // 事实里的同名变量是该事实的自由变量（一个具体的数），作见证健全，故不加该检查（见末条用例）。
  const aₙ = vr('aₙ', 'Seq');
  const succ = vr('aₙ₊₁', 'Seq');
  const M = vr('M', 'Real');
  const x0 = vr('x0', 'Real');
  const s = vr('s', 'Real');
  const stWith = (): ReturnType<typeof mkLedger> => {
    let st = mkLedger();
    for (const v of [['aₙ', 'Seq'], ['x0', 'Real'], ['s', 'Real'], ['M', 'Real']] as Array<[string, Sort]>) {
      st = declareVar(st, { name: v[0], sort: v[1], active: true, props: [] });
    }
    return st;
  };
  const bounded = (rel: typeof le | typeof lt, b: Term): Stmt => ex('M', 'Real', fa('n', 'Nat', rel(aₙ, b)));   // ∃ℝ M, ∀ℕ n, aₙ≤b（/<）
  const mono = (rel: typeof le | typeof lt): Stmt => fa('n', 'Nat', rel(aₙ, succ));                               // ∀ℕ n, aₙ≤aₙ₊₁（/<）
  it('守卫：见证是 Seq 排序项 aₙ₊₁ → null——∀ℕ n, aₙ≤aₙ₊₁（≤ 与 < 两形）不承载 ∃ℝ M, ∀ℕ n, aₙ≤M（修复前命中）', () => {
    expect(matchEstablished(bounded(le, M), [F('MB', mono(le))], stWith())).toBeNull();
    expect(matchEstablished(bounded(lt, M), [F('MB2', mono(lt))], stWith())).toBeNull();
    // Seq 变量本体作见证同样拒：∀ℕ n, aₙ≤aₙ（P(aₙ) 也是事实自身）
    expect(matchEstablished(bounded(le, M), [F('MS', fa('n', 'Nat', le(aₙ, aₙ)))], stWith())).toBeNull();
  });
  it('守卫：见证是非实数值项（rangeOf / apply / const）→ null——同口径一并拒', () => {
    expect(matchEstablished(bounded(le, M), [F('R', fa('n', 'Nat', le(aₙ, { kind: 'rangeOf', seq: aₙ })))], stWith())).toBeNull();
    expect(matchEstablished(bounded(le, M), [F('AP', fa('n', 'Nat', le(aₙ, { kind: 'apply', f: { kind: 'const', name: 'f', sort: 'RSet' }, arg: x0 })))], stWith())).toBeNull();
    expect(matchEstablished(bounded(le, M), [F('C', fa('n', 'Nat', le(aₙ, { kind: 'const', name: 'c', sort: 'RSet' })))], stWith())).toBeNull();
  });
  it('保留：见证 x0（Real 账本变量）→ 命中 via 存在引入（M:=x0）；复合实数值项 x0+1 同样命中（递归）', () => {
    const r = matchEstablished(bounded(le, M), [F('U', fa('n', 'Nat', le(aₙ, x0)))], stWith());
    expect(r).not.toBeNull();
    expect(r!.propId).toBe('U');
    expect(r!.via).toContain('存在引入（M:=x0）');
    const r2 = matchEstablished(bounded(le, M), [F('U2', fa('n', 'Nat', le(aₙ, bin('plus', x0, num('1')))))], stWith());
    expect(r2).not.toBeNull();
    expect(r2!.via).toContain('存在引入');
  });
  it('保留：∃t:Real, t∈A ← 1∈A（Nat 见证 num 对 Real 目标；走查例 1 / cad-integration 的 N1 即此）', () => {
    const target = ex('t', 'Real', inA(vr('t', 'Real'), vr('A', 'RSet')));
    const r = matchEstablished(target, [F('N1', inA(num('1'), vr('A', 'RSet')))], stWith());
    expect(r).not.toBeNull();
    expect(r!.via).toContain('存在引入（t:=1）');
  });
  it('保留：sup 后 s.p = ∀ℕ n, aₙ≤s（指标形）承载 mono_bounded 的有界条件——见证 s（Real）命中（⒚ 场景）', () => {
    const r = matchEstablished(bounded(le, M), [F('s.p', fa('n', 'Nat', le(aₙ, s)), 's')], stWith());
    expect(r).not.toBeNull();
    expect(r!.propId).toBe('s.p');
    expect(r!.via).toContain('存在引入（M:=s）');
  });
  it('不加 name≠v 检查：事实里的自由变量与目标量词变量同名（M:Real 账本变量）→ 仍命中——它是具体的数，∃-引入健全', () => {
    // isRealValuedBound 的 `name !== v` 针对的是 boundShape 所在语句**自己的**量词变量（哑变量）；
    // 规则 7 的 v 是 target 的绑定变量，事实 ∀n, aₙ≤M 的 M 是该事实的自由变量（账本 Real），
    // 由它得 ∃M′ ∀n, aₙ≤M′ 健全——套用 name≠v 会误拒此合法用法
    const r = matchEstablished(bounded(le, M), [F('UB', fa('n', 'Nat', le(aₙ, M)))], stWith());
    expect(r).not.toBeNull();
    expect(r!.via).toContain('存在引入（M:=M）');
  });
});

describe('规则 7 见证自由性（裁决 #17：见证须为被匹配事实的自由子项 + 同名防捕获）', () => {
  // 手推：#16 的实数值守卫只查排序，W = ∀ℕ n, aₙ≤n 的子项 n 是 Nat 排序——过守卫。规则 7 取它作
  // ∃M, ∀ℕ n, aₙ≤M 的见证：substStmt(target.body, {M: n}) 下探到 ∀n 体（map 无 'n' 键不触发遮蔽），
  // 得 ∀n, aₙ≤n＝W 自身，alphaEqualSym 按名比对命中 → via「存在引入（M:=n）」。数学上 W 不蕴含有界
  //（aₙ=n−1：W 真、无上界）。根因：哑变量不是「上下文已有的具体项」。守卫两条——
  // ① 自由子项：收集某事实的见证时排除该事实内绑定的变量（forall/exists 量词变量，含嵌套；复合项含
  //    绑定变量如 n+1 同样排除，递归查项内 var）； witness 须自由于**它所来自的事实**；
  // ② 同名检查（双保险）：见证项的自由变量与 target.body 内层量词绑定变量同名 → 跳过（防跨事实捕获：
  //    n 在另一事实 F2 中自由——如规则 8 激活的 ℕ 见证变量——仍会被 target 的 ∀n 捕获）。
  //    不查 target 自己的 v：见证 M 对 target ∃M, … 是恒等代入，健全。
  const aₙ = vr('aₙ', 'Seq');
  const M = vr('M', 'Real');
  const s = vr('s', 'Real');
  const x0 = vr('x0', 'Real');
  const stWith = (): ReturnType<typeof mkLedger> => {
    let st = mkLedger();
    for (const v of [['aₙ', 'Seq'], ['x0', 'Real'], ['s', 'Real'], ['M', 'Real'], ['n', 'Nat'], ['k', 'Nat']] as Array<[string, Sort]>) {
      st = declareVar(st, { name: v[0], sort: v[1], active: true, props: [] });
    }
    return st;
  };
  const target = ex('M', 'Real', fa('n', 'Nat', le(aₙ, M)));            // ∃M, ∀ℕ n, aₙ≤M（mono_bounded/sup 条件①）
  it('洞 A：事实哑变量作见证——W = ∀ℕ n, aₙ≤n 的 n → null（修复前命中 via 存在引入（M:=n））', () => {
    const W = fa('n', 'Nat', le(aₙ, vr('n', 'Nat')));
    expect(matchEstablished(target, [F('W', W)], stWith())).toBeNull();
    // ℝ 量词形（canon 后的 in(n,ℕ) ⟹ aₙ≤n）与嵌套量词（∃k, ∀n, aₙ≤n）同拒——绑定器集随遍历递归累积
    expect(matchEstablished(target, [F('W2', fa('n', 'Real', imp(inA(vr('n', 'Real'), vr('ℕ', 'RSet')), le(aₙ, vr('n', 'Nat')))))], stWith())).toBeNull();
    expect(matchEstablished(target, [F('W3', ex('k', 'Nat', fa('n', 'Nat', le(aₙ, vr('n', 'Nat')))))], stWith())).toBeNull();
  });
  it('洞 A 复合项：见证 n+1 含事实内绑定变量 → null（∀ℕ n, aₙ≤n+1 的 aₙ≤n+1 代入后仍是事实自身）', () => {
    const W = fa('n', 'Nat', le(aₙ, bin('plus', vr('n', 'Nat'), num('1'))));
    expect(matchEstablished(target, [F('W', W)], stWith())).toBeNull();
    // 内层绑定的变量在外层体里出现：∀k, (∀n, aₙ≤n) 形——n 在 k 的体内仍是绑定变量
    const nested = fa('k', 'Nat', fa('n', 'Nat', le(aₙ, vr('n', 'Nat'))));
    expect(matchEstablished(target, [F('W4', nested)], stWith())).toBeNull();
  });
  it('洞 A 双保险：跨事实同名捕获——n 在事实 F2 中自由（规则 8 激活的 ℕ 见证变量），被 target 的 ∀n 捕获 → null', () => {
    // 仅靠「见证自由于来源事实」抓不到：n 自由于 F2 = aₙ≤n（账本 Nat 变量，由某 ∃ 命题激活）——
    // ① 放行；代入 {M: n} 得 ∀n, aₙ≤n，n 被 target 内层 ∀n 捕获，与 F2 的语义（某个具体 n）无关；
    // 池里恰有 F3 = ∀n, aₙ≤n（洞 A 的 W）时即 α-equal → 修复前命中。② 同名检查：n ∈ target.body 绑定变量 → 跳过
    const F2 = le(aₙ, vr('n', 'Nat'));
    const F3 = fa('n', 'Nat', le(aₙ, vr('n', 'Nat')));
    expect(matchEstablished(target, [F('F2', F2), F('F3', F3)], stWith())).toBeNull();
    // 对照（② 不误拒）：target 内层绑定变量是 k 不是 n，见证 n（自由）代入得 ∀k, aₙ≤n，
    // 由事实 ∀k, aₙ≤n 承载 → 命中——n 是具体的数，∀k, aₙ≤n ⟹ ∃M ∀k, aₙ≤M 健全
    const targetK = ex('M', 'Real', fa('k', 'Nat', le(aₙ, M)));
    const r = matchEstablished(targetK, [F('F2', F2), F('FK', fa('k', 'Nat', le(aₙ, vr('n', 'Nat'))))], stWith());
    expect(r).not.toBeNull();
    expect(r!.via).toContain('存在引入（M:=n）');
  });
  it('保留：s.p = ∀ℕ n, aₙ≤s 的见证 s（s 自由于 s.p；n 绑定）→ 命中 via 存在引入（M:=s）（⒚ 场景）', () => {
    const r = matchEstablished(target, [F('s.p', fa('n', 'Nat', le(aₙ, s)), 's')], stWith());
    expect(r).not.toBeNull();
    expect(r!.propId).toBe('s.p');
    expect(r!.via).toContain('存在引入（M:=s）');
  });
  it('保留：事实 ∀n, aₙ≤M 的 M 自由（账本 Real）→ 命中 存在引入（M:=M）；target.body 绑定变量是 n 不是 M', () => {
    const r = matchEstablished(target, [F('UB', fa('n', 'Nat', le(aₙ, M)))], stWith());
    expect(r).not.toBeNull();
    expect(r!.via).toContain('存在引入（M:=M）');
    // 复合实数值项 x0+1 作见证（递归自由）：∀n, aₙ≤x0+1 → 命中
    const r2 = matchEstablished(target, [F('U2', fa('n', 'Nat', le(aₙ, bin('plus', x0, num('1')))))], stWith());
    expect(r2).not.toBeNull();
    expect(r2!.via).toContain('存在引入');
  });
  it('保留：num 见证——∃t:Real, t∈A ← 1∈A（N1 即此）；num 无自由变量，两条守卫都不触及', () => {
    const t = ex('t', 'Real', inA(vr('t', 'Real'), vr('A', 'RSet')));
    const r = matchEstablished(t, [F('N1', inA(num('1'), vr('A', 'RSet')))], stWith());
    expect(r).not.toBeNull();
    expect(r!.via).toContain('存在引入（t:=1）');
    // num 是闭项：即便位于事实的量词体内（∀k, aₙ≤n+1 的 1），仍是自由子项、照常入候选——
    // 自由子项收集只剔除含绑定变量的项（n+1、n），不剔除其闭子项
    expect(freeSubStmtTerms(fa('n', 'Nat', le(aₙ, bin('plus', vr('n', 'Nat'), num('1')))))).toEqual([aₙ, num('1')]);
  });
  it('规则 6 不受影响：subStmtTerms 旧行为不变（仍收哑变量），全称消去照常命中', () => {
    // 规则 6 的候选取自 **target** 的全部子项（subStmtTerms，不带绑定器集）——本任务不改其行为
    const W = fa('n', 'Nat', le(aₙ, vr('n', 'Nat')));
    expect(subStmtTerms(W)).toEqual([aₙ, vr('n', 'Nat')]);
    // 规则 6 正例（既有「规则 6 全称消去」同款）：∀t∈ℕ t≤x0 ⟹ x0≥m+1 仍命中
    const U = fa('t', 'Nat', le(vr('t', 'Nat'), x0));
    const q = ge(x0, bin('plus', vr('m', 'Nat'), num('1')));
    const r = matchEstablished(q, [F('U', U)], stWith());
    expect(r).not.toBeNull();
    expect(r!.via).toContain('全称消去');
  });

  // ── 裁决 #18：事实侧绑定器捕获（#17 ② 的对偶；审查者在 HEAD 846954a 函数级 + 真文本 e2e 复现）──
  // 手推：#17 的两道守卫都只看 **target 一侧**（① 见证自由于来源事实、② 不与 target.body 内层绑定变量撞名）。
  // 但 alphaEqualSym(inst, f.stmt) 把 inst 的绑定器（继承自 target.body，如 ∀t）映射到**被匹配事实**的
  // 绑定器（∀x）上，此后见证里名为 x 的**自由**变量按名与事实的**绑定** x 比对（matcher alphaTerm：
  // (m[a.name] ?? a.name) === b.name——m 只有 t↦x 一个键，自由 x 恒比原名）→ 命中。
  // E2 = x∈A（x 自由，Real 账本变量）+ U = ∀x, x∈A ⟹ x≤x（恒真式）→ 目标 ∃M, ∀t, t∈A ⟹ t≤M 命中
  // {U, 存在引入（M:=x）}：inst = ∀t, t∈A ⟹ t≤x 被当成 U 自身。反模型 A=ℕ、x=1：E2、U 皆真，A 无界。
  // α 改名关不住（aₙ 等下标不透明名）；守卫取严格保守：内层 facts 比较循环对每个 (t, f) 配对查
  // freeTermVars(t) ∩ binderNames(f.stmt) ≠ ∅ → 跳过、不比较。真文本 e2e 见 theoremfn.test ㊵。
  const A = vr('A', 'RSet');
  const x = vr('x', 'Real');
  const setUpper = ex('M', 'Real', fa('t', 'Real', imp(inA(vr('t', 'Real'), A), le(vr('t', 'Real'), M))));   // ∃M, ∀t, t∈A ⟹ t≤M（sup 集合参数条件①）
  const tautologyX = fa('x', 'Real', imp(inA(vr('x', 'Real'), A), le(vr('x', 'Real'), vr('x', 'Real'))));   // U = ∀x, x∈A ⟹ x≤x
  it('洞 C（裁决 #18）事实侧捕获：E2 = x∈A（x 自由）+ U = ∀x, x∈A ⟹ x≤x → ∃M, ∀t, t∈A ⟹ t≤M 为 null（修复前命中 {U, 存在引入（M:=x）}）', () => {
    expect(matchEstablished(setUpper, [F('E2', inA(x, A)), F('U', tautologyX)], stWith())).toBeNull();
    // 事实顺序对调同样 null——守卫按 (t, f) 配对查，与池内顺序无关
    expect(matchEstablished(setUpper, [F('U', tautologyX), F('E2', inA(x, A))], stWith())).toBeNull();
    // 见证源不必是 x∈A 那条：任意事实里的自由 x（这里 F = aₙ≤x）都会按名撞上 U 的绑定 x
    expect(matchEstablished(setUpper, [F('F', le(aₙ, x)), F('U', tautologyX)], stWith())).toBeNull();
    // 对照（修复前后皆 null）：无任何含自由 x 的事实——U 自己的子项全被 x 绑定（#17 ①），池内无见证
    expect(matchEstablished(setUpper, [F('U', tautologyX)], stWith())).toBeNull();
  });
  it('洞 C 复合见证：E2 = x+1∈A + U = ∀x, x∈A ⟹ x≤x+1 → null（修复前命中 {U, 存在引入（M:=(x+1))}）', () => {
    const plus1 = (u: Term): Term => bin('plus', u, num('1'));
    const U = fa('x', 'Real', imp(inA(vr('x', 'Real'), A), le(vr('x', 'Real'), plus1(vr('x', 'Real')))));
    expect(matchEstablished(setUpper, [F('E2', inA(plus1(x), A)), F('U', U)], stWith())).toBeNull();
  });
  it('洞 C 守卫不误拒：被匹配事实的绑定变量与见证**不同名**——E2 = x∈A + U′ = ∀y, y∈A ⟹ y≤x（x 自由，真正的上界命题）→ 命中 {U′, 存在引入（M:=x）}', () => {
    // x 是 A 的上界（U′ 里 x 自由）——这正是规则 7 该放行的用法；U′ 绑定的是 y，与见证 x 无涉
    const U2 = fa('y', 'Real', imp(inA(vr('y', 'Real'), A), le(vr('y', 'Real'), x)));
    const r = matchEstablished(setUpper, [F('E2', inA(x, A)), F('U2', U2)], stWith());
    expect(r).not.toBeNull();
    expect(r!.propId).toBe('U2');
    expect(r!.via).toContain('存在引入（M:=x）');
    // 上面「保留 ①②③」三条（s.p 见证 s、∀n, aₙ≤M 见证 M、1∈A 的 num 见证）同理不受 #18 触及：
    // 被匹配事实绑定的分别是 n / n / t，与见证 s / M / 无自由变量 都不同名
  });
});

describe('规则 6 候选卫生（裁决 #21：候选须为实数值项 + 不与事实体绑定器撞名——#16/#18 的对偶）', () => {
  // 手推：规则 6 让事实 ∀v, B(v) 由 **target 的子项** t 实例化（B[v:=t] 与 target 结构一致即命中）。
  // 此前候选 = subStmtTerms(target) 不查排序也不查撞名，两洞（终审在 HEAD a9d831b 复现，BASE 3645a68 均已存在）：
  // (a) 「M 当形参」的假命题承载单调条件：FA = (ℝ M) ∀ℕ n, aₙ≤M 的断言闭包 ∀M∀n. aₙ≤M（对每个 M 都成立——假，
  //     即提案 #12），以 Seq 排序项 aₙ₊₁ 实例化 M 得 ∀n, aₙ≤aₙ₊₁，正是 mono_bounded 条件②。这是 #16
  //     「实例/见证须为实数值项」在规则 6 一侧的缺口。
  // (b) 哑变量捕获：事实体内有与候选自由变量同名的绑定器时，subst 只查代入表键遮蔽——∀ℝ v, ∃ℝ y, v<y 以
  //     target 自己的绑定变量 y 实例化 v 得 ∃y, y<y ＝ target 自身，假命题被「推出」。这是 #18（事实侧按名捕获）的对偶。
  // 守卫：(a) 候选过 isRealValuedWitness；(b) v 在事实体内**自由出现**时，候选自由变量 ∩ binderNames(事实体) ≠ ∅ → 跳过。
  // (b) 必须带「v 在体内自由出现」前置：v 不在体内出现时代入恒等、无捕获；不带前置会误杀下方「空洞全称」合法承载
  //（theoremfn.test ⑩⑪㉜：F1 的 k 不在体内，候选 n 恰与 F1 内层 ∀n 撞名）。账级钉见 judge.test ⒞ / theoremfn.test ㊹。
  const aₙ = vr('aₙ', 'Seq');
  const succ = vr('aₙ₊₁', 'Seq');
  const M = vr('M', 'Real');
  const x0 = vr('x0', 'Real');
  const s = vr('s', 'Real');
  const ℕ = vr('ℕ', 'RSet');
  const nR = vr('n', 'Real');
  const yR = vr('y', 'Real');
  const vR = vr('v', 'Real');
  const stWith = (): ReturnType<typeof mkLedger> => {
    let st = mkLedger();
    for (const v of [['aₙ', 'Seq'], ['x0', 'Real'], ['s', 'Real'], ['M', 'Real'], ['m', 'Nat']] as Array<[string, Sort]>) {
      st = declareVar(st, { name: v[0], sort: v[1], active: true, props: [] });
    }
    return st;
  };
  const guard = inA(nR, ℕ);
  /** canon 后的指标形单调条件 ∀n∈ℝ, n∈ℕ ⟹ aₙ≤aₙ₊₁（mono_bounded 条件②；≤/< 对应 relaxVariants 两变体） */
  const mono = (rel: typeof le | typeof lt): Stmt => fa('n', 'Real', imp(guard, rel(aₙ, succ)));
  it('洞 (a)：FA = ∀M, ∀n, n∈ℕ ⟹ aₙ≤M（(ℝ M) ∀ℕ n, aₙ≤M 的断言闭包 canon 形，假命题）⊢ 单调条件 → null（修复前命中 via 全称消去（M:=aₙ₊₁））', () => {
    const FA = fa('M', 'Real', fa('n', 'Real', imp(guard, le(aₙ, M))));
    expect(matchEstablished(mono(le), [F('FA', FA)], stWith())).toBeNull();
    expect(matchEstablished(mono(lt), [F('FA', FA)], stWith())).toBeNull();
    // 对照（守卫只拒非实数值候选，不误拒实数值候选）：同一 FA 对 ∀n, n∈ℕ ⟹ aₙ≤x0 仍命中（M:=x0，Real 变量；
    // FA 蕴含它——假命题蕴含一切，这条命中本身健全；健全性由前提侧 SAT 防护与前提关「所给命题」语义负责）
    const r = matchEstablished(fa('n', 'Real', imp(guard, le(aₙ, x0))), [F('FA', FA)], stWith());
    expect(r).not.toBeNull();
    expect(r!.via).toContain('全称消去（M:=x0）');
  });
  it('洞 (b)：∀ℝ v, ∃ℝ y, v<y ⊢ ∃ℝ y, y<y → null（修复前命中 via 全称消去（v:=y）：y 被事实体的 ∃y 捕获）；≤ 版同拒', () => {
    const fact = fa('v', 'Real', ex('y', 'Real', lt(vR, yR)));
    expect(matchEstablished(ex('y', 'Real', lt(yR, yR)), [F('F', fact)], stWith())).toBeNull();
    const factLe = fa('v', 'Real', ex('y', 'Real', le(vR, yR)));
    // 架构指南 §十一 原示例（≤ 版）：结论 y≤y 为真，展示不出洞，但命中同样来自按名捕获而非事实语义
    expect(matchEstablished(ex('y', 'Real', le(yR, yR)), [F('F', factLe)], stWith())).toBeNull();
    // 复合候选 y+1（自由变量 y 撞事实体绑定器）同拒：∀v, ∃y, y<v 以 y+1 实例化 v 得 ∃y, y<y+1 ＝ target
    //（修复前命中「全称消去（v:=(y+1)）」——代入后候选里的自由 y 落进了事实体的 ∃y 辖域）
    const compound = fa('v', 'Real', ex('y', 'Real', lt(yR, vR)));
    const targetC = ex('y', 'Real', lt(yR, bin('plus', yR, num('1'))));
    expect(matchEstablished(targetC, [F('F', compound)], stWith())).toBeNull();
    // 对照（守卫按名、不误伤）：事实体绑定器换名 ∃z 后，同一 target 的候选 x0（Real）不撞名——
    // ∀v, ∃z, v<z ⊢ ∃y, x0<y 由 x0 实例化 v 命中
    const renamed = fa('v', 'Real', ex('z', 'Real', lt(vR, vr('z', 'Real'))));
    const r = matchEstablished(ex('y', 'Real', lt(x0, yR)), [F('F', renamed)], stWith());
    expect(r).not.toBeNull();
    expect(r!.via).toContain('全称消去（v:=x0）');
  });
  it('保留：Real 候选实例化仍命中——∀ℝ v, ∃ℝ y, v<y ⊢ ∃ℝ y, x0<y（v:=x0）；复合实数值项 x0+1 同（递归）；num 候选同（走查例 1 步骤 9 的 b:=1）', () => {
    const fact = fa('v', 'Real', ex('y', 'Real', lt(vR, yR)));
    const r = matchEstablished(ex('y', 'Real', lt(x0, yR)), [F('F', fact)], stWith());
    expect(r).not.toBeNull();
    expect(r!.propId).toBe('F');
    expect(r!.via).toContain('全称消去（v:=x0）');
    const r2 = matchEstablished(ex('y', 'Real', lt(bin('plus', x0, num('1')), yR)), [F('F', fact)], stWith());
    expect(r2).not.toBeNull();
    expect(r2!.via).toContain('全称消去（v:=(x0+1)）');
    // 走查例 1 步骤 9 同形（set ℕ 分支的 s.r，canon 后）：∀b, b>0 ⟹ ∃t, t∈ℕ ∩ t>s-b ⊢ ∃t, t∈ℕ ∩ t>s-1，
    // 候选 1 是 num（过实数值守卫），守卫 1>0 数值平凡真；候选 t 撞事实体绑定器 t（(b)）但不影响——命中靠 1
    const b = vr('b', 'Real');
    const t = vr('t', 'Real');
    const sr = fa('b', 'Real', imp(gt(b, num('0')), ex('t', 'Real', andS(inA(t, ℕ), gt(t, bin('minus', s, b))))));
    const m1 = ex('t', 'Real', andS(inA(t, ℕ), gt(t, bin('minus', s, num('1')))));
    const r3 = matchEstablished(m1, [F('s.r', sr)], stWith());
    expect(r3).not.toBeNull();
    expect(r3!.via).toContain('全称消去（b:=1）');
    // 走查例 1 步骤 11 同形：s.p = ∀t, t∈ℕ ⟹ t≤s ⊢ m+1≤s（Nat 变量 m 的后继闭包 m+1 过 ℕ 守卫）
    const sp = fa('t', 'Real', imp(inA(t, ℕ), le(t, s)));
    const r4 = matchEstablished(le(bin('plus', vr('m', 'Nat'), num('1')), s), [F('s.p', sp)], stWith());
    expect(r4).not.toBeNull();
    expect(r4!.via).toContain('全称消去（t:=(m+1)）');
  });
  it('保留：(b) 的前置「v 在体内自由出现」——F1 = ∀k, aₙ∈ℕ ⟹ ∀n, n∈ℕ ⟹ aₙ≤aₙ₊₁（k 不在体内）+ F2 = aₙ∈ℕ ⊢ 单调条件仍命中（k:=n；⑩⑪㉜ 的拼合兜底）', () => {
    // 不带前置时：binderNames(F1 体) = {n}，候选 n（target 的绑定变量，Real）被 (b) 拦下，其余候选全非实数值 → 永不命中
    const F2 = inA(aₙ, ℕ);
    for (const rel of [le, lt] as const) {
      const F1 = fa('k', 'Real', imp(inA(aₙ, ℕ), fa('n', 'Real', imp(guard, rel(aₙ, succ)))));   // ≤ / 严格 <（㉜）
      const r = matchEstablished(mono(rel), [F('F1', F1), F('F2', F2)], stWith());
      expect(r, rel === le ? '≤' : '<').not.toBeNull();
      expect(r!.propId).toBe('F1');
      expect(r!.via).toContain('全称消去（k:=n）');
    }
  });
});

describe('背景规则 sup_least', () => {
  it('s 是上确界性质 + x 是同集上界 ⟹ s≤x', () => {
    const sBound = fa('t', 'Real', imp(inA(vr('t', 'Real'), vr('A', 'RSet')), le(vr('t', 'Real'), vr('s', 'Real'))));
    const xBound = fa('t', 'Real', imp(inA(vr('t', 'Real'), vr('A', 'RSet')), le(vr('t', 'Real'), vr('x0', 'Real'))));
    const r = supLeastMatch(le(vr('s', 'Real'), vr('x0', 'Real')), [F('s.p', sBound, 's'), F('U', xBound, undefined)]);
    expect(r).not.toBeNull();
    expect(r!.propId).toBe('s.p');
  });
  // 裁决 #17 B（T3 遗留收口）：旧 boundShape 两支（成员支 / ℕ 哨兵支）对 bound 不设限——恒真式
  // ∀t, t∈A ⟹ t≤t+1 / ∀ℕ t, t≤t+1 被提取为「上界形」（bound = t+1），与学生自由项 t+1 同名即配对 →
  // s≤t+1 假阳性。sup_least 的语义要求 X 是实数上界（spec §6.0：M 是 A 上界 ⟹ s≤M），X 含量词变量 v
  // 时 boundShape 所在语句对 v 逐个实例化、根本不是「同一集合以 X 为上界」。两支挂 isRealValuedBound(X, v)
  //（T3 已有的守卫：不含 v、递归 var 的 sort ∈ VALUE_SORTS、拒 const/apply/rangeOf/interval/setComp）。
  // 注：supLeastMatch 入口 canonQuant 把 ∀**ℕ** t 改写成 in(t,ℕ) ⟹ …，Nat 量词的裸原子 ℕ 哨兵支在此入口
  // 不可达（canon 后走成员支、集键 ℕ）；但 **Real 量词不归一**——学生文本 `∀ℝ t, t≤X` 即裸原子形
  // forall t:Real, le(t, X)，哨兵支在引擎内可达（下方「哨兵支直测」用例），守卫与指标形两支同口径。
  const sV = vr('s', 'Real');
  const tFree = vr('t', 'Real');
  const A = vr('A', 'RSet');
  const plus1 = (t: Term): Term => bin('plus', t, num('1'));
  it('裁决 #17 B 成员支：∀t, t∈A ⟹ t≤t+1（恒真式）不配上界性质 → s≤t+1 null（修复前命中）', () => {
    const spMem = fa('t', 'Real', imp(inA(tFree, A), le(tFree, sV)));                        // sup(set A) 的 s.p
    const tautology = fa('t', 'Real', imp(inA(tFree, A), le(tFree, plus1(tFree))));
    expect(supLeastMatch(le(sV, plus1(tFree)), [F('s.p', spMem, 's'), F('U', tautology)])).toBeNull();
    // 同款：结论首参是 v、bound 是 v 本身（t≤t）或 v 的另一算术式（2·t）→ 都不是上界
    expect(supLeastMatch(le(sV, tFree), [F('s.p', spMem, 's'), F('U2', fa('t', 'Real', imp(inA(tFree, A), le(tFree, tFree))))])).toBeNull();
    expect(supLeastMatch(le(sV, bin('times', tFree, num('2'))), [F('s.p', spMem, 's'), F('U3', fa('t', 'Real', imp(inA(tFree, A), le(tFree, bin('times', tFree, num('2'))))))])).toBeNull();
  });
  it('裁决 #17 B ℕ 支（canon 后走成员支，集键 ℕ）：∀ℕ t, t≤s + ∀ℕ t, t≤t+1 → s≤t+1 null（修复前命中）', () => {
    const spNat = fa('t', 'Nat', le(vr('t', 'Nat'), sV));
    const tautology = fa('t', 'Nat', le(vr('t', 'Nat'), plus1(vr('t', 'Nat'))));
    expect(supLeastMatch(le(sV, plus1(tFree)), [F('s.p', spNat, 's'), F('U', tautology)])).toBeNull();
  });
  it('裁决 #17 B ℕ 哨兵支直测（Real 量词不归一，裸原子形 ∀ℝ t, t≤X 可达）：s.p = ∀ℝ t, t≤s + ∀ℝ t, t≤t+1 → s≤t+1 null（去守卫即命中）；对照 ∀ℝ t, t≤y → 命中', () => {
    // 上一条经 canon 走成员支；本条不经 canon 改写直达 boundShape 的裸原子 ℕ 哨兵支（首参是量词变量 v）——
    // 守卫 isRealValuedBound(X, v) 对该支的直接覆盖：X = t+1 含 v → 不是上界命题
    const spSentinel = fa('t', 'Real', le(tFree, sV));                 // 集键 ℕ(t)（哨兵占位）
    const tautology = fa('t', 'Real', le(tFree, plus1(tFree)));
    expect(supLeastMatch(le(sV, plus1(tFree)), [F('s.p', spSentinel, 's'), F('U', tautology)])).toBeNull();
    const yBound = fa('t', 'Real', le(tFree, vr('y', 'Real')));
    const r = supLeastMatch(le(sV, vr('y', 'Real')), [F('s.p', spSentinel, 's'), F('U2', yBound)]);
    expect(r).not.toBeNull();
    expect(r!.propId).toBe('s.p');
  });
  it('裁决 #17 B 保留：∀t, t∈A ⟹ t≤y（y 自由 Real 账本变量）仍是合法上界命题 → s≤y 命中；复合实值 t 的上界 y+1 同', () => {
    const y = vr('y', 'Real');
    const spMem = fa('t', 'Real', imp(inA(tFree, A), le(tFree, sV)));
    const yBound = fa('t', 'Real', imp(inA(tFree, A), le(tFree, y)));
    const r = supLeastMatch(le(sV, y), [F('s.p', spMem, 's'), F('U', yBound)]);
    expect(r).not.toBeNull();
    expect(r!.propId).toBe('s.p');
    const r2 = supLeastMatch(le(sV, plus1(y)), [F('s.p', spMem, 's'), F('U2', fa('t', 'Real', imp(inA(tFree, A), le(tFree, plus1(y)))))]);
    expect(r2).not.toBeNull();
    // 走查例 1 的 s.p（∀ℝ t, t∈ℕ ⟹ t≤s，Real 量词不归一）+ U（t≤x0）仍配对
    const spN = fa('t', 'Real', imp(inA(tFree, vr('ℕ', 'RSet')), le(tFree, sV)));
    const uN = fa('t', 'Real', imp(inA(tFree, vr('ℕ', 'RSet')), le(tFree, vr('x0', 'Real'))));
    expect(supLeastMatch(le(sV, vr('x0', 'Real')), [F('s.p', spN, 's'), F('U', uN)])).not.toBeNull();
  });
});

describe('boundShape 指标形（裁决 #14：数列 sup 输出二分）', () => {
  // 手推：指标形上界 ∀ℕ n, aₙ≤X（canon 后 ∀n∈ℝ, n∈ℕ ⟹ aₙ≤X）与成员形 ∀t∈ℝ, t∈aₙ ⟹ t≤X 都是
  // 「X 是数列 aₙ 的上界」。boundShape 对两形都认，集键取序列项 aₙ 这个 Term 本身（成员形 in(t, aₙ)
  // 的集键也是 aₙ）——s.p 与学生上界命题交叉配对可行（探针 p4d 四种组合全通）。
  const aₙ = vr('aₙ', 'Seq');
  const s = vr('s', 'Real');
  const x0 = vr('x0', 'Real');
  const idx = (b: Term): Stmt => fa('n', 'Nat', le(aₙ, b));                                              // 指标形 ∀ℕ n, aₙ≤b
  const star = (b: Term): Stmt => fa('n', 'NatPos', le(aₙ, b));                                          // ℕ* 形（裁决 #11 canon 后同指标形）
  const mem = (b: Term): Stmt => fa('t', 'Real', imp(inA(vr('t', 'Real'), aₙ), le(vr('t', 'Real'), b)));  // 成员形 ∀t, t∈aₙ ⟹ t≤b
  const target = le(s, x0);
  const cases: Array<[string, (b: Term) => Stmt, (b: Term) => Stmt]> = [
    ['指标 s.p + 指标 U', idx, idx],
    ['指标 s.p + 成员 U', idx, mem],
    ['成员 s.p + 指标 U', mem, idx],
    ['成员 s.p + 成员 U', mem, mem],
    ['指标 s.p + ℕ* U', idx, star],
  ];
  it.each(cases)('%s ⟹ s≤x0 命中 sup_least', (_label, mkS, mkU) => {
    const r = supLeastMatch(target, [F('s.p', mkS(s), 's'), F('U', mkU(x0), undefined)]);
    expect(r).not.toBeNull();
    expect(r!.propId).toBe('s.p');
    expect(r!.via).toContain('sup_least');
  });
  it('对照：U 的 le 首参既非量词变量也非 Seq 变量 → 不认（s.p 用指标形，确保测到的是 U 侧）', () => {
    // ∀ℕ t, y≤X（canon 后 t∈ℕ ⟹ y≤X）：首参 y 是普通实变量，不是任何对象的上界形状。
    // 审查 Minor #4：s.p 须用可识别的指标形——否则 s 侧就找不到形状，用例测不到 U 首参
    const yBound = (b: Term): Stmt => fa('t', 'Nat', le(vr('y', 'Real'), b));
    expect(supLeastMatch(target, [F('s.p', idx(s), 's'), F('U', yBound(x0))])).toBeNull();
  });
  it('对照：implies 前件不是内建数集 ℕ（普通集合 A）→ 不走指标形分支', () => {
    const odd = (b: Term): Stmt => fa('n', 'Real', imp(inA(vr('n', 'Real'), vr('A', 'RSet')), le(aₙ, b)));
    expect(supLeastMatch(target, [F('s.p', odd(s), 's'), F('U', odd(x0))])).toBeNull();
  });
  it('对照：指标形与成员形不同序列不配对（s.p 关于 aₙ，U 关于 bₙ）', () => {
    const bSeq = (b: Term): Stmt => fa('n', 'Nat', le(vr('bₙ', 'Seq'), b));
    expect(supLeastMatch(target, [F('s.p', idx(s), 's'), F('U', bSeq(x0))])).toBeNull();
  });
  it('原 ℕ 哨兵分支不变：∀ℕ t, t≤s（owner s）+ ∀ℕ t, t≤x0 → 命中', () => {
    const nat = (b: Term): Stmt => fa('t', 'Nat', le(vr('t', 'Nat'), b));
    const r = supLeastMatch(target, [F('s.p', nat(s), 's'), F('U', nat(x0))]);
    expect(r).not.toBeNull();
    expect(r!.propId).toBe('s.p');
  });
  it('裸原子分支：学生文本 ∀ℝ n, aₙ≤X（Real 量词，canon 不归一）在引擎内即达裸原子分支 → 集键 aₙ，与成员形交叉配对', () => {
    // Nat/NatPos 量词在 supLeastMatch 入口即 canon 成 implies 形（走 implies 支）；Real 量词不归一，
    // 学生写 `∀ℝ n, aₙ≤X` 解析为裸原子形 forall n:Real, le(aₙ, X)——裸原子支在引擎内可达（审查 Minor #5）
    const bare = (b: Term): Stmt => fa('n', 'Real', le(aₙ, b));
    const r = supLeastMatch(target, [F('s.p', bare(s), 's'), F('U', mem(x0))]);
    expect(r).not.toBeNull();
    expect(r!.propId).toBe('s.p');
  });
  // 审查修复（Ruling P5）：指标形两支的 bound X 须为实数值项——不含量词变量 v、递归不含 Seq 变量
  //（aₙ₊₁ 的下标含 n 但引擎视为不透明名，「v 出现」抓不到，须靠排序判）。否则 ∀ℕ n, aₙ≤aₙ₊₁（单调
  // 递增条件，mono_bounded 流程里与 s.p 并存）会被当成「aₙ 以 aₙ₊₁ 为上界」→ s≤aₙ₊₁ 假阳性。
  it('审查修复（Ruling P5）：bound 是 Seq 变量 → 不认——∀ℕ n, aₙ≤aₙ₊₁ ⟹ s≤aₙ₊₁（implies 支与裸原子支同守卫）', () => {
    const succ = vr('aₙ₊₁', 'Seq');
    expect(supLeastMatch(le(s, succ), [F('s.p', idx(s), 's'), F('MB', fa('n', 'Nat', le(aₙ, succ)))])).toBeNull();
    expect(supLeastMatch(le(s, succ), [F('s.p', idx(s), 's'), F('MB2', fa('n', 'Real', le(aₙ, succ)))])).toBeNull();
  });
  it('审查修复（Ruling P5）：bound 含量词变量 → 不认——∀ℕ n, aₙ≤n ⟹ s≤n（n 自由）', () => {
    expect(supLeastMatch(le(s, vr('n', 'Nat')), [F('s.p', idx(s), 's'), F('W', fa('n', 'Nat', le(aₙ, vr('n', 'Nat'))))])).toBeNull();
  });
  it('审查修复对照：复合实值 bound（x0+1）仍认——守卫只拒非实数值项，不误拒算术项', () => {
    const x0p1 = bin('plus', x0, num('1'));
    const r = supLeastMatch(le(s, x0p1), [F('s.p', idx(s), 's'), F('U', idx(x0p1))]);
    expect(r).not.toBeNull();
    expect(r!.propId).toBe('s.p');
  });
});

describe('背景规则 seq_nonempty（裁决 #9）', () => {
  // 手推：数列按定义对一切指标有项（ℕ 非空），∃ℝ t, t∈aₙ 对 Seq 账本变量定义性恒真；
  // 集合/区间列（IntSeq 释名"闭区间列"）可能为空，不默认；内建数集 ℕ 非账本变量，不在默认集。
  const stWith = (vs: Array<{ name: string; sort: Sort }>): ReturnType<typeof mkLedger> => {
    let st = mkLedger();
    for (const v of vs) st = declareVar(st, { name: v.name, sort: v.sort, active: true, props: [] });
    return st;
  };
  it('正例：∃ℝ t, t∈aₙ（aₙ:Seq 账本变量）→ 结构满足', () => {
    const target = ex('t', 'Real', inA(vr('t', 'Real'), vr('aₙ', 'Seq')));
    const r = seqNonemptyMatch(target, stWith([{ name: 'aₙ', sort: 'Seq' }]));
    expect(r).not.toBeNull();
    expect(r!.via).toContain('数列默认非空');
    expect(r!.propId).toBe('结构:aₙ非空');
  });
  it('负例：集合与区间列排序不默认（IntSeq 虽名含 Seq，释名为闭区间列）', () => {
    const mk = (sort: Sort): Stmt => ex('t', 'Real', inA(vr('t', 'Real'), vr('A', sort)));
    expect(seqNonemptyMatch(mk('RSet'), stWith([{ name: 'A', sort: 'RSet' }]))).toBeNull();
    expect(seqNonemptyMatch(mk('IntSeq'), stWith([{ name: 'A', sort: 'IntSeq' }]))).toBeNull();
    expect(seqNonemptyMatch(mk('IntvSeqClosed'), stWith([{ name: 'A', sort: 'IntvSeqClosed' }]))).toBeNull();
  });
  it('负例：内建数集 ℕ 非账本变量 → 不默认（仍须规则 7 见证）', () => {
    const target = ex('t', 'Real', inA(vr('t', 'Real'), vr('ℕ', 'RSet')));
    expect(seqNonemptyMatch(target, mkLedger())).toBeNull();
  });
  it('负例：形状不符一律拒绝', () => {
    const st = stWith([{ name: 'aₙ', sort: 'Seq' }]);
    // 首参不是量词变量：∃t, s∈aₙ
    expect(seqNonemptyMatch(ex('t', 'Real', inA(vr('s', 'Real'), vr('aₙ', 'Seq'))), st)).toBeNull();
    // args 反序：∃t, aₙ∈t
    expect(seqNonemptyMatch(ex('t', 'Real', inA(vr('aₙ', 'Seq'), vr('t', 'Real'))), st)).toBeNull();
    // 集合项非变量（复合项）：∃t, t∈(aₙ+1)
    expect(seqNonemptyMatch(ex('t', 'Real', inA(vr('t', 'Real'), { kind: 'binop', op: 'plus', left: vr('aₙ', 'Seq'), right: num('1') })), st)).toBeNull();
    // 量词排序非 Real：∃ℕ t（本规则先按 sort≠Real 拒；theoremfn 路径 canonQuant 合取化后同样拒）
    expect(seqNonemptyMatch(ex('t', 'Nat', inA(vr('t', 'Nat'), vr('ℕ', 'RSet'))), st)).toBeNull();
    // body 非原子（合取）：∃t, t∈ℕ ∩ t>0
    expect(seqNonemptyMatch(ex('t', 'Real', andS(inA(vr('t', 'Real'), vr('ℕ', 'RSet')), gt(vr('t', 'Real'), num('0')))), st)).toBeNull();
  });
});

describe('relaxVariants（裁决 #15 B2：≤/≥ 正位置逐原子严格化）', () => {
  // 手推：前提关要的是「所给命题 ⟹ 条件模板」。把模板里某个子式换成逻辑更强的式子，只有在**单调位置**
  // （量词体、∩/∪ 各支、⟹ 右侧）上整体才更强；在反调位置（¬ 之下、⟹ 左侧）上整体反而更弱——
  // ¬(x≤y) ≡ x>y 换成 ¬(x<y) ≡ x≥y 是削弱。故只放松单调位置，且只 ≤→<、≥→> 单向
  // （模板本身是 < 的不生成 ≤：≤ε 版 Cauchy 是更弱前提，接受它不健全）。
  const x = vr('x', 'Real');
  const y = vr('y', 'Real');
  const u = vr('u', 'Real');
  const w = vr('w', 'Real');
  const inN = inA(x, vr('ℕ', 'RSet'));
  it('k=0 → 仅原式：无 ≤/≥ 原子，或只有 </>（不反向放宽）', () => {
    expect(relaxVariants(lt(x, y))).toEqual([lt(x, y)]);
    expect(relaxVariants(gt(x, y))).toEqual([gt(x, y)]);
    expect(relaxVariants(inN)).toEqual([inN]);
  });
  it('单原子 → 2 变体 [原式, 严格式]；原式居首（即输入对象，AST 不被改动）；ge→gt 同款', () => {
    const s = le(x, y);
    const vs = relaxVariants(s);
    expect(vs).toEqual([le(x, y), lt(x, y)]);
    expect(vs[0]).toBe(s);
    expect(s).toEqual(le(x, y));
    expect(relaxVariants(ge(x, y))).toEqual([ge(x, y), gt(x, y)]);
  });
  it('双原子 → 4 变体（逐原子：子集全枚举 ∅、{1}、{2}、{1,2}——混合形各占一档）', () => {
    expect(relaxVariants(andS(le(x, y), ge(u, w)))).toEqual([
      andS(le(x, y), ge(u, w)),
      andS(lt(x, y), ge(u, w)),
      andS(le(x, y), gt(u, w)),
      andS(lt(x, y), gt(u, w)),
    ]);
  });
  it('正位置：量词体、∩/∪ 各支、⟹ 右侧——深层原子同样收集，外围结构原样保留', () => {
    const aₙ = vr('aₙ', 'Seq');
    const M = vr('M', 'Real');
    const guard = inA(vr('n', 'Nat'), vr('ℕ', 'RSet'));
    // ∃M, ∀n, n∈ℕ ⟹ aₙ≤M（canon 后的指标形上界）：唯一 le 在 ⟹ 右侧
    const idx = ex('M', 'Real', fa('n', 'Nat', imp(guard, le(aₙ, M))));
    expect(relaxVariants(idx)).toEqual([idx, ex('M', 'Real', fa('n', 'Nat', imp(guard, lt(aₙ, M))))]);
    expect(relaxVariants(ex('M', 'Real', ge(x, y)))).toEqual([ex('M', 'Real', ge(x, y)), ex('M', 'Real', gt(x, y))]);
    expect(relaxVariants(orS(le(x, y), inN))).toEqual([orS(le(x, y), inN), orS(lt(x, y), inN)]);
  });
  it('极性：¬ 之下、⟹ 左侧的 ≤/≥ 不替换（替换会削弱命题）；双重否定/嵌套翻转后极性翻回正', () => {
    expect(relaxVariants(notS(le(x, y)))).toEqual([notS(le(x, y))]);
    expect(relaxVariants(imp(le(x, y), inN))).toEqual([imp(le(x, y), inN)]);
    // ¬¬(x≤y) ≡ x≤y：极性翻两次回正，生成 lt 变体
    expect(relaxVariants(notS(notS(le(x, y))))).toEqual([notS(notS(le(x, y))), notS(notS(lt(x, y)))]);
    // (x≤y ⟹ u≥w) ⟹ x∈ℕ ≡ (x>y ∨ ¬(u≥w)) ∨ x∈ℕ：x≤y 实为正位置（生成 lt），u≥w 为负位置（不动）
    const nested = imp(imp(le(x, y), ge(u, w)), inN);
    expect(relaxVariants(nested)).toEqual([nested, imp(imp(lt(x, y), ge(u, w)), inN)]);
  });
  it('上限：k=4 全枚举 16 个两两不同的变体；k>4 退化为 [原式, 全严格] 两档', () => {
    const four = andS(le(x, y), le(y, u), le(u, w), le(w, x));
    const vs4 = relaxVariants(four);
    expect(vs4).toHaveLength(16);
    expect(vs4[0]).toBe(four);
    expect(vs4[15]).toEqual(andS(lt(x, y), lt(y, u), lt(u, w), lt(w, x)));
    expect(new Set(vs4.map((v) => JSON.stringify(v))).size).toBe(16);
    const five = andS(four, le(x, u));
    const vs5 = relaxVariants(five);
    expect(vs5).toHaveLength(2);
    expect(vs5[0]).toBe(five);
    expect(vs5[1]).toEqual(andS(andS(lt(x, y), lt(y, u), lt(u, w), lt(w, x)), lt(x, u)));
  });
});

describe('经典否定互斥', () => {
  it('关系翻转：x>s 与 x≤s', () => {
    // 订正：简报原稿写 le(s,x0)（s≤x），但 ¬(x>s) = x≤s（§10 原子关系翻转 ≤↔> 原位翻，
    // 参数不换位）；s≤x 与 x>s 并不互斥（x>s 时二者同真）。
    expect(negationPair(gt(vr('x0', 'Real'), vr('s', 'Real')), le(vr('x0', 'Real'), vr('s', 'Real')))).toBe(true);
  });
  it('量词翻转：¬∀x P ≡ ∃x ¬P', () => {
    const P = fa('n', 'Nat', le(vr('n', 'Nat'), vr('x0', 'Real')));
    const notP = ex('n', 'Nat', gt(vr('n', 'Nat'), vr('x0', 'Real')));
    expect(negationPair(P, notP)).toBe(true);
  });
  it('非互斥：x>s 与 y>s', () => {
    expect(negationPair(gt(vr('x0', 'Real'), vr('s', 'Real')), gt(vr('y', 'Real'), vr('s', 'Real')))).toBe(false);
  });
});

describe('B1 ℕ* 归一（NatPos 与 Nat 同等 canonQuant，裁决 #11）', () => {
  // 引擎语义 ℕ=ℕ*={1,2,…}（语义 pin #1；SMT 层 INT_SORTS 早已同等）——canonQuant 是「同一命题两种
  // 写法归一」的归属地，NatPos 须与 Nat 同归一为 in(·,ℕ) 成员形式，否则 ∀ℕ* 与 ∀ℕ 在 matcher 因排序不同判不等
  const stSeq = () => {
    let st = mkLedger();
    st = declareVar(st, { name: 'aₙ', sort: 'Seq', active: true, props: [] });
    st = declareVar(st, { name: 'M', sort: 'Real', active: true, props: [] });
    return st;
  };
  it('∀ 形：matchEstablished(canon(∀ℕ n, aₙ≤M), [canon(∀ℕ* n, aₙ≤M)]) 非 null', () => {
    const target = canonQuant(fa('n', 'Nat', le(vr('aₙ', 'Seq'), vr('M', 'Real'))));
    const fact = canonQuant(fa('n', 'NatPos', le(vr('aₙ', 'Seq'), vr('M', 'Real'))));
    const r = matchEstablished(target, [F('B', fact)], stSeq());
    expect(r).not.toBeNull();
    expect(r!.propId).toBe('B');
  });
  it('∃ 形：∃ℕ* n, P 与 ∃ℕ n, P canon 后 α-equal，且为合取形（∃ 绝不前件化）', () => {
    const P = gt(vr('n', 'Nat'), num('0'));
    const star = canonQuant(ex('n', 'NatPos', P));
    const nat = canonQuant(ex('n', 'Nat', P));
    expect(alphaEqualSym(star, nat)).toBe(true);
    expect(star).toEqual(ex('n', 'Real', andS(inA(vr('n', 'Real'), vr('ℕ', 'RSet')), P)));
  });
  it('对照：∀ℝ n / ∀ℤ n 与 ∀ℕ n 不互认（Real 不归一、ℤ 守卫是另一集合，排序仍区分）', () => {
    const body = le(vr('aₙ', 'Seq'), vr('M', 'Real'));
    const nat = canonQuant(fa('n', 'Nat', body));
    const real = canonQuant(fa('n', 'Real', body));
    const int = canonQuant(fa('n', 'Int', body));
    expect(matchEstablished(nat, [F('R', real)], stSeq())).toBeNull();
    expect(matchEstablished(real, [F('N', nat)], stSeq())).toBeNull();
    expect(matchEstablished(nat, [F('Z', int)], stSeq())).toBeNull();
    expect(matchEstablished(int, [F('N2', nat)], stSeq())).toBeNull();
  });
});

describe('establishedFacts', () => {
  it('只收非灰命题的断言闭包', () => {
    let st = mkLedger();
    st = declareProp(st, { id: 'g', params: [], formula: gt(num('1'), num('0')), color: 'gray', badge: null, source: 'declared' });
    st = declareProp(st, { id: 'b', params: [], formula: lt(num('1'), num('2')), color: 'blue', badge: null, source: 'declared' });
    const facts = establishedFacts(st);
    expect(facts.map((f) => f.propId)).toEqual(['b']);
  });
});
