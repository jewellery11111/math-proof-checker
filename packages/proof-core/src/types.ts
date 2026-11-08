// 陈述 DSL 核心类型（spec §4.2）

export type Sort = 'Real' | 'Nat' | 'Seq' | 'RSet' | 'IntSeq' | 'Cover';

export type Term =
  | { kind: 'var'; name: string; sort: Sort }
  | { kind: 'num'; value: string }
  | { kind: 'const'; name: string; sort: 'RSet' }
  | { kind: 'abs'; inner: Term }
  | { kind: 'binop'; op: 'plus' | 'minus' | 'times' | 'div'; left: Term; right: Term }
  | { kind: 'rangeOf'; seq: Term }
  | { kind: 'interval'; lo: Term; hi: Term }
  | { kind: 'apply'; f: Term; arg: Term }
  | { kind: 'setComp'; v: { name: string; sort: Sort }; body: Stmt };

export type Stmt =
  | { kind: 'atom'; pred: string; args: Term[] }
  | { kind: 'and' | 'or'; parts: Stmt[] }
  | { kind: 'implies'; antecedent: Stmt; consequent: Stmt }
  | { kind: 'not'; inner: Stmt }
  | { kind: 'forall' | 'exists'; var: string; sort: Sort; body: Stmt };

// 内建关系谓词 id（Task 2 Interface）
export const BUILTIN_PREDS: ReadonlySet<string> = new Set(['lt', 'le', 'gt', 'ge', 'eq', 'ne']);
