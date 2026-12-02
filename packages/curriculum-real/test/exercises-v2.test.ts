import { describe, it, expect } from 'vitest';
import { listV2Exercises, getV2Exercise, initV2Exercise } from '../src/exercises-v2';
import { alphaEqualSym, vr, fa, inA } from '@proof/core';

describe('占位题注册表', () => {
  it('三道题齐全且 id 唯一', () => {
    const ids = listV2Exercises().map((e) => e.id);
    expect(ids).toEqual(['arch-from-sup', 'app-sqrt2', 'app-nested-common']);
  });
  it('getV2Exercise 未知 id → undefined', () => {
    expect(getV2Exercise('nope')).toBeUndefined();
  });
});

describe('例 2 结论组与定理输出模板 α 一致（终审交接③）', () => {
  it('app-nested-common 结论组成员 = nested_limit 输出 a.r 的断言闭包', () => {
    const ex3 = getV2Exercise('app-nested-common')!;
    // 模拟定理产出：a.r 的公式即模板 `∀ℕ n, a∈Iₙ`（owner a，无 params）
    const aRForm = fa('n', 'Nat', inA(vr('a', 'Real'), vr('Iₙ', 'IntvSeq')));
    const member = ex3.cfg.conclusionGroups[0]![0]!;
    expect(alphaEqualSym(aRForm, member)).toBe(true);
  });
  it('initV2Exercise 返回空账本且带配置', () => {
    const st = initV2Exercise('app-nested-common');
    expect(st.cfg.allowedTheoremFns).toEqual(['nested_limit']);
    expect(st.order).toEqual([]);
  });
  it('arch-from-sup 白名单不含 arc（考点）', () => {
    const ex1 = getV2Exercise('arch-from-sup')!;
    expect(ex1.cfg.allowedTheoremFns).not.toContain('arc');
    expect(ex1.cfg.allowedTheoremFns).toContain('sup');
  });
});

describe('结论组 AST 可解析且形状正确', () => {
  it('app-sqrt2 结论 = ∃x>0 ∧ x²=2（pow AST）', () => {
    const ex2 = getV2Exercise('app-sqrt2')!;
    const m = ex2.cfg.conclusionGroups[0]![0]!;
    expect(m.kind).toBe('exists');
    if (m.kind !== 'exists') throw new Error('结论应为存在量词'); // 收窄 Stmt 联合后才能取 body
    expect(m.body.kind).toBe('and');
    const rhs = (m.body as { parts: { kind: string; args?: unknown[] }[] }).parts[1];
    expect(rhs!.kind).toBe('atom');
  });
  it('arch-from-sup 结论 = ∀x∃n(x<n)', () => {
    const m = getV2Exercise('arch-from-sup')!.cfg.conclusionGroups[0]![0]!;
    expect(m.kind).toBe('forall');
    if (m.kind !== 'forall') throw new Error('结论应为全称量词'); // 收窄 Stmt 联合后才能取 body
    expect(m.body.kind).toBe('exists');
  });
});
