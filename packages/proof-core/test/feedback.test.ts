import { describe, it, expect } from 'vitest';
import { mkMsg, fb } from '../src/feedback';
import { stmtToZh, termToLatex } from '../src/render';
import { fa, le, atom, ap, vr, num, abs, bin, andS } from '../src/statement';

describe('mkMsg', () => {
  it('填充变量', () => {
    const msg = mkMsg('E1_UNINTRODUCED_VAR', { name: 'ε' });
    expect(msg).toContain('ε');
    expect(msg).toContain('尚未引入');
  });
  it('缺键回退为错误码', () => {
    expect(mkMsg('E1_UNINTRODUCED_VAR', {})).toBe('E1_UNINTRODUCED_VAR');
  });
  it('无占位符模板直接返回', () => {
    expect(mkMsg('E3_ALREADY_COMPLETE', {})).toContain('没有待证目标');
  });
});

describe('fb 快捷构造', () => {
  it('severity 正确', () => {
    expect(fb.error('E2_THEOREM_NOT_ALLOWED', 'x').severity).toBe('error');
    expect(fb.warn('E4_UNVERIFIED_CONTENT', 'x').severity).toBe('warning');
    expect(fb.ok('OK_STEP', 'x').severity).toBe('success');
  });
});

describe('stmtToZh', () => {
  it('量词与内建关系', () => {
    const s = fa('n', 'Nat', le(ap(vr('a', 'Seq'), vr('n', 'Nat')), vr('M', 'Real')));
    expect(stmtToZh(s)).toBe('∀n:Nat, a(n) ≤ M');
  });
  it('中文谓词按惯用句式渲染', () => {
    expect(stmtToZh(atom('为上确界', vr('s', 'Real'), vr('A', 'RSet')))).toBe('s 为 A 的上确界');
    expect(stmtToZh(atom('是上界', vr('M', 'Real'), vr('A', 'RSet')))).toBe('M 是 A 的上界');
    expect(stmtToZh(atom('属于', vr('x', 'Real'), vr('A', 'RSet')))).toBe('x ∈ A');
  });
  it('联结与非', () => {
    const s = andS(atom('属于', vr('x', 'Real'), vr('A', 'RSet')), atom('p', vr('x', 'Real')));
    expect(stmtToZh(s)).toBe('x ∈ A 且 p(x)');
  });
  it('未知谓词回退为调用形式', () => {
    expect(stmtToZh(atom('自定义', vr('x', 'Real')))).toBe('自定义(x)');
  });
});

describe('termToLatex', () => {
  it('数字/变量/运算', () => {
    expect(termToLatex(num('0'))).toBe('0');
    expect(termToLatex(vr('ε', 'Real'))).toBe('\\epsilon ');
    expect(termToLatex(bin('plus', vr('a', 'Real'), vr('b', 'Real')))).toBe('\\left(a + b\\right)');
    expect(termToLatex(abs(vr('s', 'Real')))).toBe('\\left|s\\right|');
  });
});
