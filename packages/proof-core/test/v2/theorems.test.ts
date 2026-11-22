import { describe, it, expect } from 'vitest';
import { THEOREM_FNS, THEOREM_ZH, buildConditions, buildOutputs } from '../../src/v2/theorems';

describe('定理函数注册表（spec §3.6 笔误修正版）', () => {
  it('sup：条件=有上界+非空；输出 p/r 两条', () => {
    const def = THEOREM_FNS['sup']!;
    const subs = { A: { text: 'ℕ', sort: 'RSet' as const }, s: { text: 's', sort: 'Real' as const } };
    const conds = buildConditions(def, subs);
    expect(conds.length).toBe(2);
    const outs = buildOutputs(def, subs, 's');
    expect(outs.varSort).toBe('Real');
    expect(outs.props.map((p) => p.key)).toEqual(['p', 'r']);
  });
  it('fmin：A⊂ℕ + 非空；输出含 a∈A 与 ∀x∈A a≤x（裁决二.4 方向）', () => {
    const def = THEOREM_FNS['fmin']!;
    const subs = { A: { text: 'ℕ', sort: 'RSet' as const }, a: { text: 'a', sort: 'Nat' as const } };
    const outs = buildOutputs(def, subs, 'a');
    expect(outs.props.length).toBe(2);
  });
  it('conv_bounded 判定型：结论=有界，前提=收敛', () => {
    const def = THEOREM_FNS['conv_bounded']!;
    expect(def.judged).toBeDefined();
    expect(THEOREM_ZH['收敛数列有界']).toBe('conv_bounded');
  });
  it('arc：无独立条件命题（前提即参数类型），输出 a*n>M', () => {
    const def = THEOREM_FNS['arc']!;
    expect(buildConditions(def, { a: { text: '2', sort: 'Real' }, M: { text: 'M', sort: 'Real' } }).length).toBe(0);
    const outs = buildOutputs(def, { a: { text: '2', sort: 'Real' }, M: { text: 'M', sort: 'Real' }, n: { text: 'n', sort: 'Nat' } }, 'n');
    expect(outs.varSort).toBe('Nat');
  });
});
