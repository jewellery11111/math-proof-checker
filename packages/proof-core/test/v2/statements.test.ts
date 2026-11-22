import { describe, it, expect } from 'vitest';
import {
  parseDeclStep, parseConstructStep, parseJudgeStep, parseTranslateStep,
  parseRefuteStep, parseContradictionStep, parseNoticeStep, parseTheoremFnStep,
} from '../../src/v2/statements';

describe('语句解析', () => {
  it('decl：lem 名 + 声明组 + 公式', () => {
    const r = parseDeclStep('lem T = (ℝ x) ∃ℕ n, x<n');
    expect(r.ok && r.value.name === 'T' && r.value.params.length === 1).toBe(true);
  });
  it('construct：初始化 / 条件 / 裸声明', () => {
    expect(parseConstructStep('ints I_n=[0,1/n]').ok).toBe(true);
    const c = parseConstructStep('ℝ+ a∈(0,1)');
    expect(c.ok && c.value.cond !== undefined && c.value.init === undefined).toBe(true);
    expect(parseConstructStep('set A').ok).toBe(true);
  });
  it('judge：∩ 前提拆分', () => {
    const r = parseJudgeStep('(M1)∩(N)⟹(Q)');
    expect(r.ok && r.value.premises).toEqual(['M1', 'N']);
    expect(r.ok && r.value.conclusion).toBe('Q');
  });
  it('refute：内联声明捕获原文', () => {
    const r = parseRefuteStep('反证：假设(T)不成立，即 lem S = (ℝ *x0) ∀ℕ n, x0≥n');
    expect(r.ok && r.value.target === 'T' && r.value.negate === 'S').toBe(true);
    expect(r.ok && r.value.inlineDecl).toContain('∀ℕ n');
  });
  it('contradiction / notice / translate', () => {
    expect(parseContradictionStep('(J3)与(J4)矛盾，故(T)').ok).toBe(true);
    expect(parseNoticeStep('注意到(N1)').ok && parseNoticeStep('注意到(N1)').value.prop === 'N1').toBe(true);
    expect(parseTranslateStep('依题意：(T)').ok).toBe(true);
  });
  it('theoremFn：函数型与判定型', () => {
    const f = parseTheoremFnStep('ℝ s=sup(set ℕ→U)');
    expect(f.ok && f.value.fnZh === 'sup' && f.value.outVar === 's' && f.value.args).toEqual(['set ℕ']);
    const j = parseTheoremFnStep('收敛数列有界：(P)⟸(Q)');
    expect(j.ok && j.value.fnZh === '收敛数列有界' && j.value.conclusion === 'P' && j.value.premises).toEqual(['Q']);
  });
});
