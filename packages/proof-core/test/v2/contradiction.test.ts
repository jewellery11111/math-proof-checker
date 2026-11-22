import { describe, it, expect } from 'vitest';
import { gt, le, ge, lt, vr, num, fa, ex } from '../../src/statement';
import { mkLedger, noAuditor } from './helpers';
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
});
