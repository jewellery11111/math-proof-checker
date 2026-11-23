import { describe, it, expect } from 'vitest';
import { vr, num, gt } from '../../src/statement';
import type { Stmt } from '../../src/types';
import { assertedForm, initLedger } from '../../src/v2/types';
import type { ParamDecl, PropEntry } from '../../src/v2/types';

const p = (params: ParamDecl[], formula: Stmt): PropEntry => ({
  id: 'P1', params, formula, color: 'gray', badge: null, source: 'declared',
});

describe('assertedForm 断言闭包（spec §3.2）', () => {
  it('形参折回 ∀、新变量折回 ∃、引用/绑定参数保持自由', () => {
    const entry = p(
      [
        { name: 'x0', sort: 'Real', kind: 'new' },
        { name: 'n', sort: 'Nat', kind: 'formal' },
        { name: 'A', sort: 'RSet', kind: 'ref' },
      ],
      gt(vr('x0', 'Real'), vr('n', 'Nat')),
    );
    const s = assertedForm(entry);
    expect(s.kind).toBe('forall');            // formal 在最外层（params 逆序折叠）
    if (s.kind !== 'forall') return;
    expect(s.body.kind).toBe('exists');       // new 在其内
    if (s.body.kind !== 'exists') return;
    expect(s.body.body).toEqual(gt(vr('x0', 'Real'), vr('n', 'Nat')));
  });
  it('无参数命题原样返回', () => {
    const s = assertedForm(p([], gt(num('1'), num('0'))));
    expect(s).toEqual(gt(num('1'), num('0')));
  });
});

describe('initLedger', () => {
  it('初始账本为空且带配置', () => {
    const st = initLedger({ conditionGroups: [], conclusionGroups: [[gt(num('1'), num('0'))]], allowedTheoremFns: ['sup'] });
    expect(st.order).toEqual([]);
    expect(st.edges).toEqual([]);
    expect(st.branch).toBeNull();
    expect(st.cfg.allowedTheoremFns).toEqual(['sup']);
  });
});
