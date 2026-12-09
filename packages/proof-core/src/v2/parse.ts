// v2 规范文本解析器（spec §3.1–§3.3）。输出复用 v1 的 Term/Stmt AST。
import type { Sort, Stmt, Term } from '../types';
import { substStmt } from '../matcher';
import type { ParamDecl } from './types';

export type Parsed<T> = { ok: true; value: T } | { ok: false; reason: string };
const ok = <T>(value: T): Parsed<T> => ({ ok: true, value });
const bad = (reason: string): Parsed<never> => ({ ok: false, reason });

export const SORT_WORDS: Record<string, Sort> = {
  'ℝ': 'Real', 'ℝ⁺': 'RealPos', 'ℝ+': 'RealPos', 'ℚ': 'Rat', 'ℚ⁺': 'RatPos',
  'ℕ': 'Nat', 'ℕ*': 'NatPos', 'ℤ': 'Int', 'set': 'RSet', 'seq': 'Seq',
  'int': 'Intv', 'oint': 'IntvOpen', 'cint': 'IntvClosed',
  'ints': 'IntvSeq', 'oints': 'IntvSeqOpen', 'cints': 'IntvSeqClosed',
};

/** 集合/序列变量的元素排序（`∀t∈ℕ`、`t∈A` 定型用） */
export const SET_ELEM_SORT: Partial<Record<Sort, Sort>> = {
  RSet: 'Real', Seq: 'Real', IntSeq: 'Real', IntvSeq: 'Intv', IntvSeqOpen: 'Intv', IntvSeqClosed: 'Intv',
};

// ₊（U+208A）并入：后继下标 aₙ₊₁/Iₙ₊₁ 需要它，否则简报的 successor 分支够不着（Task 11 模板在用）
const NAME_CHARS = /[A-Za-zΑ-Ωα-ω0-9_₀-₉₊ₐ-ₜᵢ]/;

class Lexer {
  pos = 0;
  constructor(public src: string) {}
  ws(): void { while (this.pos < this.src.length && /\s/.test(this.src[this.pos]!)) this.pos++; }
  peek(): string { this.ws(); return this.src[this.pos] ?? ''; }
  /** 先试双字符号（**、ℝ⁺ 等），再单字 */
  take(...syms: string[]): string | null {
    this.ws();
    for (const s of syms) {
      if (this.src.startsWith(s, this.pos)) { this.pos += s.length; return s; }
    }
    return null;
  }
  name(): string | null {
    this.ws();
    let out = '';
    while (this.pos < this.src.length && NAME_CHARS.test(this.src[this.pos]!)) {
      out += this.src[this.pos]!; this.pos++;
    }
    return out === '' ? null : out;
  }
  number(): string | null {
    this.ws();
    const m = /^\d+(\.\d+)?/.exec(this.src.slice(this.pos));
    if (m === null) return null;
    this.pos += m[0].length;
    return m[0];
  }
}

const SORT_KEYS = Object.keys(SORT_WORDS).sort((a, b) => b.length - a.length);
const RELS: Record<string, string> = { '<': 'lt', '≤': 'le', '>': 'gt', '≥': 'ge', '=': 'eq', '≠': 'ne', '∈': 'in', '⊂': 'subset' };

// 终审 I6：语义错误须穿透 declGroup 的回溯 catch——回溯只针对「形状不像声明组」的解析失败
//（如 (a+b)*2 整段试声明组），形状已成立后的语义冲突被吞掉会报成无关的解析错误
class SemanticError extends Error {}

class Parser {
  lx: Lexer;
  local: Record<string, Sort> = {};
  params: ParamDecl[] = [];
  constructor(src: string, public env: Record<string, Sort>) { this.lx = new Lexer(src); }

  sortWord(): Sort | null {
    const w = this.lx.take(...SORT_KEYS);
    return w === null ? null : SORT_WORDS[w]!;
  }
  sortOfName(n: string): Sort | null { return this.local[n] ?? this.env[n] ?? null; }

  /** typedDecl：sortWord '*'? name ('=' term)?——绑定参数当场代入由调用方处理 */
  typedDecl(): { decl: ParamDecl; init?: Term } | null {
    const save = this.lx.pos;
    const sort = this.sortWord();
    if (sort === null) { this.lx.pos = save; return null; }
    const starred = this.lx.take('*') !== null;
    const name = this.lx.name();
    if (name === null) { this.lx.pos = save; return null; }
    // 终审 I6：*name 引用已有变量但排序不符，此前静默降级为 new（同名新变量遮蔽旧变量）——改为报错
    if (starred && this.env[name] !== undefined && this.env[name] !== sort) {
      throw new SemanticError(`变量「${name}」已存在且排序不符（${String(this.env[name])} ≠ ${sort}），如需引用请保持一致排序`);
    }
    if (!starred && (this.local[name] !== undefined || this.env[name] !== undefined)) {
      throw new Error(`形参「${name}」与已有变量重名，如指现有变量请加 *`);
    }
    let kind: ParamDecl['kind'] = starred ? (sort === this.env[name] ? 'ref' : 'new') : 'formal';
    if (starred && this.env[name] !== undefined && sort === this.env[name]) kind = 'ref';
    const decl: ParamDecl = { name, sort, kind };
    let init: Term | undefined;
    if (this.lx.take('=') !== null) {
      init = this.sum();   // 简报笔误订正：简报写 this.term()（Parser 无此方法），项级入口为 sum
      // 控制器裁决：带 =init 恒为具体变量绑定（spec 2.2 注2：*name=expr 的 ref 也须当场代入，
      // 否则 ref 带等号时变量静默不代入、自由残留于公式）
      kind = 'bound';
      decl.kind = kind;
      decl.initTerm = init;
    } else if (kind === 'formal' && this.env[name] !== undefined) {
      throw new Error(`形参「${name}」与已有变量重名，如指现有变量请加 *`);
    }
    this.local[name] = sort;
    this.params.push(decl);
    return { decl, init };
  }

  declGroup(): boolean {
    const save = this.lx.pos;
    if (this.lx.take('(') === null) return false;
    try {
      do {
        const d = this.typedDecl();
        if (d === null) throw new Error('声明组里的类型声明无法解析');
      } while (this.lx.take(',') !== null);
      if (this.lx.take(')') === null) throw new Error('声明组缺右括号');
      return true;
    } catch (e) {
      if (e instanceof SemanticError) throw e;
      this.lx.pos = save; this.params = [];
      void e; return false;
    }
  }

  expr(): Stmt {
    const q = this.lx.peek();
    if (q === '∀' || q === '∃') return this.quantified(q === '∀' ? 'forall' : 'exists');
    return this.implExpr();
  }

  // 终审 I5：⟶ 优先级低于 ∩/∪/∧/∨ 且右结合——「P ∩ Q ⟶ R」是 (P∧Q)⟹R，而非 P∧(Q⟹R)
  implExpr(): Stmt {
    const left = this.andOrExpr();
    if (this.lx.take('⟶') !== null) {
      return { kind: 'implies', antecedent: left, consequent: this.implExpr() };
    }
    return left;
  }

  // 控制器裁决 Q4：∧/∨ 与 ∩/∪ 同级同义——spec 符号表（L84）两者并列，§3.6/§6 公式文本用 ∧（L323 还用 ∨）
  andOrExpr(): Stmt {
    // 连接词右操作数位置的内嵌量词（a∈A ∧ ∀t∈A, …）在此拦截——原 expr 右递归走 expr()，
    // 拆级后本函数承担该位置，保持既有解析行为
    const q = this.lx.peek();
    if (q === '∀' || q === '∃') return this.quantified(q === '∀' ? 'forall' : 'exists');
    let left = this.cmp();
    for (;;) {
      const op = this.lx.take('∩', '∪', '∧', '∨');
      if (op === null) return left;
      left = { kind: op === '∩' || op === '∧' ? 'and' : 'or', parts: [left, this.andOrExpr()] };
    }
  }

  cmp(): Stmt {
    const left = this.sum();
    const rel = this.lx.take(...Object.keys(RELS).sort((a, b) => b.length - a.length));
    if (rel === null) {
      // 简报笔误订正（类型层）：无关系时仅谓词调用原子是合法语句（Task 12 模板 `covered({I},{Iₙ})`），
      // 其余裸项不成语句（spec 公式均有关系/量词/连接词）
      const maybe = left as unknown as { pred?: unknown; args?: unknown };
      if (typeof maybe.pred === 'string' && Array.isArray(maybe.args)) return left as unknown as Stmt;
      throw new Error('公式须为关系原子、谓词原子、量词或逻辑连接式');
    }
    const right = this.relRhs();
    return { kind: 'atom', pred: RELS[rel]!, args: [left, right] };
  }

  /** ∈/⊂ 右侧允许区间与集合名；`(a,b)` 在此按开区间解析 */
  relRhs(): Term {
    this.lx.ws();
    const c = this.lx.peek();
    if (c === '[' || c === '(') {
      const save = this.lx.pos;
      const itv = this.tryInterval();
      if (itv !== null) return itv;
      this.lx.pos = save;
    }
    return this.sum();
  }

  tryInterval(): Term | null {
    const save = this.lx.pos;
    const open = this.lx.take('[', '(');
    if (open === null) return null;
    let lo: Term;
    try { lo = this.sum(); } catch { this.lx.pos = save; return null; }
    if (this.lx.take(',') === null) { this.lx.pos = save; return null; }
    const hi = this.sum();
    const close = this.lx.take(']', ')');
    if (close === null) { this.lx.pos = save; return null; }
    const kind: 'closed' | 'open' | 'leftOpen' | 'rightOpen' =
      open === '[' && close === ']' ? 'closed' : open === '(' && close === ')' ? 'open' : open === '(' ? 'leftOpen' : 'rightOpen';
    return { kind: 'interval', lo, hi, clo: kind };
  }

  sum(): Term {
    let left = this.prod();
    for (;;) {
      const op = this.lx.take('+', '-', '−');
      if (op === null) return left;
      const right = this.prod();
      left = { kind: 'binop', op: op === '+' ? 'plus' : 'minus', left, right: right };
    }
  }

  prod(): Term {
    let left = this.unary();
    for (;;) {
      if (this.lx.take('**') !== null) { left = { kind: 'pow', base: left, exp: this.unary() }; continue; }
      const op = this.lx.take('*', '/', '×', '÷');
      if (op === null) return left;
      const right = this.unary();
      left = { kind: 'binop', op: op === '*' || op === '×' ? 'times' : 'div', left, right };
    }
  }

  unary(): Term {
    if (this.lx.take('-', '−') !== null) {
      const inner = this.unary();
      return inner.kind === 'num' ? { kind: 'num', value: '-' + inner.value } : { kind: 'binop', op: 'minus', left: { kind: 'num', value: '0' }, right: inner };
    }
    return this.primary();
  }

  quantified(quant: 'forall' | 'exists'): Stmt {
    // 简报笔误订正：expr() 只 peek 未消费量词符号，这里必须吃掉 ∀/∃，否则 binder 永远无法解析
    if (this.lx.take(quant === 'forall' ? '∀' : '∃') === null) throw new Error('量词符号缺失');
    const save = this.lx.pos;
    // binder 三形：sortWord+name+cond? | name∈term
    const sort = this.sortWord();
    if (sort !== null) {
      const name = this.lx.name();
      if (name === null) throw new Error('量词后缺变量名');
      if (this.local[name] !== undefined || this.env[name] !== undefined) throw new Error(`量词变量「${name}」与已有变量重名`);
      this.local[name] = sort;
      let cond: Stmt | null = null;
      const rel = this.lx.take(...Object.keys(RELS).filter((k) => k !== '∈' && k !== '⊂').sort((a, b) => b.length - a.length));
      if (rel !== null) cond = { kind: 'atom', pred: RELS[rel]!, args: [this.localVar(name), this.sum()] };
      if (this.lx.take(',') === null) throw new Error('量词后缺逗号');
      const body = this.expr();
      // 界条件（cond）按量词分流（裁决 #20，#12 对 x∈S binder 的同款——入口是带界量词）。此前 ∀/∃ 一律
      // 产 implies：`∃ℝ ε>0, X` 读作「∃ε, ε>0 ⟹ X」，对 ℝ 是恒真式（取 ε=0 前件假）——结构层与任何
      // 真 ∃ 事实不可比，CAD 层 (exists ((ε Real)) (=> (> ε 0) X)) 同样恒真（trQuant 只剥内建数集守卫、
      // 不识别界守卫）。∀ 形：界条件作前件（全称弱化，保持健全，不变）；∃ 形：界条件作合取（存在强化，
      // 防空洞真）——与下方 x∈S binder、audit.ts canonQuant 的 ∃ 分支同款：∃ 绝不能前件化
      const wrapped: Stmt = cond === null ? body   // : Stmt 标注防字面量拓宽（简报笔误订正，沿用）
        : quant === 'forall'
          ? { kind: 'implies', antecedent: cond, consequent: body }
          : { kind: 'and', parts: [cond, body] };
      return { kind: quant, var: name, sort, body: wrapped };
    }
    this.lx.pos = save;
    const name = this.lx.name();
    if (name !== null && this.lx.take('∈') !== null) {
      const setTerm = this.sum();
      const elemSort = setTerm.kind === 'var' ? SET_ELEM_SORT[this.sortOfName(setTerm.name) ?? 'Real'] ?? 'Real' : 'Real';
      if (this.local[name] !== undefined || this.env[name] !== undefined) throw new Error(`量词变量「${name}」与已有变量重名`);
      this.local[name] = elemSort;
      if (this.lx.take(',') === null) throw new Error('量词后缺逗号');
      const body = this.expr();
      // 限制（x∈S）按量词分流（B4，裁决 #12）——此前 ∀/∃ 一律产 implies，`∃t∈A, P` 读作
      // 「∃t, t∈A ⟹ P」对 t∉A 空洞恒真，且与 canonQuant 对 typed `∃ℕ n` 的合取形不可比：
      // ∀ 形：限制作前件（全称弱化，保持健全）；∃ 形：限制作合取（存在强化，防空洞真）
      // （与 audit.ts canonQuant ∃ 分支同款——∃ 绝不能前件化）
      const guard: Stmt = { kind: 'atom', pred: 'in', args: [this.localVar(name), setTerm] };
      const wrapped: Stmt = quant === 'forall'
        ? { kind: 'implies', antecedent: guard, consequent: body }
        : { kind: 'and', parts: [guard, body] };
      return { kind: quant, var: name, sort: elemSort, body: wrapped };
    }
    throw new Error('量词 binder 无法解析');
  }

  localVar(name: string): Term { return { kind: 'var', name, sort: this.local[name] ?? this.env[name] ?? 'Real' }; }

  primary(): Term {
    const c = this.lx.peek();
    if (c === '∀' || c === '∃') throw new Error('量词只能出现在公式层级');
    if (this.lx.take('abs') !== null && this.lx.take('(') !== null) {
      const inner = this.sum();
      if (this.lx.take(')') === null) throw new Error('abs 缺右括号');
      return { kind: 'abs', inner };
    }
    const num = this.lx.number();
    if (num !== null) return { kind: 'num', value: num };
    // 内建数集常量：ℕ/ℚ/ℤ/ℝ 成集合项（`{A}⊂ℕ` 等模板需要；name() 不含这些符号，须在此单独消费——
    // 简报原分支写在 name!==null 内故不可达，此处按同款行为落地）
    const setConst = this.lx.take('ℕ', 'ℚ', 'ℤ', 'ℝ');
    if (setConst !== null) return { kind: 'var', name: setConst, sort: 'RSet' };
    const name = this.lx.name();
    if (name !== null) {
      // 函数名：lim/limsup/liminf/card/subseq 解析为 apply（f 用 const 名占位，排序推断给 Real）
      if (['lim', 'limsup', 'liminf', 'card', 'subseq'].includes(name) && this.lx.take('(') !== null) {
        const inner = this.sum();
        if (this.lx.take(')') === null) throw new Error(`${name} 缺右括号`);
        return { kind: 'apply', f: { kind: 'const', name, sort: 'RSet' }, arg: inner };
      }
      // 谓词调用：未知名 + '(' → v2 谓词原子（如 covered(I, Iₙ)），参数逐项解析
      if (this.sortOfName(name) === null && this.lx.take('(') !== null) {
        const args: Term[] = [this.sum()];
        while (this.lx.take(',') !== null) args.push(this.sum());
        if (this.lx.take(')') === null) throw new Error(`${name} 缺右括号`);
        return { kind: 'atom', pred: name, args } as unknown as Term; // 谓词原子只在 cmp/∈ 位置之外成项——由调用方保证
      }
      if (this.sortOfName(name) === null) {
        // 后继下标约定：Baseₙ₊₁ 按 Baseₙ 的排序放行（名字保持原文；区间列条件需要）
        const base = name.replace(/ₙ₊₁$/, 'ₙ');
        if (base !== name && this.sortOfName(base) !== null) return { kind: 'var', name, sort: this.sortOfName(base)! };
        // 同基名异指标：Xₘ（尾字符为下标字母 ₐ–ₜ）若 Xₙ 在账本 → 以 Xₙ 的排序放行（与 theorems.ts tpl 的
        // SUB_TAIL 残留规则同款：aₘ 与 aₙ 是同族通项、指标不同）。B5（裁决 #13）：Cauchy 条件
        // abs(aₙ-aₘ)<ε 的 aₘ 此前报未知变量。顺序：先试 ₙ₊₁ 再试异指标（ₙ₊₁ 尾字符 ₁ 不在 [ₐ-ₜ]，不冲突）
        const baseSub = name.replace(/[ₐ-ₜ]$/, 'ₙ');
        if (baseSub !== name && this.sortOfName(baseSub) !== null) return { kind: 'var', name, sort: this.sortOfName(baseSub)! };
        throw new Error(`未知变量「${name}」`);
      }
      return this.localVar(name);
    }
    if (c === '(') {
      this.lx.pos++;
      const inner = this.sum();
      if (this.lx.take(')') === null) throw new Error('缺右括号');
      return inner;
    }
    throw new Error(`无法解析的位置：${this.lx.src.slice(this.lx.pos, this.lx.pos + 8) || '末尾'}`);
  }

  formula(): { params: ParamDecl[]; formula: Stmt } {
    this.declGroup();
    let result = this.expr();   // 简报笔误订正：const → let（bound 参数代入会重赋值）
    if (this.lx.peek() !== '') throw new Error(`公式尾部有多余内容：${this.lx.src.slice(this.lx.pos)}`);
    const bound = this.params.filter((p) => p.kind === 'bound' && p.initTerm !== undefined);
    if (bound.length > 0) {
      const m: Record<string, Term> = {};
      for (const b of bound) m[b.name] = b.initTerm!;
      result = substStmt(result, m);
    }
    return { params: this.params, formula: result };
  }
}

// 控制器裁决 Q1：parseTerm 顶层允许裸区间（构造语句 `ints I_n=[0,1/n]` 经 Task 4 走这里）——
// 先试区间，失败原位回退普通项；`(a+b)*2` 这类整段试区间失败后回退，行为与原 sum() 一致。
export function parseTerm(text: string, env: Record<string, Sort>): Parsed<Term> {
  try {
    const p = new Parser(text, env);
    const save = p.lx.pos;
    const t = p.tryInterval() ?? (p.lx.pos = save, p.sum());
    if (p.lx.peek() !== '') return bad(`尾部多余内容：${text.slice(p.lx.pos)}`);
    return ok(t);
  } catch (e) { return bad(e instanceof Error ? e.message : String(e)); }
}

export function parseFormula(text: string, env: Record<string, Sort>): Parsed<{ params: ParamDecl[]; formula: Stmt }> {
  try { return ok(new Parser(text, env).formula()); }
  catch (e) { return bad(e instanceof Error ? e.message : String(e)); }
}
