// v2 谓词便捷构造器（∈/⊂ 为 v2 新增内建；比较关系沿用 v1 ids）
import { atom, fa, ex, imp, andS } from '../statement';
import type { Stmt, Term } from '../types';
export { atom, fa, ex, imp, andS };
export const inA = (t: Term, s: Term): Stmt => atom('in', t, s);
export const subsetA = (a: Term, b: Term): Stmt => atom('subset', a, b);
export { gt, lt, le, ge, eqS, neS, vr, num } from '../statement';
