// 「实数理论」定理库（计划 Task 14 表；谓词 id 中文名）
import { atom, andS, ex, fa, imp, gt, le, lt, ge, eqS, vr, ap, rng, cst, num } from '@proof/core';
import type { Term, Sort } from '@proof/core';
import type { TheoremLike } from '@proof/core';

const R = (name: string): Term => vr(name, 'Real');
const N = (name: string): Term => vr(name, 'Nat');
const SQ = (name: string): Term => vr(name, 'Seq');
const SET = (name: string): Term => vr(name, 'RSet');
const IS = (name: string): Term => vr(name, 'IntSeq');

interface Entry extends TheoremLike {
  id: string;
}

const A = (name: string, sort: Sort): { name: string; sort: Sort } => ({ name, sort });

export const THEOREMS: Entry[] = [
  {
    id: 'archimedean', zhName: '阿基米德性质',
    argVars: [A('x', 'Real')],
    premises: [],
    conclusion: ex('n', 'Nat', gt(R('x'), N('n'))),
  },
  {
    id: 'supremum_principle', zhName: '确界原理',
    argVars: [A('A', 'RSet'), A('M', 'Real')],
    premises: [atom('非空', SET('A')), atom('是上界', R('M'), SET('A'))],
    conclusion: ex('s', 'Real', atom('为上确界', R('s'), SET('A'))),
  },
  {
    id: 'monotone_convergence', zhName: '单调有界定理',
    argVars: [A('a', 'Seq')],
    premises: [atom('单调递增', SQ('a')), atom('有上界的数列', SQ('a'))],
    conclusion: atom('收敛', SQ('a')),
  },
  {
    id: 'nested_intervals', zhName: '闭区间套定理',
    argVars: [A('I', 'IntSeq')],
    premises: [atom('为闭区间套', IS('I'))],
    conclusion: ex('c', 'Real', fa('n', 'Nat', atom('属于', R('c'), ap(IS('I'), N('n'))))),
  },
  {
    id: 'bolzano_weierstrass', zhName: '致密性定理',
    argVars: [A('a', 'Seq')],
    premises: [atom('有界数列', SQ('a'))],
    conclusion: ex('b', 'Seq', andS(atom('是子列', SQ('b'), SQ('a')), atom('收敛', SQ('b')))),
  },
  {
    id: 'accumulation_point', zhName: '聚点定理',
    argVars: [A('S', 'RSet')],
    premises: [atom('有界', SET('S')), atom('是无穷集', SET('S'))],
    conclusion: atom('有聚点', SET('S')),
  },
  {
    id: 'heine_borel', zhName: '有限覆盖定理',
    argVars: [A('U', 'Cover'), A('S', 'RSet')],
    premises: [atom('是开覆盖', vr('U', 'Cover'), SET('S'))],
    conclusion: atom('有有限子覆盖', vr('U', 'Cover')),
  },
  {
    id: 'cauchy_criterion', zhName: '柯西收敛准则',
    argVars: [A('a', 'Seq')],
    premises: [atom('是柯西列', SQ('a'))],
    conclusion: atom('收敛', SQ('a')),
  },
  {
    id: 'sup_upper_bound', zhName: '上确界是上界',
    argVars: [A('s', 'Real'), A('A', 'RSet')],
    premises: [atom('为上确界', R('s'), SET('A'))],
    conclusion: atom('是上界', R('s'), SET('A')),
  },
  {
    id: 'sup_least', zhName: '上确界不超过任何上界',
    argVars: [A('s', 'Real'), A('A', 'RSet'), A('M', 'Real')],
    premises: [atom('为上确界', R('s'), SET('A')), atom('是上界', R('M'), SET('A'))],
    conclusion: le(R('s'), R('M')),
  },
  {
    id: 'sup_lt_not_bound', zhName: '小于上确界者不是上界',
    argVars: [A('s', 'Real'), A('A', 'RSet'), A('c', 'Real')],
    premises: [atom('为上确界', R('s'), SET('A')), lt(R('c'), R('s'))],
    conclusion: ex('x', 'Real', andS(atom('属于', R('x'), SET('A')), gt(R('x'), R('c')))),
  },
  {
    id: 'range_nonempty', zhName: '数列取值集非空',
    argVars: [A('a', 'Seq')],
    premises: [],
    conclusion: atom('非空', rng(SQ('a'))),
  },
  {
    id: 'seq_bound_to_range_bound', zhName: '数列有上界则取值集有上界',
    argVars: [A('a', 'Seq')],
    premises: [atom('有上界的数列', SQ('a'))],
    conclusion: ex('M', 'Real', atom('是上界', R('M'), rng(SQ('a')))),
  },
  {
    id: 'range_le_upper', zhName: '取值集上界控制每一项',
    argVars: [A('a', 'Seq'), A('M', 'Real')],
    premises: [atom('是上界', R('M'), rng(SQ('a')))],
    conclusion: fa('n', 'Nat', le(ap(SQ('a'), N('n')), R('M'))),
  },
  {
    id: 'range_mem_index', zhName: '取值集中元素有下标',
    argVars: [A('a', 'Seq'), A('x', 'Real')],
    premises: [atom('属于', R('x'), rng(SQ('a')))],
    conclusion: ex('n', 'Nat', eqS(ap(SQ('a'), N('n')), R('x'))),
  },
  {
    id: 'monotone_le', zhName: '递增数列保序',
    argVars: [A('a', 'Seq'), A('i', 'Nat'), A('j', 'Nat')],
    premises: [atom('单调递增', SQ('a')), le(N('i'), N('j'))],
    conclusion: le(ap(SQ('a'), N('i')), ap(SQ('a'), N('j'))),
  },
  {
    id: 'nat_bound_up', zhName: '数列项全不超过 x 则 x 是 ℕ 的上界',
    argVars: [A('x', 'Real')],
    premises: [fa('n', 'Nat', le(N('n'), R('x')))],
    conclusion: atom('是上界', R('x'), cst('ℕ')),
  },
  {
    id: 'monotone_convergence_dec', zhName: '单调有界定理（递减）',
    argVars: [A('a', 'Seq')],
    premises: [atom('单调递减', SQ('a')), atom('有下界的数列', SQ('a'))],
    conclusion: atom('收敛', SQ('a')),
  },
  {
    id: 'sup_least_on_nat', zhName: 'ℕ 的上确界不超过其上界',
    argVars: [A('s', 'Real'), A('M', 'Real')],
    premises: [atom('为上确界', R('s'), cst('ℕ')), atom('是上界', R('M'), cst('ℕ'))],
    conclusion: le(R('s'), R('M')),
  },
  {
    id: 'antisym', zhName: '序的反对称性',
    argVars: [A('a', 'Real'), A('b', 'Real')],
    premises: [le(R('a'), R('b')), le(R('b'), R('a'))],
    conclusion: eqS(R('a'), R('b')),
  },
];

void num;
void ge;
void imp;
