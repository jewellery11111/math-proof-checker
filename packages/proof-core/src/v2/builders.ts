// v2 谓词便捷构造器（∈/⊂ 为 v2 新增内建；比较关系沿用 v1 ids）
import { atom, fa, ex, imp, andS } from '../statement';
import type { Stmt, Term } from '../types';
export { atom, fa, ex, imp, andS };
export const inA = (t: Term, s: Term): Stmt => atom('in', t, s);
export const subsetA = (a: Term, b: Term): Stmt => atom('subset', a, b);
export { gt, lt, le, ge, eqS, neS, vr, num } from '../statement';
// |t| 绝对值项——v2 命名 absT（v1 statement.ts 同构造器名为 abs；v2 翻译/测试统一用 absT）
export const absT = (t: Term): Term => ({ kind: 'abs', inner: t });
