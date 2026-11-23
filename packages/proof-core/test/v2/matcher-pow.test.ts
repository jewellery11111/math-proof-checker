// 终审 C1：v1 matcher 对新增 Term 变体（pow / interval clo）的处理——alpha / subst / 自由变量
import { describe, it, expect } from 'vitest';
import { vr, num, bin, atom, gt } from '../../src/statement';
import { alphaEqual, alphaTermEqual, substStmt, freeStmtVars } from '../../src/matcher';
import type { Stmt, Term } from '../../src/types';

const powT = (base: Term, exp: Term): Term => ({ kind: 'pow', base, exp });
const itvT = (lo: Term, hi: Term, clo?: 'open' | 'closed'): Term =>
  clo === undefined ? { kind: 'interval', lo, hi } : { kind: 'interval', lo, hi, clo };

describe('pow 项（终审 C1）', () => {
  it('① 含 pow 的两相同原子 alphaEqual=true', () => {
    const a = gt(powT(vr('x', 'Real'), num('2')), num('0'));
    const b = gt(powT(vr('x', 'Real'), num('2')), num('0'));
    expect(alphaEqual(a, b)).toBe(true);
    expect(alphaTermEqual(powT(vr('x', 'Real'), num('2')), powT(vr('x', 'Real'), num('2')))).toBe(true);
    expect(alphaTermEqual(powT(vr('x', 'Real'), num('2')), powT(vr('x', 'Real'), num('3')))).toBe(false);
    expect(alphaTermEqual(powT(vr('x', 'Real'), num('2')), powT(vr('y', 'Real'), num('2')))).toBe(false);
  });
  it('② substStmt 代入含 pow 公式产出完整 AST（无 undefined）', () => {
    const f: Stmt = gt(powT(vr('x', 'Real'), bin('plus', vr('n', 'Nat'), num('1'))), num('0'));
    const out = substStmt(f, { x: num('3'), n: num('2') });
    expect(JSON.stringify(out)).not.toContain('undefined');
    expect(out).toEqual(gt(powT(num('3'), bin('plus', num('2'), num('1'))), num('0')));
  });
  it('③ interval 端点闭性参与 alpha 等价：(0,1) ≠ [0,1]；subst 保留 clo；pow 自由变量可收集', () => {
    const open01 = itvT(num('0'), num('1'), 'open');
    const closed01 = itvT(num('0'), num('1'), 'closed');
    expect(alphaTermEqual(open01, closed01)).toBe(false);
    expect(alphaTermEqual(closed01, itvT(num('0'), num('1')))).toBe(true);   // clo 缺省按闭区间约定
    expect(alphaTermEqual(open01, itvT(num('0'), num('2'), 'open'))).toBe(false);
    const sub = substStmt(atom('in', vr('t', 'Real'), itvT(vr('a', 'Real'), num('1'), 'open')), { a: num('0') });
    expect(sub).toEqual(atom('in', vr('t', 'Real'), itvT(num('0'), num('1'), 'open')));
    expect(freeStmtVars(gt(powT(vr('x', 'Real'), vr('n', 'Nat')), num('0')))).toEqual(['x', 'n']);
  });
});
