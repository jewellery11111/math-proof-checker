import { describe, it, expect } from 'vitest';
import { THEOREM_FNS, THEOREM_ZH, buildConditions, buildOutputs } from '../../src/v2/theorems';
import { ex, fa, le, inA, imp, vr } from '../../src/v2/builders';

describe('定理函数注册表（spec §3.6 笔误修正版）', () => {
  it('裁决 #15：conditions 为 Stmt[][]（外层 AND、内层 OR）——sup/inf 数列分支条件①双形，集合分支单变体', () => {
    const seqSubs = { A: { text: 'aₙ', sort: 'Seq' as const } };
    const supSeq = buildConditions(THEOREM_FNS['sup']!, seqSubs);
    expect(supSeq).toHaveLength(2);                       // 外层 AND：有上界 + 非空
    expect(supSeq[0]).toHaveLength(2);                    // 内层 OR：指标形 + 成员形（B3 双形）
    expect(supSeq[0]![0]).toEqual(ex('M', 'Real', fa('n', 'Nat', le(vr('aₙ', 'Seq'), vr('M', 'Real')))));
    expect(supSeq[0]![1]).toEqual(ex('M', 'Real', fa('t', 'Real', imp(inA(vr('t', 'Real'), vr('aₙ', 'Seq')), le(vr('t', 'Real'), vr('M', 'Real'))))));
    expect(supSeq[1]).toHaveLength(1);
    const infSeq = buildConditions(THEOREM_FNS['inf']!, seqSubs);
    expect(infSeq[0]).toHaveLength(2);                    // inf 对偶同为双形
    const setSubs = { A: { text: 'ℕ', sort: 'RSet' as const } };
    const supSet = buildConditions(THEOREM_FNS['sup']!, setSubs);
    expect(supSet[0]).toHaveLength(1);                    // 集合分支：成员形式单变体
    expect(supSet[1]).toHaveLength(1);
  });
  it('裁决 #15：全注册表每条条件至少一个写法（空内层数组会让该条件永不可承载）', () => {
    for (const def of Object.values(THEOREM_FNS)) {
      // 各 argSpec 用「名即标签、首个排序」代入（纯结构检查，不涉及排序关）
      const subs = Object.fromEntries(def.argSpecs.map((spec) => [spec.label, { text: spec.label, sort: spec.sorts[0]! }]));
      for (const group of buildConditions(def, subs)) expect(group.length).toBeGreaterThan(0);
    }
  });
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
