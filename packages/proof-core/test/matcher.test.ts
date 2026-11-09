import { describe, it, expect } from 'vitest';
import { alphaEqual, alphaEqualSym, substStmt, conjuncts, negationOf, instantiateForall, instancePremisesConclusion, freeStmtVars } from '../src/matcher';
import type { TheoremLike } from '../src/matcher';
import { fa, gt, le, ge, vr, num, atom, andS, ap, notS, eqS } from '../src/statement';

describe('alphaEqual', () => {
  it('绑定变量重命名等价（aₙ 对 aₘ）', () => {
    const a = fa('n', 'Nat', le(ap(vr('a', 'Seq'), vr('n', 'Nat')), vr('s', 'Real')));
    const b = fa('m', 'Nat', le(ap(vr('a', 'Seq'), vr('m', 'Nat')), vr('s', 'Real')));
    expect(alphaEqual(a, b)).toBe(true);
  });
  it('体不同则不等价', () => {
    const a = fa('n', 'Nat', le(ap(vr('a', 'Seq'), vr('n', 'Nat')), vr('s', 'Real')));
    const b = fa('m', 'Nat', le(vr('x', 'Real'), vr('s', 'Real')));
    expect(alphaEqual(a, b)).toBe(false);
  });
  it('交换律不视为等价', () => {
    expect(alphaEqual(gt(num('1'), num('2')), gt(num('2'), num('1')))).toBe(false);
  });
  it('双重否定等价 ¬¬x ≡ x', () => {
    const x = atom('属于', vr('x', 'Real'), vr('A', 'RSet'));
    expect(alphaEqual(notS(notS(x)), x)).toBe(true);
  });
});

describe('substStmt', () => {
  it('量词遮蔽外层替换', () => {
    const s = fa('n', 'Nat', le(ap(vr('a', 'Seq'), vr('n', 'Nat')), vr('L', 'Real')));
    const out = substStmt(s, { L: vr('s', 'Real') });
    expect(JSON.stringify(out)).toContain('"s"');
  });
  it('choose 代入：∃L→体中 L 换为 s', () => {
    const body = le(vr('x', 'Real'), vr('L', 'Real'));
    expect(substStmt(body, { L: vr('s', 'Real') })).toEqual(le(vr('x', 'Real'), vr('s', 'Real')));
  });
});

describe('conjuncts', () => {
  it('展平 and', () => {
    expect(conjuncts(andS(atom('p'), atom('q'))).length).toBe(2);
    expect(conjuncts(atom('p')).length).toBe(1);
  });
});

describe('negationOf', () => {
  it('le ↔ gt', () => {
    expect(negationOf(le(vr('x', 'Real'), vr('y', 'Real')))).toEqual(gt(vr('x', 'Real'), vr('y', 'Real')));
    expect(negationOf(gt(vr('x', 'Real'), vr('y', 'Real')))).toEqual(le(vr('x', 'Real'), vr('y', 'Real')));
  });
  it('not(x) → x；非内建谓词返回 null', () => {
    const x = atom('属于', vr('x', 'Real'), vr('A', 'RSet'));
    expect(negationOf(notS(x))).toEqual(x);
    expect(negationOf(x)).toBeNull();
  });
});

describe('instantiateForall / instancePremisesConclusion', () => {
  const th: TheoremLike = {
    zhName: '上确界不超过任何上界',
    id: 'sup_least', argVars: [
      { name: 's', sort: 'Real' }, { name: 'A', sort: 'RSet' }, { name: 'M', sort: 'Real' },
    ],
    premises: [atom('为上确界', vr('s', 'Real'), vr('A', 'RSet')), atom('是上界', vr('M', 'Real'), vr('A', 'RSet'))],
    conclusion: le(vr('s', 'Real'), vr('M', 'Real')),
  };
  it('定理实例化', () => {
    const args = [vr('s₀', 'Real'), vr('ℕ', 'RSet'), vr('x', 'Real')];
    const inst = instancePremisesConclusion(th, args);
    expect(inst.conclusion).toEqual(le(vr('s₀', 'Real'), vr('x', 'Real')));
    expect(inst.premises[0]).toEqual(atom('为上确界', vr('s₀', 'Real'), vr('ℕ', 'RSet')));
  });
  it('∀ 结论取实例', () => {
    const st = fa('n', 'Nat', le(ap(vr('a', 'Seq'), vr('n', 'Nat')), vr('M', 'Real')));
    expect(instantiateForall(st, [num('3')])).toEqual(le(ap(vr('a', 'Seq'), num('3')), vr('M', 'Real')));
  });
});

describe('freeStmtVars', () => {
  it('自由变量收集（量词绑定不进）', () => {
    const s = fa('n', 'Nat', le(ap(vr('a', 'Seq'), vr('n', 'Nat')), vr('M', 'Real')));
    expect(freeStmtVars(s).sort()).toEqual(['M', 'a']);
  });
});

describe('alphaEqualSym 同谓词换序', () => {
  it('eq(s₂,s₁) ≡ eq(s₁,s₂)（仅对称模式）', () => {
    expect(alphaEqualSym(eqS(vr('s₂','Real'), vr('s₁','Real')), eqS(vr('s₁','Real'), vr('s₂','Real')))).toBe(true);
    expect(alphaEqual(eqS(vr('s₂','Real'), vr('s₁','Real')), eqS(vr('s₁','Real'), vr('s₂','Real')))).toBe(false);
  });
  it('非对称关系同谓词换序不成立：gt(x,y) ≢ gt(y,x)', () => {
    expect(alphaEqualSym(gt(vr('x','Real'), vr('y','Real')), gt(vr('y','Real'), vr('x','Real')))).toBe(false);
    expect(alphaEqualSym(le(vr('x','Real'), vr('y','Real')), le(vr('y','Real'), vr('x','Real')))).toBe(false);
  });
});
