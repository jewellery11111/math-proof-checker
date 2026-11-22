import { describe, it, expect } from 'vitest';
import { gt, le, vr, fa, num } from '../../src/statement';
import { stubAuditor, tableAuditor, stmtKey } from '../../src/v2/auditor';

describe('stmtKey α-稳定性', () => {
  it('量词改名不换键；∧ 子键排序', () => {
    const a = fa('n', 'Nat', gt(vr('n', 'Nat'), num('0')));
    const b = fa('k', 'Nat', gt(vr('k', 'Nat'), num('0')));
    expect(stmtKey(a)).toBe(stmtKey(b));
    const and1 = { kind: 'and' as const, parts: [gt(num('1'), num('0')), le(num('1'), num('2'))] };
    const and2 = { kind: 'and' as const, parts: [le(num('1'), num('2')), gt(num('1'), num('0'))] };
    expect(stmtKey(and1)).toBe(stmtKey(and2));
  });
});

describe('auditor 契约', () => {
  it('stub 永远 unknown（域外不炸）', () => {
    expect(stubAuditor.implies([], gt(num('1'), num('0'))).verdict).toBe('unknown');
    expect(stubAuditor.satisfiable([gt(num('1'), num('0'))])).toBe('unknown');
  });
  it('tableAuditor 命中与未命中', () => {
    const au = tableAuditor(
      { '⟹ K': 'holds' },
      { 'U': 'unsat' },
    );
    // 直接用键协议测试：任意前提键 '⟹ K'、前提键 'U'
    expect(au.implies([], gt(num('9'), num('0'))).verdict).toBe('unknown'); // 键不匹配
  });
});
