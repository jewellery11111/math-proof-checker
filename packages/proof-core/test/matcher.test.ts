import { describe, it, expect } from 'vitest';
import { alphaEqual, alphaEqualSym, substStmt, conjuncts, negationOf, instantiateForall, instancePremisesConclusion, freeStmtVars } from '../src/matcher';
import type { TheoremLike } from '../src/matcher';
import { fa, gt, lt, le, ge, vr, num, atom, andS, orS, ap, notS, eqS, imp } from '../src/statement';
import type { Stmt } from '../src/types';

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

// —— 裁决 #19：∩/∪ 支无序匹配（P∩Q ≡ Q∩P 是真等价，全局比较器 alphaStmt 的 and/or 分支不再按位比对）——
describe('alphaEqual ∩/∪ 支无序匹配（裁决 #19）', () => {
  const P = atom('P', vr('x', 'Real'));
  const Q = atom('Q', vr('x', 'Real'));
  const R = atom('R', vr('x', 'Real'));
  it('and[P,Q] ≡ and[Q,P]', () => {
    expect(alphaEqual(andS(P, Q), andS(Q, P))).toBe(true);
    expect(alphaEqual(andS(Q, P), andS(P, Q))).toBe(true);
  });
  it('三支置换 and[P,Q,R] ≡ and[R,P,Q]（首支须试到第三个候选——回溯而非仅换首对）', () => {
    expect(alphaEqual(andS(P, Q, R), andS(R, P, Q))).toBe(true);
    expect(alphaEqual(andS(P, Q, R), andS(Q, R, P))).toBe(true);
  });
  it('嵌套：and[and[P,Q],R] ≡ and[R,and[Q,P]]', () => {
    expect(alphaEqual(andS(andS(P, Q), R), andS(R, andS(Q, P)))).toBe(true);
  });
  it('or 同款', () => {
    expect(alphaEqual(orS(P, Q), orS(Q, P))).toBe(true);
    expect(alphaEqual(orS(P, Q, R), orS(R, P, Q))).toBe(true);
    expect(alphaEqual(orS(P, Q), orS(Q, P, R))).toBe(false);
  });
  it('对照：长度不同不等；∩ 与 ∪ 不互认', () => {
    expect(alphaEqual(andS(P, Q), andS(P, Q, R))).toBe(false);
    expect(alphaEqual(andS(P, Q, R), andS(P, Q))).toBe(false);
    expect(alphaEqual(andS(P, Q), orS(Q, P))).toBe(false);
  });
  it("对照：and[P,Q] vs and[P,P']（Q≠P'）不等——无序是双射配对，不是「任一支配上即可」", () => {
    const P1 = atom("P'", vr('x', 'Real'));
    expect(alphaEqual(andS(P, Q), andS(P, P1))).toBe(false);
    expect(alphaEqual(andS(P, Q), andS(P1, P))).toBe(false);
    // 三支中两支可配、第三支落单：回溯穷尽后仍不等
    expect(alphaEqual(andS(P, Q, R), andS(R, Q, Q))).toBe(false);
  });
  it('只在 and/or 无序：⟹ 两侧与量词体保持原结构顺序', () => {
    expect(alphaEqual(imp(P, Q), imp(Q, P))).toBe(false);
    expect(alphaEqual(fa('x', 'Real', imp(P, Q)), fa('y', 'Real', imp(Q, P)))).toBe(false);
    // 无序只发生在 and/or 节点自身：其内部的 ⟶ 仍按位
    expect(alphaEqual(andS(P, Q), andS(imp(Q, P), P))).toBe(false);
  });
  it('alphaEqualSym：支内关系对称形式与无序叠加', () => {
    const a = vr('a', 'Real'); const b = vr('b', 'Real');
    expect(alphaEqualSym(andS(gt(a, b), P), andS(P, lt(b, a)))).toBe(true);
    expect(alphaEqual(andS(gt(a, b), P), andS(P, lt(b, a)))).toBe(false);   // 非对称模式：gt ≢ lt
  });
});

describe('无序匹配的 α 映射回滚（裁决 #19 的最大风险点：m 是可变 VarMap）', () => {
  const p = (a: string, b: string): Stmt => atom('P', vr(a, 'Real'), vr(b, 'Real'));
  const q = (a: string, b: string): Stmt => atom('Q', vr(a, 'Real'), vr(b, 'Real'));
  const r = (a: string, b: string): Stmt => atom('R', vr(a, 'Real'), vr(b, 'Real'));

  it('先错配再回溯：and[∀x P(x), ∀x Q(x)] ≡ and[∀y Q(y), ∀y P(y)]', () => {
    // a 首支 ∀x P(x) 先试 b 首支 ∀y Q(y)：量词分支建立 x↦y 后体 P/Q 失配 → 回滚；再试 ∀y P(y) 配对成功
    const target = andS(fa('x', 'Real', p('x', 'x')), fa('x', 'Real', q('x', 'x')));
    const fact = andS(fa('y', 'Real', q('y', 'y')), fa('y', 'Real', p('y', 'y')));
    expect(alphaEqual(target, fact)).toBe(true);
    expect(alphaEqual(fact, target)).toBe(true);
  });

  it('回滚负例：错配建立的临时绑定不得残留、外层既有绑定须保留——否则后续支失配（假阴性）', () => {
    // 外层 ∀x ↔ ∀x′ 建立 x↦x′。and 首支 ∀y P(x,y) 先试 fact 的 ∀z′ Q(x′,z′)：建立 y↦z′ 后体失败 → 回滚
    //（且回滚不得把既有的 x↦x′ 一并抹掉）；再试 ∀y′ P(x′,y′) 成功。第三支 R(x,y)（y 自由）与 R(x′,y) 按名比对——
    // 若配对内建立的 y↦y′/y↦z′ 残留，y 被改成 y′/z′ 而失配
    const target = fa('x', 'Real', andS(fa('y', 'Real', p('x', 'y')), fa('z', 'Real', q('x', 'z')), r('x', 'y')));
    const fact = fa('x′', 'Real', andS(fa('z′', 'Real', q('x′', 'z′')), fa('y′', 'Real', p('x′', 'y′')), r('x′', 'y')));
    expect(alphaEqual(target, fact)).toBe(true);
  });

  it('配对成功后 m 的最终状态正确：and 支内的临时绑定已撤销，外层绑定 x↦x′ 仍在', () => {
    // 无序配对（Q(x)↔fact 第二支、∀y P(x,y)↔fact 首支）成功后，同层的 R(x,y) 须仍按「x↦x′、y 按名」比对
    const target = fa('x', 'Real', imp(andS(q('x', 'x'), fa('y', 'Real', p('x', 'y'))), r('x', 'y')));
    const fact = fa('x′', 'Real', imp(andS(fa('y′', 'Real', p('x′', 'y′')), q('x′', 'x′')), r('x′', 'y')));
    expect(alphaEqual(target, fact)).toBe(true);
  });

  it('对照（防假阳性）：自由变量不随配对改名——and 支内 ∀y 的绑定泄漏会把自由 y 错配成 y′', () => {
    // 正确答案：R(x,y) 的 y 自由，与 fact 的 R(x′,y′) 按名不等 → 整体不等。若 ∀y P(x,y)↔∀y′ P(x′,y′) 配对
    // 建立的 y↦y′ 残留到第三支，R(x,y) 会被错配成 R(x′,y′) → 假阳性
    const target = fa('x', 'Real', andS(fa('y', 'Real', p('x', 'y')), r('x', 'y')));
    const fact = fa('x′', 'Real', andS(fa('y′', 'Real', p('x′', 'y′')), r('x′', 'y′')));
    expect(alphaEqual(target, fact)).toBe(false);
  });

  it('两层回溯叠加：外层 ∀ 绑定下，嵌套 and 的内层与外层都须换序才能配对', () => {
    // 外层 and 的首支 and[P(x),Q(x)] 先试 fact 首支 R(x′)（kind 不符）再试 and[Q(x′),P(x′)]——内层再回溯一次
    const target = fa('x', 'Real', andS(andS(p('x', 'x'), q('x', 'x')), r('x', 'x')));
    const fact = fa('x′', 'Real', andS(r('x′', 'x′'), andS(q('x′', 'x′'), p('x′', 'x′'))));
    expect(alphaEqual(target, fact)).toBe(true);
    // 对照：内层两支都与 fact 不同（Q 换成 R）——外层回溯穷尽后仍不等
    const factBad = fa('x′', 'Real', andS(r('x′', 'x′'), andS(q('x′', 'x′'), p('x′', 'x′'))));
    expect(alphaEqual(fa('x', 'Real', andS(andS(p('x', 'x'), r('x', 'x')), r('x', 'x'))), factBad)).toBe(false);
  });
});
