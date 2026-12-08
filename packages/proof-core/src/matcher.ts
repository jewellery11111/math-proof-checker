// 陈述匹配器（计划 Task 4）
import type { Sort, Stmt, Term } from './types';

export interface TheoremLike {
  zhName: string;
  id: string;
  argVars: { name: string; sort: Sort }[];
  premises: Stmt[];
  conclusion: Stmt;
}

type VarMap = Record<string, string>;

// 内建关系的对称形式：lt(x,y) ≡ gt(y,x) 等
const SYM: Record<string, string> = { lt: 'gt', gt: 'lt', le: 'ge', ge: 'le', eq: 'eq', ne: 'ne' };
const IS_BUILTIN_REL = (p: string): boolean => p in SYM;

// —— 项 ——

function alphaTerm(a: Term, b: Term, m: VarMap): boolean {
  if (a.kind !== b.kind) return false;
  switch (a.kind) {
    case 'var':
      return (m[a.name] ?? a.name) === (b as { name: string }).name;
    case 'num':
      return a.value === (b as { value: string }).value;
    case 'const':
      return a.name === (b as { name: string }).name;
    case 'abs':
      return alphaTerm(a.inner, (b as typeof a).inner, m);
    case 'binop': {
      const bb = b as typeof a;
      return a.op === bb.op && alphaTerm(a.left, bb.left, m) && alphaTerm(a.right, bb.right, m);
    }
    case 'rangeOf':
      return alphaTerm(a.seq, (b as typeof a).seq, m);
    case 'interval': {
      const bb = b as typeof a;
      // 端点闭性参与结构等价：(0,1) 与 [0,1] 不是同一区间（clo 缺省按闭区间约定）
      return alphaTerm(a.lo, bb.lo, m) && alphaTerm(a.hi, bb.hi, m) && (a.clo ?? 'closed') === (bb.clo ?? 'closed');
    }
    case 'pow': {
      const bb = b as typeof a;
      return alphaTerm(a.base, bb.base, m) && alphaTerm(a.exp, bb.exp, m);
    }
    case 'apply': {
      const bb = b as typeof a;
      return alphaTerm(a.f, bb.f, m) && alphaTerm(a.arg, bb.arg, m);
    }
    case 'setComp': {
      const bb = b as typeof a;
      const saved = m[a.v.name];
      m[a.v.name] = bb.v.name;
      const ok = a.v.sort === bb.v.sort && alphaStmt(a.body, bb.body, m);
      if (saved === undefined) delete m[a.v.name];
      else m[a.v.name] = saved;
      return ok;
    }
  }
}

// 双重否定归约（¬¬x ≡ x，计划 Task 4 裁决）
function peelNot(s: Stmt): Stmt {
  if (s.kind === 'not' && s.inner.kind === 'not') return s.inner.inner;
  return s;
}

function alphaStmt(a0: Stmt, b0: Stmt, m: VarMap, symRel = false): boolean {
  const a = peelNot(a0);
  const b = peelNot(b0);
  if (a.kind !== b.kind) return false;
  switch (a.kind) {
    case 'atom': {
      const bb = b as typeof a;
      if (a.args.length !== bb.args.length) return false;
      if (a.pred === bb.pred) {
        const normal = a.args.every((t, i) => alphaTerm(t, bb.args[i]!, m));
        if (normal || !symRel || (a.pred !== 'eq' && a.pred !== 'ne')) return normal;
        // 仅对称关系（eq/ne）在对称模式下可换序：eq(s₂,s₁) ≡ eq(s₁,s₂)；
        // lt/gt/le/ge 换序是不同的命题（le(1,2) ≠ le(2,1)）
        return alphaTerm(a.args[0]!, bb.args[1]!, m) && alphaTerm(a.args[1]!, bb.args[0]!, m);
      }
      // 内建关系的对称形式（lt(x,y) ≡ gt(y,x) 等）
      if (symRel && IS_BUILTIN_REL(a.pred) && IS_BUILTIN_REL(bb.pred) && SYM[a.pred] === bb.pred) {
        return alphaTerm(a.args[0]!, bb.args[1]!, m) && alphaTerm(a.args[1]!, bb.args[0]!, m);
      }
      return false;
    }
    case 'and':
    case 'or': {
      // 裁决 #19：P∩Q ≡ Q∩P、P∪Q ≡ Q∪P 是真等价——各支**无序**配对（双射 + 回溯 + α 映射快照回滚，
      // 见 matchUnordered）。implies/not/量词/原子保持原结构顺序（⟹ 两侧换位是不同的命题）。
      const bb = b as typeof a;
      if (a.parts.length !== bb.parts.length) return false;
      return matchUnordered(a.parts, bb.parts, m, symRel);
    }
    case 'implies': {
      const bb = b as typeof a;
      return alphaStmt(a.antecedent, bb.antecedent, m, symRel) && alphaStmt(a.consequent, bb.consequent, m, symRel);
    }
    case 'not':
      return alphaStmt(a.inner, (b as typeof a).inner, m, symRel);
    case 'forall':
    case 'exists': {
      const bb = b as typeof a;
      if (a.sort !== bb.sort) return false;
      const saved = m[a.var];
      m[a.var] = bb.var;
      const ok = alphaStmt(a.body, bb.body, m, symRel);
      if (saved === undefined) delete m[a.var];
      else m[a.var] = saved;
      return ok;
    }
  }
}

/**
 * 无序配对（裁决 #19：∩/∪ 支交换真等价，alphaStmt 的 and/or 分支用）。
 * aParts[i..] 的每一支须与 bParts 中某个**尚未用过**的支 α 等价（双射），全程共用同一个 α 映射 m——
 * 一支内建立的改名对后续各支可见，保证 α 映射一致。
 * 回溯：aParts[i] 依次试每个未用候选 bParts[j]；**每次尝试前对 m 做整体快照，失败即回滚**——失败的
 * 配对在 m 中新增/改写的绑定不得残留到下一个候选（配对失败回滚后，下一个候选须在干净的 m 上比较；
 * 外层量词已建立的绑定则须原样保留）。m 是可变对象，被 judge / negationPair / 定理函数前提关共用，
 * 残留会造成假阳性/假阴性。
 * 现状下量词分支（alphaStmt 的 forall/exists）与 setComp 分支（alphaTerm）自身在成功/失败两条路径上
 * 都恢复 m，本快照是第二道保险：日后任何会写 m 的新分支漏了恢复，这里兜住。
 * parts 规模 ≤4，最坏 O(k!) 可忽略。
 */
function matchUnordered(
  aParts: readonly Stmt[], bParts: readonly Stmt[], m: VarMap, symRel: boolean,
  i = 0, used: boolean[] = new Array<boolean>(bParts.length).fill(false),
): boolean {
  if (i === aParts.length) return true;
  const head = aParts[i]!;
  for (let j = 0; j < bParts.length; j++) {
    if (used[j]) continue;
    const snapshot = { ...m };
    used[j] = true;
    if (alphaStmt(head, bParts[j]!, m, symRel) && matchUnordered(aParts, bParts, m, symRel, i + 1, used)) return true;
    // 回滚：撤销本次尝试在 m 中新增的绑定、恢复被改写的绑定
    used[j] = false;
    for (const k of Object.keys(m)) delete m[k];
    Object.assign(m, snapshot);
  }
  return false;
}

export function alphaEqual(a: Stmt, b: Stmt): boolean {
  return alphaStmt(a, b, {});
}

/** alphaEqual + 内建关系对称形式（lt(x,y)≡gt(y,x) 等），供反证/前提匹配使用 */
export function alphaEqualSym(a: Stmt, b: Stmt): boolean {
  return alphaStmt(a, b, {}, true);
}

// —— 代入 ——

function substTerm(t: Term, m: Record<string, Term>): Term {
  switch (t.kind) {
    case 'var':
      return m[t.name] ?? t;
    case 'num':
    case 'const':
      return t;
    case 'abs':
      return { kind: 'abs', inner: substTerm(t.inner, m) };
    case 'binop':
      return { kind: 'binop', op: t.op, left: substTerm(t.left, m), right: substTerm(t.right, m) };
    case 'rangeOf':
      return { kind: 'rangeOf', seq: substTerm(t.seq, m) };
    case 'interval':
      return { kind: 'interval', lo: substTerm(t.lo, m), hi: substTerm(t.hi, m), clo: t.clo };
    case 'pow':
      return { kind: 'pow', base: substTerm(t.base, m), exp: substTerm(t.exp, m) };
    case 'apply':
      return { kind: 'apply', f: substTerm(t.f, m), arg: substTerm(t.arg, m) };
    case 'setComp': {
      const inner = m[t.v.name] === undefined ? substStmt(t.body, m) : t.body;
      return { kind: 'setComp', v: t.v, body: inner };
    }
  }
}

function subst(s: Stmt, m: Record<string, Term>): Stmt {
  switch (s.kind) {
    case 'atom':
      return { kind: 'atom', pred: s.pred, args: s.args.map((t) => substTerm(t, m)) };
    case 'and':
    case 'or':
      return { kind: s.kind, parts: s.parts.map((p) => subst(p, m)) };
    case 'implies':
      return { kind: 'implies', antecedent: subst(s.antecedent, m), consequent: subst(s.consequent, m) };
    case 'not':
      return { kind: 'not', inner: subst(s.inner, m) };
    case 'forall':
    case 'exists':
      // 绑定变量遮蔽外层替换
      if (m[s.var] !== undefined) return s;
      return { kind: s.kind, var: s.var, sort: s.sort, body: subst(s.body, m) };
  }
}

export function substStmt(s: Stmt, m: Record<string, Term>): Stmt {
  return subst(s, m);
}

export function conjuncts(s: Stmt): Stmt[] {
  return s.kind === 'and' ? s.parts.flatMap(conjuncts) : [s];
}

// 定理实例化：argVars 名 → args
export function instancePremisesConclusion(
  th: TheoremLike,
  args: Term[],
): { premises: Stmt[]; conclusion: Stmt } {
  const m: Record<string, Term> = {};
  th.argVars.forEach((v, i) => {
    m[v.name] = args[i]!;
  });
  return { premises: th.premises.map((p) => subst(p, m)), conclusion: subst(th.conclusion, m) };
}

// 从左到右吃掉顶层 ∀ 绑定器并代入 args
export function instantiateForall(st: Stmt, args: Term[]): Stmt {
  let cur = st;
  const binds: string[] = [];
  for (let i = 0; i < args.length && cur.kind === 'forall'; i++) {
    binds.push(cur.var);
    cur = cur.body;
  }
  if (binds.length === 0) return st;
  const m: Record<string, Term> = {};
  binds.forEach((name, i) => {
    m[name] = args[i]!;
  });
  // 绑定器已被剥掉，直接在体上代入（内部同名绑定器由 subst 的遮蔽规则保护）
  return subst(cur, m);
}

// —— 内建否定 ——

const NEG: Record<string, string> = { lt: 'ge', le: 'gt', gt: 'le', ge: 'lt', eq: 'ne', ne: 'eq' };

export function negationOf(s: Stmt): Stmt | null {
  if (s.kind === 'not') return s.inner;
  if (s.kind === 'atom' && NEG[s.pred] !== undefined) {
    return { kind: 'atom', pred: NEG[s.pred]!, args: s.args };
  }
  return null;
}

/**
 * 经典否定规范化：把否定穿过量词（∀↔∃）与联结词（∧↔∨），原子经内建关系翻转。
 * 用于 assume_not 的「反设应为目标之否定」检查。
 */
export function normalizeStmt(s: Stmt): Stmt {
  switch (s.kind) {
    case 'atom':
      return s;
    case 'and':
      return { kind: 'and', parts: s.parts.map(normalizeStmt) };
    case 'or':
      return { kind: 'or', parts: s.parts.map(normalizeStmt) };
    case 'implies':
      return {
        kind: 'or',
        parts: [normalizeStmt({ kind: 'not', inner: s.antecedent }), normalizeStmt(s.consequent)],
      };
    case 'not':
      return normalizeNeg(s.inner);
    case 'forall':
      return { kind: 'forall', var: s.var, sort: s.sort, body: normalizeStmt(s.body) };
    case 'exists':
      return { kind: 'exists', var: s.var, sort: s.sort, body: normalizeStmt(s.body) };
  }
}

function normalizeNeg(inner: Stmt): Stmt {
  switch (inner.kind) {
    case 'not':
      return normalizeStmt(inner.inner);
    case 'forall':
      return { kind: 'exists', var: inner.var, sort: inner.sort, body: normalizeNeg(inner.body) };
    case 'exists':
      return { kind: 'forall', var: inner.var, sort: inner.sort, body: normalizeNeg(inner.body) };
    case 'and':
      return { kind: 'or', parts: inner.parts.map((p) => normalizeNeg(p)) };
    case 'or':
      return { kind: 'and', parts: inner.parts.map((p) => normalizeNeg(p)) };
    case 'implies':
      return {
        kind: 'and',
        parts: [normalizeStmt(inner.antecedent), normalizeNeg(inner.consequent)],
      };
    case 'atom': {
      const flipped = negationOf(inner);
      return flipped ?? { kind: 'not', inner };
    }
  }
}

// —— 自由变量 ——

export function freeTermVars(t: Term): string[] {
  switch (t.kind) {
    case 'var':
      return [t.name];
    case 'num':
    case 'const':
      return [];
    case 'abs':
      return freeTermVars(t.inner);
    case 'binop':
      return [...freeTermVars(t.left), ...freeTermVars(t.right)];
    case 'rangeOf':
      return freeTermVars(t.seq);
    case 'interval':
      return [...freeTermVars(t.lo), ...freeTermVars(t.hi)];
    case 'pow':
      return [...freeTermVars(t.base), ...freeTermVars(t.exp)];
    case 'apply':
      return [...freeTermVars(t.f), ...freeTermVars(t.arg)];
    case 'setComp':
      return freeStmtVars(t.body).filter((v) => v !== t.v.name);
  }
}

export function freeStmtVars(s: Stmt): string[] {
  switch (s.kind) {
    case 'atom':
      return s.args.flatMap(freeTermVars);
    case 'and':
    case 'or':
      return s.parts.flatMap(freeStmtVars);
    case 'implies':
      return [...freeStmtVars(s.antecedent), ...freeStmtVars(s.consequent)];
    case 'not':
      return freeStmtVars(s.inner);
    case 'forall':
    case 'exists':
      return freeStmtVars(s.body).filter((v) => v !== s.var);
  }
}

/** 项级 alpha 等价（供模板比较谓词参数） */
export function alphaTermEqual(a: Term, b: Term): boolean {
  return alphaTerm(a, b, {});
}
