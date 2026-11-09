import { describe, it, expect } from 'vitest';
import { parseStmt, parseTerm, ParseError } from '../src/expr';
import { freeStmtVars } from '../src/matcher';

const env: Record<string, import('../src/types').Sort> = {
  a: 'Seq', ε: 'Real', s: 'Real', A: 'RSet', n: 'Nat', x: 'Real',
};

describe('parseStmt', () => {
  it('关系式 ε>0', () => {
    expect(parseStmt('ε > 0', env)).toEqual({
      kind: 'atom', pred: 'gt',
      args: [{ kind: 'var', name: 'ε', sort: 'Real' }, { kind: 'num', value: '0' }],
    });
  });
  it('谓词调用 为上确界(s, A)', () => {
    expect(parseStmt('为上确界(s, A)', env)).toEqual({
      kind: 'atom', pred: '为上确界',
      args: [{ kind: 'var', name: 's', sort: 'Real' }, { kind: 'var', name: 'A', sort: 'RSet' }],
    });
  });
  it('中缀属于 x ∈ A 映射到中文谓词', () => {
    expect(parseStmt('x ∈ A', env)).toEqual({
      kind: 'atom', pred: '属于',
      args: [{ kind: 'var', name: 'x', sort: 'Real' }, { kind: 'var', name: 'A', sort: 'RSet' }],
    });
  });
  it('量词 ∀n:Nat, aₙ ≤ s（下标糖为 apply）', () => {
    const s = parseStmt('∀n:Nat, aₙ ≤ s', env);
    expect(s).toMatchObject({ kind: 'forall', var: 'n', sort: 'Nat' });
    if (s.kind !== 'forall') throw new Error('unreachable');
    expect(s.body).toMatchObject({ kind: 'atom', pred: 'le' });
    expect(s.body.kind === 'atom' && s.body.args[0]).toMatchObject({ kind: 'apply', f: { kind: 'var', name: 'a', sort: 'Seq' }, arg: { kind: 'var', name: 'n', sort: 'Nat' } });
  });
  it('联结词且/或/→/非', () => {
    expect(parseStmt('ε > 0 且 ε < 1', env).kind).toBe('and');
    expect(parseStmt('ε > 0 或 ε < 1', env).kind).toBe('or');
    expect(parseStmt('非(ε > 0)', env).kind).toBe('not');
    expect(parseStmt('ε > 0 → ε ≥ 0', env).kind).toBe('implies');
  });
  it('绝对值 |aₙ−s| < ε', () => {
    expect(parseStmt('|aₙ−s| < ε', env)).toMatchObject({ kind: 'atom', pred: 'lt' });
  });
  it('花括号下标 a_{n₀}', () => {
    const t = parseTerm('a_{n₀}', env);
    expect(t).toMatchObject({ kind: 'apply', f: { kind: 'var', name: 'a', sort: 'Seq' }, arg: { kind: 'var', name: 'n₀', sort: 'Nat' } });
  });
  it('上标平方 s²', () => {
    const t = parseTerm('s²', env);
    expect(t).toMatchObject({ kind: 'binop', op: 'times', left: { kind: 'var', name: 's', sort: 'Real' } });
  });
  it('ParseError 带位置', () => {
    expect(() => parseStmt('ε >', env)).toThrow(ParseError);
  });
});

describe('parseTerm', () => {
  it('分数 1/2', () => {
    expect(parseTerm('1/2', env)).toEqual({
      kind: 'binop', op: 'div',
      left: { kind: 'num', value: '1' }, right: { kind: 'num', value: '2' },
    });
  });
  it('下标递推 aₙ₊₁', () => {
    const t = parseTerm('aₙ₊₁', env);
    expect(t).toMatchObject({ kind: 'apply', arg: { kind: 'binop', op: 'plus' } });
  });
  it('ℕ 常量', () => {
    expect(parseTerm('ℕ', env)).toEqual({ kind: 'const', name: 'ℕ', sort: 'RSet' });
  });
  it('取值集合后缀', () => {
    expect(parseTerm('a 的取值集合', env)).toEqual({ kind: 'rangeOf', seq: { kind: 'var', name: 'a', sort: 'Seq' } });
  });
});

describe('区间与区间列项（Task 13 需要）', () => {
  it('区间项 [0, 1/n]', () => {
    const t = parseTerm('[0, 1/n]', env);
    expect(t).toMatchObject({ kind: 'interval', lo: { kind: 'num', value: '0' }, hi: { kind: 'binop', op: 'div' } });
  });
  it('后缀 I 的第 n 项', () => {
    const env2 = { ...env, I: 'IntSeq' as const };
    const t = parseTerm('I 的第 n 项', env2);
    expect(t).toEqual({ kind: 'apply', f: { kind: 'var', name: 'I', sort: 'IntSeq' }, arg: { kind: 'var', name: 'n', sort: 'Nat' } });
  });
});

describe('量词作用域（审查 Important #6）', () => {
  it('∀n:Nat, n≥0 且 n<5 → 量词体吃到底，两个合取支的 n 都被绑定', () => {
    const s = parseStmt('∀n:Nat, n≥0 且 n<5', {});
    expect(s.kind).toBe('forall');
    if (s.kind !== 'forall') throw new Error('unreachable');
    expect(s.body.kind).toBe('and');
    expect(freeStmtVars(s)).not.toContain('n');
  });
});
