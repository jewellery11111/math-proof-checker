import { describe, it, expect } from 'vitest';
import { stmtPretty, termPretty } from '../../src/v2/pretty';
import { vr, num, gt, fa, ex, lt, imp, andS, atom } from '../../src/statement';
import type { Term, Stmt } from '../../src/types';

// 控制器裁决①：简报里的 inA 并非 statement.ts 既有助手，照 auditor.test.ts:33
// 先例在测试内定义局部原子构造器
const inA = (a: Term, b: Term): Stmt => atom('in', a, b);

describe('stmtPretty', () => {
  it('原子与量词', () => {
    expect(stmtPretty(fa('n', 'Nat', gt(vr('n', 'Nat'), num('0'))))).toBe('∀n∈ℕ,(n>0)');
    expect(stmtPretty(ex('x', 'Real', lt(vr('x', 'Real'), num('1'))))).toBe('∃x∈ℝ,(x<1)');
  });
  it('逻辑连接与守卫读法', () => {
    const s = imp(inA(vr('n', 'Real'), vr('ℕ', 'RSet')), gt(vr('n', 'Real'), num('0')));
    expect(stmtPretty(s)).toContain('∈ℕ');
    expect(stmtPretty(s)).toContain('⟶');
  });
});
describe('termPretty', () => {
  it('算式与 abs', () => {
    expect(termPretty({ kind: 'binop', op: 'plus', left: num('1'), right: num('2') })).toBe('(1+2)');
  });
});
