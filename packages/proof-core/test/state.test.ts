import { describe, it, expect } from 'vitest';
import { initState, currentGoal, allFacts, pushGoal, popGoal } from '../src/state';
import { atom } from '../src/statement';

const cfg = {
  id: 'e0', title: '测试题', statement: atom('p'),
  whitelistTheoremIds: ['t1'], templateIds: ['take_any'],
};

describe('initState', () => {
  it('初始状态', () => {
    const s = initState(cfg);
    expect(s.goals).toHaveLength(1);
    expect(currentGoal(s)?.stmt).toEqual(atom('p'));
    expect(s.marks).toEqual([0]);
    expect(s.allowedTheoremIds).toEqual(['t1']);
    expect(s.allowedTemplateIds).toEqual(['take_any']);
    expect(allFacts(s)).toEqual([]);
  });
  it('pushGoal/popGoal 同步维护 marks', () => {
    let s = initState(cfg);
    s = { ...s, assertions: [{ stmt: atom('q'), from: 'x' }] };
    s = pushGoal(s, { stmt: atom('r') });
    expect(s.goals.map((g) => g.stmt)).toEqual([atom('p'), atom('r')]);
    expect(s.marks).toEqual([0, 1]);
    s = popGoal(s);
    expect(s.goals).toHaveLength(1);
    expect(s.marks).toEqual([0]);
  });
});
