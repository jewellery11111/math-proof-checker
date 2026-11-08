import { describe, it, expect } from 'vitest';
import { atom, andS, fa, vr, num, lt, ge, BUILTIN_PREDS } from '../src/statement';

describe('陈述构造器', () => {
  it('构造 ε>0', () => {
    expect(lt(num('0'), vr('ε', 'Real'))).toEqual({
      kind: 'atom', pred: 'lt',
      args: [{ kind: 'num', value: '0' }, { kind: 'var', name: 'ε', sort: 'Real' }],
    });
  });
  it('构造 ∀n:Nat 骨架', () => {
    const s = fa('n', 'Nat', ge(vr('n', 'Nat'), vr('N', 'Real')));
    expect(s.kind).toBe('forall');
    expect(s).toMatchObject({ var: 'n', sort: 'Nat' });
    expect(BUILTIN_PREDS.has('ge')).toBe(true);
  });
  it('andS 单参数退化', () => expect(andS(atom('p'))).toEqual({ kind: 'atom', pred: 'p', args: [] }));
});
