// 「实数理论」谓词表（id 用中文名，见 ledger 裁决）
import { atom, andS, ex, fa, imp, gt, le, lt, ge, vr, ap, bin, abs, num } from '@proof/core';
import type { Term, Stmt } from '@proof/core';
import type { PredDef } from '@proof/core';

const R = (name: string): Term => vr(name, 'Real');
const N = (name: string): Term => vr(name, 'Nat');
const SQ = (name: string): Term => vr(name, 'Seq');
const SET = (name: string): Term => vr(name, 'RSet');
const IS = (name: string): Term => vr(name, 'IntSeq');

export interface PredEntry extends PredDef {
  id: string;
}

// —— 定义体构造器（避免深层嵌套括号出错） ——

const convDef = (a: Term): Stmt =>
  ex('L', 'Real', fa('ε', 'Real', imp(
    gt(R('ε'), num('0')),
    ex('N', 'Nat', fa('n', 'Nat', imp(
      ge(N('n'), N('N')),
      lt(abs(bin('minus', ap(a, N('n')), R('L'))), R('ε'))
    ))),
  )));

const cauchyDef = (a: Term): Stmt =>
  fa('ε', 'Real', imp(
    gt(R('ε'), num('0')),
    ex('N', 'Nat', fa('i', 'Nat', fa('j', 'Nat', imp(
      andS(ge(N('i'), N('N')), ge(N('j'), N('N'))),
      lt(abs(bin('minus', ap(a, N('i')), ap(a, N('j')))), R('ε'))
    )))),
  ));

const nestedDef = (I: Term): Stmt =>
  andS(
    fa('n', 'Nat', fa('x', 'Real', imp(
      atom('属于', R('x'), ap(I, bin('plus', N('n'), num('1')))),
      atom('属于', R('x'), ap(I, N('n'))),
    ))),
    fa('ε', 'Real', imp(
      gt(R('ε'), num('0')),
      ex('N', 'Nat', fa('n', 'Nat', imp(
        ge(N('n'), N('N')),
        atom('区间长小于', I, N('n'), R('ε')),
      ))),
    )),
  );

const openCoverDef = (U: Term, S: Term): Stmt =>
  fa('x', 'Real', imp(
    atom('属于', R('x'), S),
    ex('k', 'Nat', atom('属于覆盖项', R('x'), U, N('k'))),
  ));

const accumDef = (S: Term): Stmt =>
  ex('c', 'Real', fa('ε', 'Real', imp(
    gt(R('ε'), num('0')),
    ex('x', 'Real', andS(
      atom('属于', R('x'), S),
      andS(gt(abs(bin('minus', R('x'), R('c'))), num('0')), lt(abs(bin('minus', R('x'), R('c'))), R('ε'))),
    )),
  )));

export const PREDICATES: PredEntry[] = [
  { id: '非空', zhName: '非空', argSorts: ['RSet'], paramNames: ['A'], definition: ex('x', 'Real', atom('属于', R('x'), SET('A'))) },
  { id: '有上界', zhName: '有上界', argSorts: ['RSet'], paramNames: ['A'], definition: ex('M', 'Real', atom('是上界', R('M'), SET('A'))) },
  { id: '有下界', zhName: '有下界', argSorts: ['RSet'] },
  {
    id: '有界', zhName: '有界', argSorts: ['RSet'], paramNames: ['S'],
    definition: ex('M', 'Real', fa('x', 'Real', imp(atom('属于', R('x'), SET('S')), le(abs(R('x')), R('M'))))),
  },
  { id: '是上界', zhName: '是上界', argSorts: ['Real', 'RSet'] },
  {
    id: '为上确界', zhName: '为上确界', argSorts: ['Real', 'RSet'], paramNames: ['s', 'A'],
    definition: andS(atom('是上界', R('s'), SET('A')), fa('M', 'Real', imp(atom('是上界', R('M'), SET('A')), le(R('s'), R('M'))))),
  },
  { id: '属于', zhName: '属于', argSorts: ['*'] },
  { id: '单调递增', zhName: '单调递增', argSorts: ['Seq'] },
  { id: '单调递减', zhName: '单调递减', argSorts: ['Seq'] },
  {
    id: '有上界的数列', zhName: '有上界的数列', argSorts: ['Seq'], paramNames: ['a'],
    definition: ex('M', 'Real', fa('n', 'Nat', le(ap(SQ('a'), N('n')), R('M')))),
  },
  { id: '有下界的数列', zhName: '有下界的数列', argSorts: ['Seq'] },
  {
    id: '有界数列', zhName: '有界数列', argSorts: ['Seq'], paramNames: ['a'],
    definition: ex('M', 'Real', fa('n', 'Nat', le(abs(ap(SQ('a'), N('n'))), R('M')))),
  },
  { id: '收敛', zhName: '收敛', argSorts: ['Seq'], paramNames: ['a'], definition: convDef(SQ('a')) },
  { id: '是柯西列', zhName: '是柯西列', argSorts: ['Seq'], paramNames: ['a'], definition: cauchyDef(SQ('a')) },
  { id: '是子列', zhName: '是子列', argSorts: ['Seq', 'Seq'] },
  { id: '为闭区间套', zhName: '为闭区间套', argSorts: ['IntSeq'], paramNames: ['I'], definition: nestedDef(IS('I')) },
  { id: '区间长小于', zhName: '区间长小于', argSorts: ['IntSeq', 'Nat', 'Real'] },
  { id: '是开覆盖', zhName: '是开覆盖', argSorts: ['Cover', 'RSet'], paramNames: ['U', 'S'], definition: openCoverDef(vr('U', 'Cover'), SET('S')) },
  { id: '有有限子覆盖', zhName: '有有限子覆盖', argSorts: ['Cover'] },
  { id: '属于覆盖项', zhName: '属于覆盖项', argSorts: ['Real', 'Cover', 'Nat'] },
  { id: '属于前缀并', zhName: '属于前缀并', argSorts: ['Real', 'Cover', 'Nat'] },
  { id: '是无穷集', zhName: '是无穷集', argSorts: ['RSet'] },
  { id: '有聚点', zhName: '有聚点', argSorts: ['RSet'], paramNames: ['S'], definition: accumDef(SET('S')) },
];

export const predicateMap: Record<string, PredDef> = Object.fromEntries(
  PREDICATES.map((p) => [p.id, { zhName: p.zhName, argSorts: p.argSorts, definition: p.definition, paramNames: p.paramNames }]),
);
