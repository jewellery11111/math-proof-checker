import { describe, it, expect } from 'vitest';
import { vr, num, gt, ge, le, lt, inA, fa, ex, imp, andS, atom } from '../../src/v2/builders';
import type { Stmt } from '../../src/types';
import { matchEstablished, supLeastMatch, negationPair, establishedFacts, type EstablishedFact } from '../../src/v2/audit';
import { initLedger, assertedForm } from '../../src/v2/types';
import { declareProp, declareVar, setColor, activateVar } from '../../src/v2/ledger';
import { mkLedger } from './helpers';

const F = (propId: string, stmt: Stmt, owner?: string): EstablishedFact => ({ propId, owner, stmt });

describe('规则 6 全称消去', () => {
  it('∀t∈ℕ t≤x0 ⟹ x0≥m+1（对称 + 复合项实例）', () => {
    const U = fa('t', 'Nat', le(vr('t', 'Nat'), vr('x0', 'Real')));
    // 订正：简报原稿写 gt（x0>m+1），但其标题与 spec 走查 #11 均为 x₀≥m+1；
    // 由 ∀t t≤x0 只能得 x0≥m+1（规则 2 关系对称 le(m+1,x0)≡ge(x0,m+1)），gt 不成立。
    const target = ge(vr('x0', 'Real'), { kind: 'binop', op: 'plus', left: vr('m', 'Nat'), right: num('1') });
    const r = matchEstablished(target, [F('U', U)], initLedger({ conditionGroups: [], conclusionGroups: [], allowedTheoremFns: [] }));
    expect(r).not.toBeNull();
    expect(r!.propId).toBe('U');
    expect(r!.via).toContain('全称消去');
  });
});

describe('规则 7 存在引入 / 规则 8 存在消去', () => {
  it('非空：∃t,t∈ℕ 由事实 1∈ℕ 消解', () => {
    const target = ex('t', 'Nat', inA(vr('t', 'Nat'), vr('ℕ', 'RSet')));
    const facts = [F('N1', inA(num('1'), vr('ℕ', 'RSet')))];
    const r = matchEstablished(target, facts, initLedger({ conditionGroups: [], conclusionGroups: [], allowedTheoremFns: [] }));
    expect(r).not.toBeNull();
    expect(r!.via).toContain('存在引入');
  });
  it('见证绑定：M1 的 m 由 M1 激活 → (m+1>s) 可从 ∃m(m>s-1)… ', () => {
    // 构造：事实 ∃m∈ℕ m>s-1；账本里 m 由 M1 激活；target = m>s-1
    const body = gt(vr('m', 'Nat'), { kind: 'binop', op: 'minus', left: vr('s', 'Real'), right: num('1') });
    let st = mkLedger();
    st = declareVar(st, { name: 'm', sort: 'Nat', active: true, activatedBy: 'M1', props: [] });
    const facts = [F('M1', { kind: 'exists', var: 'm', sort: 'Nat', body })];
    const r = matchEstablished(body, facts, st);
    expect(r).not.toBeNull();
    expect(r!.via).toContain('存在消去');
  });
});

describe('背景规则 sup_least', () => {
  it('s 是上确界性质 + x 是同集上界 ⟹ s≤x', () => {
    const sBound = fa('t', 'Real', imp(inA(vr('t', 'Real'), vr('A', 'RSet')), le(vr('t', 'Real'), vr('s', 'Real'))));
    const xBound = fa('t', 'Real', imp(inA(vr('t', 'Real'), vr('A', 'RSet')), le(vr('t', 'Real'), vr('x0', 'Real'))));
    const r = supLeastMatch(le(vr('s', 'Real'), vr('x0', 'Real')), [F('s.p', sBound, 's'), F('U', xBound, undefined)]);
    expect(r).not.toBeNull();
    expect(r!.propId).toBe('s.p');
  });
});

describe('经典否定互斥', () => {
  it('关系翻转：x>s 与 x≤s', () => {
    // 订正：简报原稿写 le(s,x0)（s≤x），但 ¬(x>s) = x≤s（§10 原子关系翻转 ≤↔> 原位翻，
    // 参数不换位）；s≤x 与 x>s 并不互斥（x>s 时二者同真）。
    expect(negationPair(gt(vr('x0', 'Real'), vr('s', 'Real')), le(vr('x0', 'Real'), vr('s', 'Real')))).toBe(true);
  });
  it('量词翻转：¬∀x P ≡ ∃x ¬P', () => {
    const P = fa('n', 'Nat', le(vr('n', 'Nat'), vr('x0', 'Real')));
    const notP = ex('n', 'Nat', gt(vr('n', 'Nat'), vr('x0', 'Real')));
    expect(negationPair(P, notP)).toBe(true);
  });
  it('非互斥：x>s 与 y>s', () => {
    expect(negationPair(gt(vr('x0', 'Real'), vr('s', 'Real')), gt(vr('y', 'Real'), vr('s', 'Real')))).toBe(false);
  });
});

describe('establishedFacts', () => {
  it('只收非灰命题的断言闭包', () => {
    let st = mkLedger();
    st = declareProp(st, { id: 'g', params: [], formula: gt(num('1'), num('0')), color: 'gray', badge: null, source: 'declared' });
    st = declareProp(st, { id: 'b', params: [], formula: lt(num('1'), num('2')), color: 'blue', badge: null, source: 'declared' });
    const facts = establishedFacts(st);
    expect(facts.map((f) => f.propId)).toEqual(['b']);
  });
});
