import { describe, it, expect } from 'vitest';
import type { Sort } from '../../src/types';
import { parseTerm, parseFormula } from '../../src/v2/parse';
import { ex, fa, imp, andS, inA, vr, num, gt } from '../../src/v2/builders';
import { abs, bin, lt, le, ge, eqS, neS } from '../../src/statement';
import { alphaEqualSym } from '../../src/matcher';
import { canonQuant } from '../../src/v2/audit';

// 控制器裁决 Q3：env 增加 n:'Nat'（简报测试文本逐字保留，'2**(-n)+1'、'[0,1/n]' 需要它）
const env: Record<string, Sort> = { s: 'Real', x0: 'Real', m: 'Nat', n: 'Nat', A: 'RSet', aₙ: 'Seq' };

describe('parseTerm', () => {
  it('算式、幂、abs、区间', () => {
    expect(parseTerm('2**(-n)+1', env)).toMatchObject({ ok: true });
    expect(parseTerm('abs(s-1)', env)).toMatchObject({ ok: true });
    const itv = parseTerm('[0,1/n]', env);
    expect(itv.ok && itv.value.kind === 'interval' && itv.value.clo === 'closed').toBe(true);
    const half = parseTerm('(a,b]', { a: 'Real', b: 'Real' });
    expect(half.ok && half.value.kind === 'interval' && half.value.clo === 'leftOpen').toBe(true);
  });
  it('未知变量报错（Review Focus #2 的项级部分）', () => {
    const r = parseTerm('x+1', env);
    expect(r.ok).toBe(false);
    expect(r.ok === false && r.reason).toContain('未知变量');
  });
});

describe('parseFormula', () => {
  it('量词条件编码为 imp：∀ℝ b>0, ∃ℕ t, t>s-1', () => {
    const r = parseFormula('∀ℝ b>0, ∃ℕ t, t>s-1', env);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.formula.kind).toBe('forall');
    if (r.value.formula.kind !== 'forall') return;
    expect(r.value.formula.body.kind).toBe('implies');   // b>0 作为前件
    expect(r.value.params).toEqual([]);                  // 量词变量不是 ParamDecl
  });
  it('declGroup：* 新变量 / * 绑定 / 形参', () => {
    // 控制器裁决 Q2：env 实参改用不含 x0/m 的干净 env——简报原样传模块 env 会让 *x0 成 'ref'
    // （spec §3.2：* + 已有变量＝引用现有）、ℕ m 触发形参重名报错（与简报测试四同一规则）。
    const r = parseFormula('(ℝ *x0, ℕ m, ℝ *M=x0) x0≥m ∧ ∀ℕ n, M+n>M', { A: 'RSet' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.params.map((p) => [p.name, p.kind])).toEqual([['x0', 'new'], ['m', 'formal'], ['M', 'bound']]);
    expect(r.value.formula.kind).toBe('and');
  });
  it('∈ 绑定与逻辑且内嵌量词：∀t∈ℕ 与 (∀x∈A 形式)', () => {
    const r = parseFormula('(ℕ *a) a∈A ∧ ∀t∈A, a≤t', { A: 'RSet' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.formula.kind).toBe('and');
    if (r.value.formula.kind !== 'and') return;
    expect(r.value.formula.parts[1]!.kind).toBe('forall');
  });
  it('形参捕获：局部名与 env 重名报错', () => {
    const r = parseFormula('(ℝ s) s>0', env);   // s 已在 env
    expect(r.ok).toBe(false);
  });
  it('*ref 带 =init 恒为 bound 并当场代入（控制器裁决：spec 2.2 注2）', () => {
    const r = parseFormula('(ℝ *s=0) s>0', { s: 'Real' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.params[0]!.kind).toBe('bound');
    // s 已代入为 0：公式为 0>0，不再含自由 s
    expect(JSON.stringify(r.value.formula)).not.toContain('"name":"s"');
    expect(r.value.formula.kind).toBe('atom');
    const args = (r.value.formula as { args: { kind: string; value?: string }[] }).args;
    expect(args[0]!.kind).toBe('num');
    expect(args[1]!.value).toBe('0');
  });
});

describe('终审修复波：⟶ 优先级与 *引用排序关', () => {
  it('I5：⟶ 优先级低于 ∩/∪——x∈A ∩ y∈B ⟶ x≤y 为 imp(and(in,in), le)，而非 and(in, imp)', () => {
    const r = parseFormula('x∈A ∩ y∈B ⟶ x≤y', { A: 'RSet', B: 'RSet', x: 'Real', y: 'Real' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const f = r.value.formula;
    expect(f.kind).toBe('implies');
    if (f.kind !== 'implies') return;
    expect(f.antecedent.kind).toBe('and');
    if (f.antecedent.kind !== 'and') return;
    expect(f.antecedent.parts.map((p) => (p.kind === 'atom' ? p.pred : `?${p.kind}`))).toEqual(['in', 'in']);
    expect(f.consequent).toMatchObject({ kind: 'atom', pred: 'le', args: [{ name: 'x' }, { name: 'y' }] });
  });
  it('I6：*引用已有变量且排序不符 → 报错含「排序不符」（不再静默变 new 遮蔽旧变量）', () => {
    const r = parseFormula('(ℝ *m) m>0', { m: 'Nat' });
    expect(r.ok).toBe(false);
    expect(r.ok === false && r.reason).toContain('排序不符');
  });
});

describe('B4 ∃∈ binder 合取化（裁决 #12）', () => {
  // ∃ 绝不能前件化：「∃t, t∈A ⟹ P」对 t∉A 空洞恒真。此前 ∀/∃ 一律产 implies，
  // 且与 canonQuant 对 typed `∃ℕ n` 的合取形不可比。
  it('∃t∈A, t>0（A:RSet）解析为 exists t:Real, and[in(t,A), gt(t,0)]', () => {
    const r = parseFormula('∃t∈A, t>0', env);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.formula).toEqual(ex('t', 'Real', andS(inA(vr('t', 'Real'), vr('A', 'RSet')), gt(vr('t', 'Real'), num('0')))));
    expect(r.value.params).toEqual([]);
  });
  it('∀t∈A, t>0 仍解析为 forall t:Real, implies[in(t,A), gt(t,0)]（全称前件化不变）', () => {
    const r = parseFormula('∀t∈A, t>0', env);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.formula).toEqual(fa('t', 'Real', imp(inA(vr('t', 'Real'), vr('A', 'RSet')), gt(vr('t', 'Real'), num('0')))));
  });
  it('∃n∈ℕ, aₙ>s-1 解析为 exists n:Real, and[in(n,ℕ), …]，与 typed ∃ℕ n 形 canon 后完全同形且 α-equal', () => {
    // Ruling P1：ℕ 是内建数集常量、不在 env → elemSort 兜底 Real（SET_ELEM_SORT 对 ℕ/RSet/Seq 同样映射 Real），
    // canonQuant(Nat) 把 typed 形合取化为同一形状
    const env2: Record<string, Sort> = { s: 'Real', aₙ: 'Seq' };
    const member = parseFormula('∃n∈ℕ, aₙ>s-1', env2);
    const typed = parseFormula('∃ℕ n, aₙ>s-1', env2);
    expect(member.ok).toBe(true);
    expect(typed.ok).toBe(true);
    if (!member.ok || !typed.ok) return;
    expect(member.value.formula).toEqual(ex('n', 'Real', andS(
      inA(vr('n', 'Real'), vr('ℕ', 'RSet')),
      gt(vr('aₙ', 'Seq'), { kind: 'binop', op: 'minus', left: vr('s', 'Real'), right: num('1') }),
    )));
    expect(canonQuant(member.value.formula)).toEqual(canonQuant(typed.value.formula));
    expect(alphaEqualSym(canonQuant(member.value.formula), canonQuant(typed.value.formula))).toBe(true);
  });
  it('∃n∈ℕ, n>0（体引用绑定变量）：binder 形与 typed 形 canon 后 α-equal', () => {
    const member = parseFormula('∃n∈ℕ, n>0', { A: 'RSet' });
    const typed = parseFormula('∃ℕ n, n>0', { A: 'RSet' });
    expect(member.ok && typed.ok).toBe(true);
    if (!member.ok || !typed.ok) return;
    // 体为合取形而非蕴含形（防空洞真）
    expect(member.value.formula.kind === 'exists' && member.value.formula.body.kind).toBe('and');
    expect(alphaEqualSym(canonQuant(member.value.formula), canonQuant(typed.value.formula))).toBe(true);
  });
});

describe('带界量词 ∃ 合取化（裁决 #20，#12 的同款——入口是 sortWord+name+cond）', () => {
  // 动因：带界量词分支对 ∀/∃ 一律产 implies，`∃ℝ ε>0, X` 读作「∃ε, ε>0 ⟹ X」——对 ℝ 是恒真式
  //（取 ε=0 前件假）：结构层与任何真 ∃ 事实不可比，CAD 层 (exists ((ε Real)) (=> (> ε 0) X)) 同样恒真。
  // ∃ 绝不能前件化：界条件作合取（存在强化）；∀ 形保持前件（全称弱化，健全，不变）。
  const parsed = (text: string, e: Record<string, Sort> = env) => {
    const r = parseFormula(text, e);
    expect(r.ok, `${text}: ${r.ok ? '' : r.reason}`).toBe(true);
    return r.ok ? r.value.formula : ex('⊥', 'Real', gt(num('1'), num('0')));
  };
  // 量词变量名 n：模块 env 含 n:'Nat'（parseTerm 用例需要），以 n 作绑定变量的文本须用不含 n 的 env
  const env2: Record<string, Sort> = { s: 'Real', aₙ: 'Seq' };
  it('∃ℝ ε>0, abs(aₙ-aₘ)<ε → exists ε:Real, and[gt(ε,0), lt(abs(aₙ-aₘ), ε)]（修复前 implies）', () => {
    expect(parsed('∃ℝ ε>0, abs(aₙ-aₘ)<ε')).toEqual(ex('ε', 'Real', andS(
      gt(vr('ε', 'Real'), num('0')),
      lt(abs(bin('minus', vr('aₙ', 'Seq'), vr('aₘ', 'Seq'))), vr('ε', 'Real')),
    )));
  });
  it('对照：∀ℝ b>0, ∃ℕ n, aₙ>s-b 仍为 forall b:Real, implies[gt(b,0), …]（全称前件化不变）', () => {
    expect(parsed('∀ℝ b>0, ∃ℕ n, aₙ>s-b', env2)).toEqual(fa('b', 'Real', imp(
      gt(vr('b', 'Real'), num('0')),
      ex('n', 'Nat', gt(vr('aₙ', 'Seq'), bin('minus', vr('s', 'Real'), vr('b', 'Real')))),
    )));
  });
  it('∃ℕ n>5, aₙ>0 → exists n:Nat, and[gt(n,5), gt(aₙ,0)]（Nat 排序带界同款）', () => {
    expect(parsed('∃ℕ n>5, aₙ>0', env2)).toEqual(ex('n', 'Nat', andS(
      gt(vr('n', 'Nat'), num('5')),
      gt(vr('aₙ', 'Seq'), num('0')),
    )));
  });
  it('六个关系符逐一：< / ≤ / > / ≥ / = / ≠ 的界条件一律作合取支', () => {
    const cases: [string, (a: ReturnType<typeof vr>, b: ReturnType<typeof num>) => ReturnType<typeof gt>][] = [
      ['<', lt], ['≤', le], ['>', gt], ['≥', ge], ['=', eqS], ['≠', neS],
    ];
    for (const [sym, rel] of cases) {
      expect(parsed(`∃ℝ ε${sym}1, aₙ>0`, env)).toEqual(ex('ε', 'Real', andS(
        rel(vr('ε', 'Real'), num('1')),
        gt(vr('aₙ', 'Seq'), num('0')),
      )));
    }
  });
  it('其它关系符各一条：∃ℝ ε≥0, X / ∃ℝ x<1, X', () => {
    expect(parsed('∃ℝ ε≥0, aₙ>ε')).toEqual(ex('ε', 'Real', andS(ge(vr('ε', 'Real'), num('0')), gt(vr('aₙ', 'Seq'), vr('ε', 'Real')))));
    expect(parsed('∃ℝ x<1, x>0')).toEqual(ex('x', 'Real', andS(lt(vr('x', 'Real'), num('1')), gt(vr('x', 'Real'), num('0')))));
  });
  it('canonQuant：Nat 带界形归一为 exists n:Real, and[in(n,ℕ), and[gt(n,5), X]]（界条件留在内层合取）；Real 带界形不归一', () => {
    const nat = canonQuant(parsed('∃ℕ n>5, aₙ>0', env2));
    expect(nat).toEqual(ex('n', 'Real', andS(
      inA(vr('n', 'Real'), vr('ℕ', 'RSet')),
      andS(gt(vr('n', 'Nat'), num('5')), gt(vr('aₙ', 'Seq'), num('0'))),
    )));
    expect(canonQuant(parsed('∃ℝ ε>0, aₙ>ε'))).toEqual(parsed('∃ℝ ε>0, aₙ>ε'));
  });
  it('与 ∈ binder 路径各自形状：`∃ℝ ε>0, X` 与 `∃ε∈ℝ, ε>0 ∩ X` 不同形（后者多一支恒真的 in(ε,ℝ)，canon 不剥）——只断言各自形状', () => {
    const body = lt(abs(bin('minus', vr('aₙ', 'Seq'), vr('aₘ', 'Seq'))), vr('ε', 'Real'));
    const bounded = parsed('∃ℝ ε>0, abs(aₙ-aₘ)<ε');
    const member = parsed('∃ε∈ℝ, ε>0 ∩ abs(aₙ-aₘ)<ε');
    expect(bounded).toEqual(ex('ε', 'Real', andS(gt(vr('ε', 'Real'), num('0')), body)));
    expect(member).toEqual(ex('ε', 'Real', andS(inA(vr('ε', 'Real'), vr('ℝ', 'RSet')), andS(gt(vr('ε', 'Real'), num('0')), body))));
    // 各自经 canonQuant 后保持各自形状（Real 排序不归一、in(ε,ℝ) 不剥）
    expect(canonQuant(bounded)).toEqual(bounded);
    expect(canonQuant(member)).toEqual(member);
  });
  it('下游实证：学生文本 `∃ℝ x>0, x**2=2` 与题库 √2 结论的合取形 AST（app-sqrt2 conclusionGroups）完全同形——证毕结论关可比', () => {
    // 修复前学生写法产 implies(x>0, x²=2)，与结论组成员 ex(x, and[gt, eq]) 在 alphaEqualSym 下不等（qed 不经结构规则）
    const conclusion = ex('x', 'Real', andS(
      gt(vr('x', 'Real'), num('0')),
      eqS({ kind: 'pow', base: vr('x', 'Real'), exp: num('2') }, num('2')),
    ));
    const student = parseFormula('∃ℝ x>0, x**2=2', {});
    expect(student.ok).toBe(true);
    if (!student.ok) return;
    expect(student.value.formula).toEqual(conclusion);
    expect(alphaEqualSym(student.value.formula, conclusion)).toBe(true);
  });
});

describe('B5 下标族放行（裁决 #13）', () => {
  // 同基名异指标：aₘ 与 aₙ 是同族通项、指标不同（theorems.ts tpl 的 SUB_TAIL 残留规则同款）
  it('aₘ 可解析（env 含 aₙ:Seq）：以 aₙ 的排序放行，名字保持原文', () => {
    expect(parseTerm('aₘ', env)).toEqual({ ok: true, value: { kind: 'var', name: 'aₘ', sort: 'Seq' } });
  });
  it('env 无 aₙ 时 aₘ 仍报未知变量', () => {
    const r = parseTerm('aₘ', { A: 'RSet' });
    expect(r.ok).toBe(false);
    expect(r.ok === false && r.reason).toContain('未知变量「aₘ」');
  });
  it('后继规则不受影响：aₙ₊₁ 仍按基名 aₙ 的排序放行', () => {
    expect(parseTerm('aₙ₊₁', env)).toEqual({ ok: true, value: { kind: 'var', name: 'aₙ₊₁', sort: 'Seq' } });
  });
  it('规则边界：尾字符非下标字母（aₘ₊₁）不触发异指标规则；基名异族（bₘ）不借用 aₙ 的排序', () => {
    expect(parseTerm('aₘ₊₁', env).ok).toBe(false);
    const r = parseTerm('bₘ', env);
    expect(r.ok).toBe(false);
    expect(r.ok === false && r.reason).toContain('未知变量「bₘ」');
  });
});
