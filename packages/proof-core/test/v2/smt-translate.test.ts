import { describe, it, expect } from 'vitest';
import { translateAudit, classifySorts } from '../../src/v2/smt-translate';
import { vr, num, gt, le, eqS, fa, ex, imp, inA, subsetA, absT } from '../../src/v2/builders';
import { parseFormula } from '../../src/v2/parse';
import { canonQuant } from '../../src/v2/audit';
import type { Sort, Stmt, Term } from '../../src/types';

const base = { sortEnv: { s: 'Real', m: 'Nat' } as Record<string, Sort>, defs: [] as never[] };

describe('classifySorts 域约定', () => {
  it('ℕ→Int≥1；Real→Real', () => {
    const c = classifySorts({ m: 'Nat', s: 'Real', k: 'Int', q: 'Rat' });
    expect(c.intVars).toEqual(['m', 'k']);
    expect(c.realVars).toEqual(['s', 'q']);
  });
});

describe('translateAudit', () => {
  it('线性比较生成 assert 片段', () => {
    const r = translateAudit({ ...base, context: [], premises: [gt(vr('s', 'Real'), num('2'))], conclusion: gt(vr('s', 'Real'), num('1')) });
    expect(r.kind).toBe('ok');
    if (r.kind !== 'ok') return;
    expect(r.assertions.join('\n')).toContain('(assert (not (> s 1)))');
    expect(r.declarations.join('\n')).toContain('(declare-const s Real)');
  });
  it('ℕ 量词：域声明含 (>= v 1)，canon 守卫不重复翻译', () => {
    const body = imp(inA(vr('n', 'Real'), vr('ℕ', 'RSet')), gt(vr('n', 'Real'), num('0')));
    const r = translateAudit({ ...base, context: [], premises: [{ kind: 'forall', var: 'n', sort: 'Real', body }], conclusion: undefined });
    expect(r.kind).toBe('ok');
    if (r.kind !== 'ok') return;
    expect(r.declarations.join('\n')).toContain('(declare-const n Int)');
    expect(r.declarations.join('\n')).toContain('(assert (>= n 1))');
    expect(r.assertions.join('\n')).not.toContain('ℕ');
  });
  it('Int 变量非线性乘积 → refuse（Review Focus #4）', () => {
    const r = translateAudit({ ...base, context: [], premises: [gt({ kind: 'binop', op: 'times', left: vr('m', 'Nat'), right: vr('m', 'Nat') }, num('1'))], conclusion: gt(vr('m', 'Nat'), num('0')) });
    expect(r.kind).toBe('refuse');
    if (r.kind !== 'refuse') return;
    expect(r.reason).toContain('非线性');
  });
  it('函数/集合语义对象作数值项 → refuse（健全性：数列不是单个实数）', () => {
    // 旧编码把 aₙ 压成单个 Real 常量——指标 n 从语句体中消失，量词空壳化，
    // 「∃ℝ M, ∀ℕ n, aₙ≤M」这类非永真式被错判 holds（notice 会误染绿）
    const premise = fa('n', 'Nat', le(vr('aₙ', 'Seq'), vr('M', 'Real')));
    const r = translateAudit({ sortEnv: { 'aₙ': 'Seq', M: 'Real' }, defs: [], context: [], premises: [premise], conclusion: undefined });
    expect(r.kind).toBe('refuse');
    if (r.kind !== 'refuse') return;
    expect(r.reason).toContain('函数/集合语义');
  });
  it('对照：同形状的实数变量照常翻译', () => {
    const premise = fa('n', 'Nat', le(vr('x', 'Real'), vr('M', 'Real')));
    const r = translateAudit({ sortEnv: { x: 'Real', M: 'Real' }, defs: [], context: [], premises: [premise], conclusion: undefined });
    expect(r.kind).toBe('ok');
  });
  it('表驱动：全部 10 个函数/集合语义排序作数值项 → 一律 refuse', () => {
    const objectSorts: Sort[] = ['Seq', 'RSet', 'IntSeq', 'Cover', 'Intv', 'IntvOpen', 'IntvClosed', 'IntvSeq', 'IntvSeqOpen', 'IntvSeqClosed'];
    for (const sort of objectSorts) {
      const r = translateAudit({
        sortEnv: { A: sort, M: 'Real' },
        defs: [],
        context: [],
        premises: [le(vr('A', sort), vr('M', 'Real'))],
        conclusion: undefined,
      });
      expect(r.kind, `排序 ${sort} 应 refuse`).toBe('refuse');
    }
  });
  it('in(·,ℝ) 恒真捷径：首参含函数/集合语义对象 → refuse（曾无条件 true 使 aₙ∈ℝ 误判绿）', () => {
    const r = translateAudit({ sortEnv: { 'aₙ': 'Seq' }, defs: [], context: [], premises: [inA(vr('aₙ', 'Seq'), vr('ℝ', 'RSet'))], conclusion: undefined });
    expect(r.kind).toBe('refuse');
    if (r.kind !== 'refuse') return;
    expect(r.reason).toContain('恒真捷径不适用');
  });
  it('in(·,ℝ) 恒真捷径残余准入洞：数集常量与对象指数 → refuse（ℕ∈ℝ、2**aₙ∈ℝ 曾误判绿）', () => {
    for (const first of [vr('ℕ', 'RSet'), { kind: 'pow', base: num('2'), exp: vr('aₙ', 'Seq') } as Term]) {
      const r = translateAudit({ sortEnv: { 'aₙ': 'Seq' }, defs: [], context: [], premises: [inA(first, vr('ℝ', 'RSet'))], conclusion: undefined });
      expect(r.kind, `首参 ${JSON.stringify(first)} 应 refuse`).toBe('refuse');
    }
  });
  it('in(·,ℝ) 对照：实值变量的 ℝ 成员照常恒真', () => {
    const r = translateAudit({ ...base, context: [], premises: [inA(vr('s', 'Real'), vr('ℝ', 'RSet'))], conclusion: undefined });
    expect(r.kind).toBe('ok');
    if (r.kind !== 'ok') return;
    expect(r.assertions.join('\n')).toContain('(assert true)');
  });
  it('abs → ite 展开', () => {
    const r = translateAudit({ ...base, context: [], premises: [], conclusion: gt(absT(vr('s', 'Real')), num('0')) });
    expect(r.kind).toBe('ok');
    if (r.kind !== 'ok') return;
    expect(r.assertions.join('\n')).toContain('(ite (>= s 0) s (- s))');
  });
  it('FUNCS/超越 → refuse（永不判绿方向）', () => {
    // 负向用例：apply 项混入 Stmt 位置（畸形 AST 须 refuse 而非崩溃）——类型层双断言承载
    const lim = { kind: 'apply' as const, f: { kind: 'const' as const, name: 'lim', sort: 'RSet' as const }, arg: vr('aₙ', 'Seq') };
    const r = translateAudit({ ...base, context: [], premises: [lim as unknown as Stmt], conclusion: undefined });
    expect(r.kind).toBe('refuse');
  });
});

describe('翻译规则细节（spec §7.2 表行）', () => {
  const pw = (b: Term, e: Term): Term => ({ kind: 'pow', base: b, exp: e });
  const bin = (op: 'plus' | 'minus' | 'times' | 'div', l: Term, r: Term): Term => ({ kind: 'binop', op, left: l, right: r });

  it('除法直译为 SMT Real 除法：Int 型实参 to_real 提升（SMT Int/Int 是整除，须避开）', () => {
    const env = { n: 'Nat' } as Record<string, Sort>;
    const r = translateAudit({ sortEnv: env, defs: [], context: [], premises: [eqS(bin('div', num('1'), vr('n', 'Nat')), num('0'))], conclusion: undefined });
    expect(r.kind).toBe('ok');
    if (r.kind !== 'ok') return;
    expect(r.assertions.join('\n')).toContain('(/ (to_real 1) (to_real n))');
  });
  it('小数字面量是 SMT Real 字面量：Int 域除法中不包 to_real（to_real 仅 Int→Real）', () => {
    const env = { m: 'Nat' } as Record<string, Sort>;
    const r = translateAudit({ sortEnv: env, defs: [], context: [], premises: [eqS(bin('div', num('0.5'), vr('m', 'Nat')), num('0'))], conclusion: undefined });
    expect(r.kind).toBe('ok');
    if (r.kind !== 'ok') return;
    const a = r.assertions.join('\n');
    expect(a).toContain('(/ 0.5 (to_real m))');
    expect(a).not.toContain('(to_real 0.5)');
  });
  it('混合积 (* x n)（两端含变量且有 Int 变量）→ refuse', () => {
    const r = translateAudit({ ...base, context: [], premises: [gt(bin('times', vr('s', 'Real'), vr('m', 'Nat')), num('0'))], conclusion: undefined });
    expect(r.kind).toBe('refuse');
    if (r.kind !== 'refuse') return;
    expect(r.reason).toContain('非线性');
  });
  it('Real 变量积 (* s t) 允许（Z3 QF_NRA 可判）', () => {
    const env = { s: 'Real', t: 'Real' } as Record<string, Sort>;
    const r = translateAudit({ sortEnv: env, defs: [], context: [], premises: [gt(bin('times', vr('s', 'Real'), vr('t', 'Real')), num('0'))], conclusion: undefined });
    expect(r.kind).toBe('ok');
    if (r.kind !== 'ok') return;
    expect(r.assertions.join('\n')).toContain('(> (* s t) 0)');
  });
  it('Int 变量乘常量 (* 2 m) 允许（线性）', () => {
    const r = translateAudit({ ...base, context: [], premises: [gt(bin('times', num('2'), vr('m', 'Nat')), num('0'))], conclusion: undefined });
    expect(r.kind).toBe('ok');
    if (r.kind !== 'ok') return;
    expect(r.assertions.join('\n')).toContain('(* 2 m)');
  });
  it('pow：非负整数字面量指数连乘（0 → 1），其余指数 refuse', () => {
    const ok2 = translateAudit({ ...base, context: [], premises: [gt(pw(vr('s', 'Real'), num('2')), num('0'))], conclusion: undefined });
    expect(ok2.kind === 'ok' && ok2.assertions.join('\n')).toContain('(* s s)');
    const ok0 = translateAudit({ ...base, context: [], premises: [eqS(pw(vr('s', 'Real'), num('0')), num('1'))], conclusion: undefined });
    expect(ok0.kind).toBe('ok');
    const frac = translateAudit({ ...base, context: [], premises: [gt(pw(vr('s', 'Real'), num('0.5')), num('0'))], conclusion: undefined });
    expect(frac.kind).toBe('refuse');
    const varExp = translateAudit({ ...base, context: [], premises: [gt(pw(vr('s', 'Real'), vr('k', 'Real')), num('0'))], conclusion: undefined });
    expect(varExp.kind === 'refuse' && varExp.reason).toContain('指数');
    const hugeExp = translateAudit({ ...base, context: [], premises: [gt(pw(vr('s', 'Real'), num('999999999')), num('0'))], conclusion: undefined });
    expect(hugeExp.kind).toBe('refuse');   // 超大指数不连乘到挂死，保守 refuse
  });
  it('subset 未定义指标区间 → refuse（Task 5 已接管区间代数分支）；covered → 「族并语法未支持」refuse', () => {
    const sub = translateAudit({ ...base, context: [], premises: [subsetA(vr('I₁', 'IntvSeq'), vr('I₂', 'IntvSeq'))], conclusion: undefined });
    expect(sub.kind === 'refuse' && sub.reason).toContain('指标区间未定义');
    const cov = translateAudit({ ...base, context: [], premises: [{ kind: 'atom', pred: 'covered', args: [vr('A', 'Cover'), vr('s', 'Real')] }], conclusion: undefined });
    expect(cov.kind === 'refuse' && cov.reason).toContain('族并');
  });
  it('in(Real 项, ℕ) → refuse；in(·, ℝ) → true；Int 项 ∈ ℕ → true', () => {
    const nat = translateAudit({ ...base, context: [], premises: [inA(vr('s', 'Real'), vr('ℕ', 'RSet'))], conclusion: undefined });
    expect(nat.kind).toBe('refuse');
    const real = translateAudit({ ...base, context: [], premises: [inA(vr('s', 'Real'), vr('ℝ', 'RSet'))], conclusion: undefined });
    expect(real.kind === 'ok' && real.assertions.join('\n')).toContain('(assert true)');
    const intNat = translateAudit({ ...base, context: [], premises: [inA(vr('m', 'Nat'), vr('ℕ', 'RSet'))], conclusion: undefined });
    expect(intNat.kind).toBe('ok');
  });
  it('域断言：RealPos/RatPos 加 (> v 0)，Nat/Int/NatPos 统一 (>= v 1)', () => {
    const r = translateAudit({ sortEnv: { p: 'RealPos', q: 'RatPos', m: 'NatPos' } as Record<string, Sort>, defs: [], context: [], premises: [], conclusion: undefined });
    expect(r.kind).toBe('ok');
    if (r.kind !== 'ok') return;
    const d = r.declarations.join('\n');
    expect(d).toContain('(assert (> p 0))');
    expect(d).toContain('(assert (> q 0))');
    expect(d).toContain('(assert (>= m 1))');
    expect(d).not.toContain('(>= p 1)');
  });
  it('量词存在形：canon 的 and 守卫识别后翻 body（∃v∈ℕ 形）', () => {
    const body = { kind: 'and' as const, parts: [inA(vr('k', 'Real'), vr('ℕ', 'RSet')), gt(vr('k', 'Real'), num('5'))] };
    const r = translateAudit({ ...base, context: [], premises: [ex('k', 'Real', body)], conclusion: undefined });
    expect(r.kind).toBe('ok');
    if (r.kind !== 'ok') return;
    const a = r.assertions.join('\n');
    expect(a).toContain('(exists ((k Int))');
    expect(a).toContain('(and (>= k 1) (> k 5))');
    expect(a).not.toContain('ℕ');
  });
  it('裁决 #20：带界 ∃ 的合取形直译为 (exists ((ε Real)) (and (> ε 0) …))——修复前前件形 (=> (> ε 0) …) 在 SMT 里恒真（ε=0）；对照 ∀ 带界仍 (=> …)', () => {
    const e = parseFormula('∃ℝ ε>0, ε<1', {});
    const f = parseFormula('∀ℝ b>0, b>1', {});
    expect(e.ok && f.ok).toBe(true);
    if (!e.ok || !f.ok) return;
    const r = translateAudit({ ...base, context: [], premises: [e.value.formula], conclusion: undefined });
    expect(r.kind).toBe('ok');
    if (r.kind !== 'ok') return;
    const a = r.assertions.join('\n');
    // ε 非 [A-Za-z0-9_] → SMT quoted symbol |ε|（终审 C1 转义；简报期望串写的是裸 ε，此处按实际产物断言）
    expect(a).toContain('(assert (exists ((|ε| Real)) (and (> |ε| 0) (< |ε| 1))))');
    expect(a).not.toContain('=>');   // 不再是 (=> (> |ε| 0) (< |ε| 1))
    const r2 = translateAudit({ ...base, context: [], premises: [f.value.formula], conclusion: undefined });
    expect(r2.kind === 'ok' && r2.assertions.join('\n')).toContain('(assert (forall ((b Real)) (=> (> b 0) (> b 1))))');
  });
  it('裁决 #20：Nat 带界 ∃——typed 形与 canonQuant 归一形（守卫嵌在内层 and 里）同译为 (and (>= n 1) (and (> n 5) …))，不因形状变化 refuse', () => {
    // typed：exists n:Nat, and[gt(n,5), lt(n,10)]——无内建数集守卫，按 sort 取 Int 域，体整体直译
    const typed = parseFormula('∃ℕ n>5, n<10', {});
    expect(typed.ok).toBe(true);
    if (!typed.ok) return;
    const r1 = translateAudit({ ...base, context: [], premises: [typed.value.formula], conclusion: undefined });
    // canon：exists n:Real, and[in(n,ℕ), and[gt(n,5), lt(n,10)]]——builtinGuardOf 经 conjuncts 展平嵌套 and 找到守卫
    const r2 = translateAudit({ ...base, context: [], premises: [canonQuant(typed.value.formula)], conclusion: undefined });
    expect(r1.kind).toBe('ok');
    expect(r2.kind).toBe('ok');
    if (r1.kind !== 'ok' || r2.kind !== 'ok') return;
    const expected = '(assert (exists ((n Int)) (and (>= n 1) (and (> n 5) (< n 10)))))';
    expect(r1.assertions.join('\n')).toContain(expected);
    expect(r2.assertions.join('\n')).toContain(expected);
    expect(r2.assertions.join('\n')).not.toContain('ℕ');
  });
  it('setComp/rangeOf 项 → refuse', () => {
    const sc = translateAudit({ ...base, context: [], premises: [gt({ kind: 'setComp', v: { name: 'x', sort: 'Real' }, body: gt(vr('x', 'Real'), num('0')) } as unknown as Term, num('0'))], conclusion: undefined });
    expect(sc.kind).toBe('refuse');
  });
  it('Unicode 下标变量名经 |…| quoted symbol 转义（终审 C1：spec §10 走查记法进 SMT 脚本）', () => {
    // v2 变量名含下标 Unicode（x₀/aₙ/Iₙ₊₁）直译进脚本后 z3 逐行报 unexpected character
    // 并丢弃断言——CAD 通道对 spec 自己的记法静默失效。转义后声明与引用一致走 |x₀|。
    const env = { 'x₀': 'Real', aₙ: 'Seq' } as Record<string, Sort>;
    const r = translateAudit({
      sortEnv: env,
      defs: [],
      context: [],
      premises: [gt(vr('x₀', 'Real'), num('2'))],
      conclusion: gt(vr('x₀', 'Real'), num('1')),
    });
    expect(r.kind).toBe('ok');
    if (r.kind !== 'ok') return;
    const d = r.declarations.join('\n');
    const a = r.assertions.join('\n');
    expect(d).toContain('(declare-const |x₀| Real)');
    expect(a).toContain('(> |x₀| 2)');
    expect(a).toContain('(not (> |x₀| 1))');
    // 脚本内不得再出现裸的下标名（会逐行被 z3 丢弃）
    expect(d).not.toContain(' x₀ ');
    expect(a).not.toMatch(/[^|]x₀/);
  });
});
