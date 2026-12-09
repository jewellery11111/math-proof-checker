import { describe, it, expect } from 'vitest';
import { gt, le, ge, lt, vr, num, fa, ex, andS, orS } from '../../src/statement';
import type { Stmt } from '../../src/types';
import { mkLedger, noAuditor } from './helpers';
import { parseDeclStep } from '../../src/v2/statements';
import { applyDecl } from '../../src/v2/decl';
import { applyRefute } from '../../src/v2/refute';
import { applyContradiction, applyAbort } from '../../src/v2/contradiction';
import { setColor } from '../../src/v2/ledger';

function build() {
  let st = mkLedger({ conditionGroups: [], conclusionGroups: [], allowedTheoremFns: ['sup'] });
  // T = ∀x∃n(x<n)（目标，形参 x）；S = (ℝ *x0) ∀ℕ n, x0≥n（其经典否定）
  st = applyDecl(st, 'T', [], fa('x', 'Real', ex('n', 'Nat', lt(vr('x', 'Real'), vr('n', 'Nat'))))).state ?? st;
  st = applyDecl(st, 'S', [{ name: 'x0', sort: 'Real', kind: 'new' }], fa('n', 'Nat', ge(vr('x0', 'Real'), vr('n', 'Nat')))).state ?? st;
  return st;
}

function refuted() {
  const r = applyRefute(build(), noAuditor, 'T', 'S');
  if (!r.ok || r.state === null) throw new Error('反证应当通过');
  return r.state;
}

describe('矛盾语句四步链', () => {
  it('1. 全程：分枝内蓝事实 → 矛盾 → T 绿、分枝回滚（含反设 S 与见证变量）', () => {
    let st = refuted();
    st = applyDecl(st, 'J3', [], gt(vr('x0', 'Real'), vr('s', 'Real'))).state ?? st;
    st = applyDecl(st, 'J4', [], le(vr('x0', 'Real'), vr('s', 'Real'))).state ?? st;
    st = setColor(st, 'J3', 'blue');
    st = setColor(st, 'J4', 'blue');
    const r = applyContradiction(st, 'J3', 'J4', 'T');
    expect(r.ok).toBe(true);
    const out = r.state!;
    expect(out.props['T']!.color).toBe('green');
    expect(out.props['S']).toBeUndefined();
    expect(out.props['J3']).toBeUndefined();
    expect(out.vars['x0']).toBeUndefined();
    expect(out.branch).toBeNull();
    expect(out.refutationTarget).toBeNull();
  });
  it('2. 黄传播（裁决三.3）：矛盾对含黄侧 → lem a 黄 + 角标', () => {
    let st = refuted();
    st = applyDecl(st, 'J3', [], gt(vr('x0', 'Real'), vr('s', 'Real'))).state ?? st;
    st = applyDecl(st, 'J4', [], le(vr('x0', 'Real'), vr('s', 'Real'))).state ?? st;
    st = setColor(st, 'J3', 'yellow');
    st = setColor(st, 'J4', 'blue');
    const r = applyContradiction(st, 'J3', 'J4', 'T');
    expect(r.ok).toBe(true);
    expect(r.state!.props['T']!.color).toBe('yellow');
    expect(r.state!.props['T']!.badge).toBe('unverified-link');
  });
  it('3. 未用过反证 → E6_CONTRA_NOT_USED', () => {
    const r = applyContradiction(build(), 'S', 'T', 'T');
    expect(r.feedback[0]!.code).toBe('E6_CONTRA_NOT_USED');
  });
  it('4. qed 不是反证目标 → E6_CONTRA_TARGET_MISMATCH', () => {
    let st = refuted();
    st = applyDecl(st, 'T2', [], gt(vr('x0', 'Real'), num('0'))).state ?? st;
    st = applyDecl(st, 'J3', [], gt(vr('x0', 'Real'), vr('s', 'Real'))).state ?? st;
    st = applyDecl(st, 'J4', [], le(vr('x0', 'Real'), vr('s', 'Real'))).state ?? st;
    st = setColor(st, 'J3', 'blue');
    st = setColor(st, 'J4', 'blue');
    const r = applyContradiction(st, 'J3', 'J4', 'T2');
    expect(r.feedback[0]!.code).toBe('E6_CONTRA_TARGET_MISMATCH');
  });
  it('5. 一侧灰 → E6_CONTRA_GRAY', () => {
    let st = refuted();
    st = applyDecl(st, 'J3', [], gt(vr('x0', 'Real'), vr('s', 'Real'))).state ?? st;
    st = applyDecl(st, 'J4', [], le(vr('x0', 'Real'), vr('s', 'Real'))).state ?? st;
    st = setColor(st, 'J3', 'blue');
    const r = applyContradiction(st, 'J3', 'J4', 'T');
    expect(r.feedback[0]!.code).toBe('E6_CONTRA_GRAY');
  });
  it('6. 不互为否定 → E6_CONTRA_NOT_NEGATION', () => {
    let st = refuted();
    st = applyDecl(st, 'J3', [], gt(vr('x0', 'Real'), vr('s', 'Real'))).state ?? st;
    st = applyDecl(st, 'J4', [], gt(vr('x0', 'Real'), num('1'))).state ?? st;
    st = setColor(st, 'J3', 'blue');
    st = setColor(st, 'J4', 'blue');
    const r = applyContradiction(st, 'J3', 'J4', 'T');
    expect(r.feedback[0]!.code).toBe('E6_CONTRA_NOT_NEGATION');
  });
  it('7. 放弃反证：全部回滚、T 保持灰', () => {
    const r = applyAbort(refuted());
    expect(r.ok).toBe(true);
    const out = r.state!;
    expect(out.props['S']).toBeUndefined();
    expect(out.vars['x0']).toBeUndefined();
    expect(out.props['T']!.color).toBe('gray');
  });
  it('8. 无枝放弃 → E6_NO_BRANCH', () => {
    expect(applyAbort(build()).feedback[0]!.code).toBe('E6_NO_BRANCH');
  });
  it('9. 泄漏检查（Review Focus #3）：分枝关闭后 x0 已删除，引用被拒', () => {
    let st = refuted();
    st = applyDecl(st, 'J3', [], gt(vr('x0', 'Real'), vr('s', 'Real'))).state ?? st;
    st = applyDecl(st, 'J4', [], le(vr('x0', 'Real'), vr('s', 'Real'))).state ?? st;
    st = setColor(st, 'J3', 'blue');
    st = setColor(st, 'J4', 'blue');
    const out = applyContradiction(st, 'J3', 'J4', 'T').state!;
    const r = applyDecl(out, 'P', [{ name: 'x0', sort: 'Real', kind: 'ref' }], gt(vr('x0', 'Real'), num('0')));
    expect(r.ok).toBe(false);
    expect(r.feedback[0]!.code).toBe('E1_UNINTRODUCED_VAR');
  });
  it('10. 裁决 #19：矛盾对两侧 ∩/∪ 交换互认——J3 = x0>s ∩ s>0，J4 = s≤0 ∪ x0≤s（¬J3 的两支换序）→ 通过；对照：∪ 支改成 x0<s 仍 E6_CONTRA_NOT_NEGATION', () => {
    // negationPair 经 normalizeStmt：¬(x0>s ∩ s>0) = x0≤s ∪ s≤0；J4 把这两支换序——and/or 无序匹配后互认。
    // 修复前按位比对 → E6_CONTRA_NOT_NEGATION
    const buildPair = (second: Stmt) => {
      let st = refuted();
      st = applyDecl(st, 'J3', [], andS(gt(vr('x0', 'Real'), vr('s', 'Real')), gt(vr('s', 'Real'), num('0')))).state ?? st;
      st = applyDecl(st, 'J4', [], orS(le(vr('s', 'Real'), num('0')), second)).state ?? st;
      st = setColor(st, 'J3', 'blue');
      st = setColor(st, 'J4', 'blue');
      return st;
    };
    const ok = applyContradiction(buildPair(le(vr('x0', 'Real'), vr('s', 'Real'))), 'J3', 'J4', 'T');
    expect(ok.ok).toBe(true);
    expect(ok.state!.props['T']!.color).toBe('green');
    // 对照：无序匹配不放宽内容——x0<s 不是 ¬(x0>s)（那是 x0≤s）
    const bad = applyContradiction(buildPair(lt(vr('x0', 'Real'), vr('s', 'Real'))), 'J3', 'J4', 'T');
    expect(bad.ok).toBe(false);
    expect(bad.feedback[0]!.code).toBe('E6_CONTRA_NOT_NEGATION');
  });
  it('11. 裁决 #20：矛盾对含带界 ∃（学生文本）——C1 = ∃ℝ ε>0, ε<1 与 C2 = ∀ℝ ε, ε≤0 ∪ ε≥1 互否；对照：C2 换成 ∀ℝ ε, ε>0 ∩ ε≥1（旧前件形的否定）不互否', () => {
    // ¬(∃ε, ε>0 ∩ ε<1) = ∀ε, ε≤0 ∨ ε≥1。修复前 C1 解析为前件形恒真式，其否定是 ∀ε, ε>0 ∩ ε≥1，
    // 正确的矛盾对被 E6_CONTRA_NOT_NEGATION 拒掉。
    const declText = (st: ReturnType<typeof mkLedger>, name: string, text: string) => {
      const d = parseDeclStep(text, {});
      expect(d.ok, `${text}: ${d.ok ? '' : d.reason}`).toBe(true);
      if (!d.ok) return st;
      return setColor(applyDecl(st, name, d.value.params, d.value.formula).state ?? st, name, 'blue');
    };
    const buildPair = (second: string) => declText(declText(refuted(), 'C1', 'lem C1 = ∃ℝ ε>0, ε<1'), 'C2', second);
    const ok = applyContradiction(buildPair('lem C2 = ∀ℝ ε, ε≤0 ∪ ε≥1'), 'C1', 'C2', 'T');
    expect(ok.ok).toBe(true);
    expect(ok.state!.props['T']!.color).toBe('green');
    const bad = applyContradiction(buildPair('lem C2 = ∀ℝ ε, ε>0 ∩ ε≥1'), 'C1', 'C2', 'T');
    expect(bad.ok).toBe(false);
    expect(bad.feedback[0]!.code).toBe('E6_CONTRA_NOT_NEGATION');
  });
});
