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
    expect(stubAuditor.implies({}, [], [], gt(num('1'), num('0'))).verdict).toBe('unknown');
    expect(stubAuditor.satisfiable({}, [gt(num('1'), num('0'))])).toBe('unknown');
  });
  it('tableAuditor 命中与未命中', () => {
    const au = tableAuditor(
      { '⟹ K': 'holds' },
      { 'U': 'unsat' },
    );
    // 直接用键协议测试：任意键（v2 协议下实际键含 ctx 段）不在此表 → unknown
    expect(au.implies({}, [], [], gt(num('9'), num('0'))).verdict).toBe('unknown'); // 键不匹配
  });
});

describe('stmtKey 对称排序修复（终审 M2）', () => {
  it('eq/ne 两侧同键；in/subset/lt 两侧异键', () => {
    const inA = (a: string, b: string) => ({ kind: 'atom' as const, pred: 'in', args: [vr(a, 'Real'), vr(b, 'RSet')] });
    expect(stmtKey(inA('x', 'I'))).not.toBe(stmtKey(inA('I', 'x')));   // in 非对称
    expect(stmtKey({ kind: 'atom', pred: 'eq', args: [vr('x', 'Real'), num('1')] }))
      .toBe(stmtKey({ kind: 'atom', pred: 'eq', args: [num('1'), vr('x', 'Real')] })); // eq 对称
  });
});

describe('契约 v2：context/sortEnv 进键', () => {
  it('同前提不同 context → tableAuditor 异键不串答', () => {
    const c1 = { kind: 'atom' as const, pred: 'gt', args: [vr('x', 'Real'), num('5')] };
    const c2 = { kind: 'atom' as const, pred: 'gt', args: [vr('x', 'Real'), num('2')] };
    const p = { kind: 'atom' as const, pred: 'gt', args: [vr('x', 'Real'), num('3')] };
    const au = tableAuditor(
      { [`${stmtKey(c1)} ‖ ${stmtKey(p)} ⟹ ${stmtKey(c2)}`]: 'holds' },
      {},
    );
    expect(au.implies({}, [c1], [p], c2).verdict).toBe('holds');
    expect(au.implies({}, [c2], [p], c2).verdict).toBe('unknown');   // ctx 段不同 → 不串
  });
  it('satisfiable 键只含调用方传入的 ps 序列（judge 已把上下文拼进 ps）；sortEnv 不进键', () => {
    const a = { kind: 'atom' as const, pred: 'lt', args: [vr('x', 'Real'), num('1')] };
    const b = { kind: 'atom' as const, pred: 'gt', args: [vr('x', 'Real'), num('5')] };
    const au = tableAuditor({}, { [`${stmtKey(a)} ∩ ${stmtKey(b)}`]: 'unsat' });
    expect(au.satisfiable({}, [a, b])).toBe('unsat');
    expect(au.satisfiable({ x: 'Real' }, [a, b])).toBe('unsat');   // sortEnv 不进键
    expect(au.satisfiable({}, [a])).toBe('unknown');               // 序列不同 → 不命中
  });
});
