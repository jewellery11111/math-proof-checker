import { describe, it, expect } from 'vitest';
import { stmtPretty, termPretty } from '../../src/v2/pretty';
import { vr, num, gt, ge, lt, le, eqS, neS, fa, ex, imp, andS, orS, atom, bin, abs, ap, notS, setC } from '../../src/statement';
import { parseFormula } from '../../src/v2/parse';
import { canonQuant } from '../../src/v2/audit';
import type { Term, Stmt } from '../../src/types';

// 控制器裁决①：简报里的 inA 并非 statement.ts 既有助手，照 auditor.test.ts:33
// 先例在测试内定义局部原子构造器
const inA = (a: Term, b: Term): Stmt => atom('in', a, b);

// 常用项
const aₙ = vr('aₙ', 'Seq'); const aₘ = vr('aₘ', 'Seq');
const s = vr('s', 'Real'); const b = vr('b', 'Real'); const M = vr('M', 'Real'); const m = vr('m', 'Real');
const x = vr('x', 'Real'); const y = vr('y', 'Real'); const z = vr('z', 'Real'); const c = vr('c', 'Real');
const n = vr('n', 'Nat'); const t = vr('t', 'Real'); const ε = vr('ε', 'Real');
const A = vr('A', 'RSet'); const ℕ = vr('ℕ', 'RSet');
const P = (...vs: Term[]): Stmt => atom('P', ...vs);

describe('stmtPretty', () => {
  it('原子与量词（R5：量词体为单原子 → 去外层括号）', () => {
    expect(stmtPretty(fa('n', 'Nat', gt(vr('n', 'Nat'), num('0'))))).toBe('∀n∈ℕ, n>0');
    expect(stmtPretty(ex('x', 'Real', lt(vr('x', 'Real'), num('1'))))).toBe('∃x∈ℝ, x<1');
  });
  it('逻辑连接与守卫读法', () => {
    const q = imp(inA(vr('n', 'Real'), vr('ℕ', 'RSet')), gt(vr('n', 'Real'), num('0')));
    expect(stmtPretty(q)).toContain('∈ℕ');
    expect(stmtPretty(q)).toContain('⟶');
  });
  it('控制器目标示例（逐字）', () => {
    // R1 + R5 + R2
    expect(stmtPretty(fa('b', 'Real', imp(gt(b, num('0')), ex('n', 'Nat', gt(aₙ, bin('minus', s, b))))))).toBe('∀b>0, ∃n∈ℕ, aₙ>s-b');
    // R5
    expect(stmtPretty(fa('n', 'Nat', le(aₙ, s)))).toBe('∀n∈ℕ, aₙ≤s');
    // R3 + R5
    expect(stmtPretty(fa('t', 'Real', imp(inA(t, A), le(t, s))))).toBe('∀t∈A, t≤s');
    // R4
    expect(stmtPretty(fa('x', 'Real', fa('y', 'Real', andS(le(x, c), le(c, y)))))).toBe('∀x,y∈ℝ, x≤c ∩ c≤y');
  });
});

describe('R5：量词体为单原子时去外层括号', () => {
  it('正例：∃n, aₙ>s（数列 sup 输出 s.r 的内层）', () => {
    expect(stmtPretty(ex('n', 'Nat', gt(aₙ, s)))).toBe('∃n∈ℕ, aₙ>s');
  });
  it('对照：体不是单原子（∩ / ⟶ / ¬）保持原括号', () => {
    expect(stmtPretty(fa('n', 'Nat', andS(le(aₙ, s), le(s, aₙ))))).toBe('∀n∈ℕ,(aₙ≤s ∩ s≤aₙ)');
    expect(stmtPretty(fa('n', 'Nat', imp(gt(n, num('0')), le(aₙ, s))))).toBe('∀n∈ℕ,(n>0 ⟶ aₙ≤s)');
    expect(stmtPretty(fa('n', 'Nat', notS(le(aₙ, s))))).toBe('∀n∈ℕ,(¬(aₙ≤s))');
  });
});

describe('辖域界定：R1–R5 只作用于顶层或另一量词体内的量词，嵌在 ∩/∪/⟶/¬ 之下的保持原写法', () => {
  // 旧写法的体括号是辖域界定符：去掉后 `∀n∈ℕ, aₙ>s ∩ b>0`（and[∀n aₙ>s, b>0]）会被读成 ∀n 管到 b>0
  it('∩/∪ 各支里的量词不省体括号、不折叠、不合并', () => {
    expect(stmtPretty(andS(fa('n', 'Nat', gt(aₙ, s)), gt(b, num('0'))))).toBe('∀n∈ℕ,(aₙ>s) ∩ b>0');
    expect(stmtPretty(orS(fa('n', 'Nat', le(aₙ, s)), fa('n', 'Nat', ge(aₙ, s))))).toBe('∀n∈ℕ,(aₙ≤s) ∪ ∀n∈ℕ,(aₙ≥s)');
    expect(stmtPretty(andS(P(x), fa('n', 'Nat', fa('k', 'Nat', P(n, vr('k', 'Nat'))))))).toBe('P(x) ∩ ∀n∈ℕ,(∀k∈ℕ,(P(n, k)))');
    // R1 / R3 的形状在 ∩ 支里同样不折
    expect(stmtPretty(andS(fa('b', 'Real', imp(gt(b, num('0')), P(b))), P(x)))).toBe('∀b∈ℝ,(b>0 ⟶ P(b)) ∩ P(x)');
    expect(stmtPretty(andS(fa('t', 'Real', imp(inA(t, A), le(t, s))), P(x)))).toBe('∀t∈ℝ,(t∈A ⟶ t≤s) ∩ P(x)');
  });
  it('⟶ 两侧的量词保持原写法（前件：∀n∈ℕ, aₙ>s ⟶ b>0 会被读成 ∀n 管到 b>0）', () => {
    expect(stmtPretty(imp(fa('n', 'Nat', gt(aₙ, s)), gt(b, num('0'))))).toBe('∀n∈ℕ,(aₙ>s) ⟶ b>0');
    expect(stmtPretty(imp(gt(b, num('0')), fa('n', 'Nat', gt(aₙ, s))))).toBe('b>0 ⟶ ∀n∈ℕ,(aₙ>s)');
  });
  it('¬ 之下保持原写法；集合构造器 {v | …} 的花括号界定辖域 → 自然形', () => {
    expect(stmtPretty(notS(fa('n', 'Nat', le(aₙ, s))))).toBe('¬(∀n∈ℕ,(aₙ≤s))');
    expect(termPretty(setC('x', 'Real', fa('n', 'Nat', le(aₙ, x))))).toBe('{x | ∀n∈ℕ, aₙ≤x}');
  });
  it('量词体内的量词是自然形（辖域同样延伸到末尾）；体内 ⟶ 两侧的量词仍保持原写法', () => {
    // s.r 的体是 ∃n（R1 折叠后的体）→ 自然形
    expect(stmtPretty(fa('b', 'Real', imp(gt(b, num('0')), ex('n', 'Nat', gt(aₙ, s)))))).toBe('∀b>0, ∃n∈ℕ, aₙ>s');
    // 未折叠的体内是 ⟶：⟶ 两侧回到原写法
    expect(stmtPretty(fa('n', 'Nat', imp(gt(n, num('0')), ex('k', 'Nat', gt(aₙ, n)))))).toBe('∀n∈ℕ,(n>0 ⟶ ∃k∈ℕ,(aₙ>n))');
    expect(stmtPretty(fa('x', 'Real', fa('y', 'Real', imp(le(x, y), fa('z', 'Real', P(z))))))).toBe('∀x,y∈ℝ,(x≤y ⟶ ∀z∈ℝ,(P(z)))');
  });
});

describe('R1：受限量词并入 binder——∀ v:Real, rel(v,rhs) ⟹ X → ∀v>0, X；∃ v:Real, rel(v,rhs) ∩ X → ∃v>0, X（裁决 #20）', () => {
  it('正例：sup 数列输出 s.r = ∀b>0, ∃n∈ℕ, aₙ>s-b', () => {
    expect(stmtPretty(fa('b', 'Real', imp(gt(b, num('0')), ex('n', 'Nat', gt(aₙ, bin('minus', s, b))))))).toBe('∀b>0, ∃n∈ℕ, aₙ>s-b');
  });
  it('关系符原样保留：≥ / < / ≤，rhs 可为变量项', () => {
    // ∃ 的输入按裁决 #20 取合取形（解析层对 `∃ℝ ε≥0, X` / `∃ℝ ε>0, ∀y∈ℝ, …` 的产物）
    expect(stmtPretty(ex('ε', 'Real', andS(ge(ε, num('0')), P(ε))))).toBe('∃ε≥0, P(ε)');
    expect(stmtPretty(fa('x', 'Real', imp(lt(x, num('1')), P(x))))).toBe('∀x<1, P(x)');
    expect(stmtPretty(fa('x', 'Real', imp(le(x, M), P(x))))).toBe('∀x≤M, P(x)');
    expect(stmtPretty(ex('ε', 'Real', andS(gt(ε, num('0')), fa('y', 'Real', imp(gt(abs(y), ε), P(y))))))).toBe('∃ε>0, ∀y∈ℝ,(|y|>ε ⟶ P(y))');
  });
  it('并入后的体不是单原子：∩ 直接接、⟶ 保留括号以明示辖域', () => {
    expect(stmtPretty(fa('b', 'Real', imp(gt(b, num('0')), andS(P(b), le(b, M)))))).toBe('∀b>0, P(b) ∩ b≤M');
    expect(stmtPretty(fa('b', 'Real', imp(gt(b, num('0')), imp(P(b), le(b, M)))))).toBe('∀b>0,(P(b) ⟶ b≤M)');
  });
  it('对照：量词排序非 Real 不并入（ℕ 的域信息不能丢）', () => {
    expect(stmtPretty(fa('n', 'Nat', imp(gt(n, num('0')), P(n))))).toBe('∀n∈ℕ,(n>0 ⟶ P(n))');
  });
  it('对照：rhs 含量词变量不并入', () => {
    expect(stmtPretty(fa('x', 'Real', imp(gt(x, bin('plus', x, num('1'))), P(x))))).toBe('∀x∈ℝ,(x>x+1 ⟶ P(x))');
  });
  it('对照：界原子首参不是裸变量不并入', () => {
    expect(stmtPretty(fa('x', 'Real', imp(gt(bin('plus', x, num('1')), num('0')), P(x))))).toBe('∀x∈ℝ,(x+1>0 ⟶ P(x))');
  });
  it('对照：关系是 eq / ne 不并入', () => {
    expect(stmtPretty(fa('x', 'Real', imp(eqS(x, num('0')), P(x))))).toBe('∀x∈ℝ,(x=0 ⟶ P(x))');
  });
  it('对照：体不是 ⟶ 不并入', () => {
    expect(stmtPretty(fa('x', 'Real', andS(gt(x, num('0')), P(x))))).toBe('∀x∈ℝ,(x>0 ∩ P(x))');
  });
});

describe('R1 ∃ 合取形（裁决 #20）：∃ v:Real, rel(v,rhs) ∩ X → ∃v>0, X——界条件并入 binder（与 ∀ 的前件形对称）', () => {
  const cauchyBody = lt(abs(bin('minus', aₙ, aₘ)), ε);   // |aₙ-aₘ|<ε
  it('正例：∃ε∈ℝ,(ε>0 ∩ |aₙ-aₘ|<ε) → ∃ε>0, |aₙ-aₘ|<ε', () => {
    expect(stmtPretty(ex('ε', 'Real', andS(gt(ε, num('0')), cauchyBody)))).toBe('∃ε>0, |aₙ-aₘ|<ε');
  });
  it('往返（T5 渲染不回归）：学生文本 ∃ℝ ε>0, abs(aₙ-aₘ)<ε 解析 → 渲染回 ∃ε>0, |aₙ-aₘ|<ε；∀ℝ ε>0, … 的前件形渲染不变', () => {
    const e = parseFormula('∃ℝ ε>0, abs(aₙ-aₘ)<ε', { aₙ: 'Seq' });
    const f = parseFormula('∀ℝ ε>0, abs(aₙ-aₘ)<ε', { aₙ: 'Seq' });
    expect(e.ok && f.ok).toBe(true);
    if (!e.ok || !f.ok) return;
    expect(stmtPretty(e.value.formula)).toBe('∃ε>0, |aₙ-aₘ|<ε');
    expect(stmtPretty(f.value.formula)).toBe('∀ε>0, |aₙ-aₘ|<ε');
  });
  it('界支可在后：∃ε, P(ε) ∩ ε>0 → ∃ε>0, P(ε)', () => {
    expect(stmtPretty(ex('ε', 'Real', andS(P(ε), gt(ε, num('0')))))).toBe('∃ε>0, P(ε)');
  });
  it('并入后的体：单原子去括号、∩ 直接接、内层量词自然形、⟶ 保留括号以明示辖域', () => {
    expect(stmtPretty(ex('ε', 'Real', andS(gt(ε, num('0')), andS(P(ε), le(ε, M)))))).toBe('∃ε>0, P(ε) ∩ ε≤M');
    expect(stmtPretty(ex('ε', 'Real', andS(gt(ε, num('0')), fa('n', 'Nat', lt(aₙ, ε)))))).toBe('∃ε>0, ∀n∈ℕ, aₙ<ε');
    expect(stmtPretty(ex('ε', 'Real', andS(gt(ε, num('0')), imp(P(ε), le(ε, M)))))).toBe('∃ε>0,(P(ε) ⟶ ε≤M)');
  });
  it('两支都是界：取首支作 binder——∃ε, ε>0 ∩ ε<1 → ∃ε>0, ε<1（两支都是界条件，并入任一都语义等价）', () => {
    expect(stmtPretty(ex('ε', 'Real', andS(gt(ε, num('0')), lt(ε, num('1')))))).toBe('∃ε>0, ε<1');
  });
  it('与 R3 的优先级：成员限制作 binder、界条件留体（两形都认时 R3 先）', () => {
    // 裁决 #12 的 ∃∈ 合取化产物 `∃t∈A, t>0` 仍按成员形渲染，不得被 R1 抢折成 `∃t>0, t∈A`
    expect(stmtPretty(ex('t', 'Real', andS(inA(t, A), gt(t, num('0')))))).toBe('∃t∈A, t>0');
    expect(stmtPretty(ex('t', 'Real', andS(gt(t, num('0')), inA(t, A))))).toBe('∃t∈A, t>0');
  });
  it('canonQuant 产物（Nat 带界 ∃）：∃n, n∈ℕ ∩ (n>5 ∩ aₙ>0) → ∃n∈ℕ, n>5 ∩ aₙ>0（域并入 binder、界条件留体）', () => {
    const typed = parseFormula('∃ℕ n>5, aₙ>0', { aₙ: 'Seq' });
    expect(typed.ok).toBe(true);
    if (!typed.ok) return;
    expect(stmtPretty(typed.value.formula)).toBe('∃n∈ℕ,(n>5 ∩ aₙ>0)');   // 未 canon：Nat 排序的界不并入（域信息不能丢）
    expect(stmtPretty(canonQuant(typed.value.formula))).toBe('∃n∈ℕ, n>5 ∩ aₙ>0');
  });
  it('对照：and 不是恰两支不折', () => {
    expect(stmtPretty(ex('ε', 'Real', andS(gt(ε, num('0')), P(ε), le(ε, M))))).toBe('∃ε∈ℝ,(ε>0 ∩ P(ε) ∩ ε≤M)');
  });
  it('对照：量词排序非 Real 不并入（ℕ 的域信息不能丢）', () => {
    expect(stmtPretty(ex('n', 'Nat', andS(gt(n, num('5')), P(n))))).toBe('∃n∈ℕ,(n>5 ∩ P(n))');
  });
  it('对照：界原子形状不符不并入（rhs 含量词变量 / 首参不是裸变量 / eq·ne）', () => {
    expect(stmtPretty(ex('x', 'Real', andS(gt(x, bin('plus', x, num('1'))), P(x))))).toBe('∃x∈ℝ,(x>x+1 ∩ P(x))');
    expect(stmtPretty(ex('x', 'Real', andS(gt(bin('plus', x, num('1')), num('0')), P(x))))).toBe('∃x∈ℝ,(x+1>0 ∩ P(x))');
    expect(stmtPretty(ex('x', 'Real', andS(eqS(x, num('0')), P(x))))).toBe('∃x∈ℝ,(x=0 ∩ P(x))');
    expect(stmtPretty(ex('x', 'Real', andS(neS(x, num('0')), P(x))))).toBe('∃x∈ℝ,(x≠0 ∩ P(x))');
  });
  it('对照：∃ 的 implies 形不再并入——∃ε, ε>0 ⟹ P(ε) 是恒真式，并入会把它显示成 ∃ε>0, P(ε)（与 R3「∃ 的 implies 形不折」同款）', () => {
    expect(stmtPretty(ex('ε', 'Real', imp(gt(ε, num('0')), P(ε))))).toBe('∃ε∈ℝ,(ε>0 ⟶ P(ε))');
    expect(stmtPretty(ex('ε', 'Real', imp(ge(ε, num('0')), P(ε))))).toBe('∃ε∈ℝ,(ε≥0 ⟶ P(ε))');
  });
  it('对照：∀ 的合取形不并入（∀x, x>0 ∩ P(x) 与 ∀x>0, P(x) 语义不同——界条件作前件才是 ∀ 的写法）', () => {
    expect(stmtPretty(fa('x', 'Real', andS(gt(x, num('0')), P(x))))).toBe('∀x∈ℝ,(x>0 ∩ P(x))');
  });
  it('辖域界定：∩/∪/⟶/¬ 之下的 ∃ 合取形量词保持原写法（不并入）', () => {
    expect(stmtPretty(andS(ex('ε', 'Real', andS(gt(ε, num('0')), P(ε))), P(x)))).toBe('∃ε∈ℝ,(ε>0 ∩ P(ε)) ∩ P(x)');
    expect(stmtPretty(notS(ex('ε', 'Real', andS(gt(ε, num('0')), P(ε)))))).toBe('¬(∃ε∈ℝ,(ε>0 ∩ P(ε)))');
  });
});

describe('R3：成员限制折回 binder——∀v, v∈S ⟹ P → ∀v∈S, P；∃v, v∈S ∩ P → ∃v∈S, P', () => {
  it('正例：∀t∈A, t≤s', () => {
    expect(stmtPretty(fa('t', 'Real', imp(inA(t, A), le(t, s))))).toBe('∀t∈A, t≤s');
  });
  it('正例：canonQuant 产物（判断语句两侧归一后的 ℕ 成员形式）渲染回排序写法', () => {
    const nR = vr('n', 'Real');
    expect(stmtPretty(fa('n', 'Real', imp(inA(nR, ℕ), le(aₙ, s))))).toBe('∀n∈ℕ, aₙ≤s');
    expect(stmtPretty(ex('n', 'Real', andS(inA(nR, ℕ), gt(aₙ, s))))).toBe('∃n∈ℕ, aₙ>s');
  });
  it('正例：exists 合取形的 in 支可在后（裁决 #12 的 ∃∈ 合取化）', () => {
    expect(stmtPretty(ex('t', 'Real', andS(le(t, s), inA(t, A))))).toBe('∃t∈A, t≤s');
  });
  it('折回后的体不是单原子：⟶ 保留括号', () => {
    expect(stmtPretty(fa('t', 'Real', imp(inA(t, A), imp(gt(t, s), P(t)))))).toBe('∀t∈A,(t>s ⟶ P(t))');
  });
  it('对照：exists 的 implies 形不折（∃ 绝不前件化——∃t, t∈A ⟹ P 与 ∃t∈A, P 语义不同）', () => {
    expect(stmtPretty(ex('t', 'Real', imp(inA(t, A), le(t, s))))).toBe('∃t∈ℝ,(t∈A ⟶ t≤s)');
  });
  it('对照：∀ 的合取形不折', () => {
    expect(stmtPretty(fa('t', 'Real', andS(inA(t, A), le(t, s))))).toBe('∀t∈ℝ,(t∈A ∩ t≤s)');
  });
  it('对照：and 不是恰两支不折', () => {
    expect(stmtPretty(ex('t', 'Real', andS(inA(t, A), le(t, s), P(t))))).toBe('∃t∈ℝ,(t∈A ∩ t≤s ∩ P(t))');
  });
  it('对照：两支都是 in 守卫时不折（域不唯一）', () => {
    expect(stmtPretty(ex('t', 'Real', andS(inA(t, A), inA(t, ℕ))))).toBe('∃t∈ℝ,(t∈A ∩ t∈ℕ)');
  });
  it('对照：in 首参不是量词变量不折', () => {
    expect(stmtPretty(fa('t', 'Real', imp(inA(x, A), le(t, s))))).toBe('∀t∈ℝ,(x∈A ⟶ t≤s)');
  });
  it('对照：S 含量词变量不折', () => {
    expect(stmtPretty(fa('t', 'Real', imp(inA(t, ap(A, t)), le(t, s))))).toBe('∀t∈ℝ,(t∈A(t) ⟶ t≤s)');
  });
});

describe('R4：相邻同类同排序量词合并', () => {
  it('正例：∀x,y∈ℝ；∃M,m∈ℝ；三级递归', () => {
    expect(stmtPretty(fa('x', 'Real', fa('y', 'Real', andS(le(x, c), le(c, y)))))).toBe('∀x,y∈ℝ, x≤c ∩ c≤y');
    expect(stmtPretty(ex('M', 'Real', ex('m', 'Real', fa('n', 'Nat', andS(le(m, aₙ), le(aₙ, M))))))).toBe('∃M,m∈ℝ, ∀n∈ℕ,(m≤aₙ ∩ aₙ≤M)');
    expect(stmtPretty(fa('x', 'Real', fa('y', 'Real', fa('z', 'Real', andS(le(x, y), le(y, z))))))).toBe('∀x,y,z∈ℝ, x≤y ∩ y≤z');
  });
  it('正例：合并后的体若是 ⟶ 保留括号（辖域明示）', () => {
    expect(stmtPretty(fa('x', 'Real', fa('y', 'Real', imp(le(x, y), P(y)))))).toBe('∀x,y∈ℝ,(x≤y ⟶ P(y))');
  });
  it('正例：与 R1 叠加——外层并入界、内层同类合并', () => {
    expect(stmtPretty(fa('b', 'Real', imp(gt(b, num('0')), fa('n', 'Nat', fa('k', 'Nat', P(n, vr('k', 'Nat')))))))).toBe('∀b>0, ∀n,k∈ℕ, P(n, k)');
  });
  it('正例：合并在异排序处停下，其后同排序的仍合并', () => {
    expect(stmtPretty(fa('x', 'Real', fa('y', 'Nat', fa('k', 'Nat', gt(x, vr('k', 'Nat'))))))).toBe('∀x∈ℝ,(∀y,k∈ℕ, x>k)');
  });
  it('对照：排序不同不合并', () => {
    expect(stmtPretty(fa('x', 'Real', fa('y', 'Nat', gt(x, vr('y', 'Nat')))))).toBe('∀x∈ℝ,(∀y∈ℕ, x>y)');
  });
  it('对照：量词种类不同不合并', () => {
    expect(stmtPretty(fa('x', 'Real', ex('y', 'Real', le(y, x))))).toBe('∀x∈ℝ,(∃y∈ℝ, y≤x)');
  });
  it('对照：内层是可折叠 binder（R3）不合并', () => {
    expect(stmtPretty(fa('x', 'Real', fa('y', 'Real', imp(inA(y, A), le(y, x)))))).toBe('∀x∈ℝ,(∀y∈A, y≤x)');
  });
  it('对照：同名变量（遮蔽）不合并', () => {
    expect(stmtPretty(fa('x', 'Real', fa('x', 'Real', P(x))))).toBe('∀x∈ℝ,(∀x∈ℝ, P(x))');
  });
});

describe('R2：关系原子操作数 / abs 内层的整项 binop 省最外层括号', () => {
  it('正例：(s-b) → s-b、|(aₙ-aₘ)| → |aₙ-aₘ|、(2·n)>M → 2·n>M', () => {
    expect(stmtPretty(gt(aₙ, bin('minus', s, b)))).toBe('aₙ>s-b');
    expect(termPretty(abs(bin('minus', aₙ, aₘ)))).toBe('|aₙ-aₘ|');
    expect(stmtPretty(gt(bin('times', num('2'), n), M))).toBe('2·n>M');
    expect(stmtPretty(le(bin('plus', m, num('1')), aₙ))).toBe('m+1≤aₙ');
  });
  it('嵌套优先级：只省最外层，binop 内部的 binop 保留括号', () => {
    // 减法不结合：b-(c-y) 的内层括号不可省（外层作为关系操作数省掉）
    expect(stmtPretty(gt(aₙ, bin('minus', b, bin('minus', c, y))))).toBe('aₙ>b-(c-y)');
    // 外层省掉后，内层仍带括号
    expect(stmtPretty(gt(bin('minus', bin('minus', aₙ, s), b), c))).toBe('(aₙ-s)-b>c');
    // 保守：a+(b·c) 的内层也不动
    expect(stmtPretty(gt(bin('plus', aₙ, bin('times', s, b)), c))).toBe('aₙ+(s·b)>c');
    // abs 内层同理
    expect(termPretty(abs(bin('minus', aₙ, bin('plus', aₘ, s))))).toBe('|aₙ-(aₘ+s)|');
  });
  it('对照：非关系原子 / 非 abs 语境的 binop 仍带括号', () => {
    expect(termPretty({ kind: 'binop', op: 'plus', left: num('1'), right: num('2') })).toBe('(1+2)');
    expect(stmtPretty(P(bin('plus', x, num('1'))))).toBe('P((x+1))');
    expect(termPretty(ap(vr('lim', 'RSet'), bin('minus', aₙ, num('1'))))).toBe('lim((aₙ-1))');
    // ∈/⊂ 的操作数不在 R2 范围（控制器只列关系原子与 abs）
    expect(stmtPretty(inA(bin('plus', m, num('1')), ℕ))).toBe('(m+1)∈ℕ');
    // pow 底数、区间端点不动
    expect(stmtPretty(gt({ kind: 'pow', base: bin('plus', x, num('1')), exp: num('2') }, c))).toBe('(x+1)^2>c');
  });
});

describe('termPretty', () => {
  it('算式与 abs', () => {
    expect(termPretty({ kind: 'binop', op: 'plus', left: num('1'), right: num('2') })).toBe('(1+2)');
    expect(termPretty(abs(aₙ))).toBe('|aₙ|');
  });
});
