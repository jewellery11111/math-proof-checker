import type { Sort, Stmt, Term } from './types';

export { BUILTIN_PREDS } from './types';

// —— 项构造器 ——
export const num = (value: string): Term => ({ kind: 'num', value });
export const vr = (name: string, sort: Sort): Term => ({ kind: 'var', name, sort });
export const cst = (name: string): Term => ({ kind: 'const', name, sort: 'RSet' });
export const abs = (inner: Term): Term => ({ kind: 'abs', inner });
export const bin = (op: 'plus' | 'minus' | 'times' | 'div', left: Term, right: Term): Term => ({
  kind: 'binop', op, left, right,
});
export const rng = (seq: Term): Term => ({ kind: 'rangeOf', seq });
export const itv = (lo: Term, hi: Term): Term => ({ kind: 'interval', lo, hi });
export const ap = (f: Term, arg: Term): Term => ({ kind: 'apply', f, arg });
export const setC = (name: string, sort: Sort, body: Stmt): Term => ({ kind: 'setComp', v: { name, sort }, body });

// —— 陈述构造器 ——
export const atom = (pred: string, ...args: Term[]): Stmt => ({ kind: 'atom', pred, args });
export const andS = (...parts: Stmt[]): Stmt => (parts.length === 1 ? parts[0]! : { kind: 'and', parts });
export const orS = (...parts: Stmt[]): Stmt => (parts.length === 1 ? parts[0]! : { kind: 'or', parts });
export const imp = (antecedent: Stmt, consequent: Stmt): Stmt => ({ kind: 'implies', antecedent, consequent });
export const notS = (inner: Stmt): Stmt => ({ kind: 'not', inner });
export const fa = (v: string, sort: Sort, body: Stmt): Stmt => ({ kind: 'forall', var: v, sort, body });
export const ex = (v: string, sort: Sort, body: Stmt): Stmt => ({ kind: 'exists', var: v, sort, body });

// —— 内建关系便捷函数 ——
export const lt = (a: Term, b: Term): Stmt => atom('lt', a, b);
export const le = (a: Term, b: Term): Stmt => atom('le', a, b);
export const gt = (a: Term, b: Term): Stmt => atom('gt', a, b);
export const ge = (a: Term, b: Term): Stmt => atom('ge', a, b);
export const eqS = (a: Term, b: Term): Stmt => atom('eq', a, b);
export const neS = (a: Term, b: Term): Stmt => atom('ne', a, b);
