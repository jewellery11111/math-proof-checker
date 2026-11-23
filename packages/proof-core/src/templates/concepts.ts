// 本章概念句式（计划 Task 13）：cite_arch / let_range / obtain_sup / let_recursive / take_subsequence / assume_cover
// 谓词 id 用中文名（见 ledger 裁决）；概念绑定（定理 id）来自 ChapterDefs.concepts。
import type { TemplateHandler, TemplateContext } from '../engine';
import type { ProofState } from '../state';
import type { Stmt, Term } from '../types';
import { alphaTermEqual, freeStmtVars, freeTermVars } from '../matcher';
import { fb, mkMsg } from '../feedback';
import { vr, rng, andS, ex, gt, atom } from '../statement';
import { tryParseTerm, checkFreshVars, dupVarFeedback, dischargeWith } from './util';
import { doCite } from './cite';

function alreadyComplete() {
  return { feedback: [fb.error('E0_UNKNOWN_TEMPLATE', mkMsg('E0_PARSE_ERROR', { slot: '-', reason: '证明已完成' }))] };
}

function noConcept(name: string) {
  return { feedback: [fb.error('E0_UNKNOWN_TEMPLATE', `本章未启用句式「${name}」（缺少概念绑定）。`)] };
}

function findExistsFact(
  state: ProofState,
  pred: string,
  argIndex: number,
  targetArg: Term,
): { varName: string; sort: 'Real' | 'Seq' | 'Nat'; body: Stmt } | null {
  for (const f of [...state.assumptions, ...state.assertions]) {
    if (f.stmt.kind !== 'exists') continue;
    const body = f.stmt.body;
    if (body.kind !== 'atom' || body.pred !== pred) continue;
    const arg = body.args[argIndex];
    if (arg !== undefined && alphaTermEqual(arg, targetArg)) {
      return { varName: f.stmt.var, sort: f.stmt.sort as 'Real' | 'Seq' | 'Nat', body };
    }
  }
  return null;
}

function goalMentions(state: ProofState, preds: string[]): boolean {
  const scan = (s: Stmt): boolean => {
    switch (s.kind) {
      case 'atom':
        return preds.includes(s.pred);
      case 'and':
      case 'or':
        return s.parts.some(scan);
      case 'implies':
        return scan(s.antecedent) || scan(s.consequent);
      case 'not':
        return scan(s.inner);
      case 'forall':
      case 'exists':
        return scan(s.body);
    }
  };
  const goal = state.goals[state.goals.length - 1];
  return goal !== undefined && scan(goal.stmt);
}

export const conceptTemplates: TemplateHandler[] = [
  {
    id: 'cite_arch',
    label: '由阿基米德性质',
    zhPattern: '由阿基米德性质，存在 {var} ∈ ℕ 使 {expr} < {var}',
    slotSpecs: [
      { key: 'var', label: '自然数名', kind: 'ident', required: true },
      { key: 'expr', label: '实数', kind: 'term', required: true },
    ],
    check: (ctx, slots) => {
      const archId = ctx.chapter.concepts?.archTheoremId;
      if (archId === undefined) return noConcept('由阿基米德性质');
      const { state } = ctx;
      const varName = (slots.var ?? '').trim();
      if (varName === '') {
        return { feedback: [fb.error('E0_PARSE_ERROR', mkMsg('E0_PARSE_ERROR', { slot: 'var', reason: '变量名为空' }), { slot: 'var' })] };
      }
      if (state.vars[varName] !== undefined) return { feedback: [dupVarFeedback(varName)] };
      const px = tryParseTerm(slots.expr, state, 'expr');
      if (!px.ok) return { feedback: px.feedback };
      const miss = checkFreshVars(freeTermVars(px.value), state, 'expr');
      if (miss) return { feedback: [miss] };
      const claim: Stmt = ex(varName, 'Nat', gt(px.value, vr(varName, 'Nat')));
      return doCiteWithClaim(ctx, archId, [px.value], claim, varName);
    },
  },
  {
    id: 'let_range',
    label: '记取值集合',
    zhPattern: '记 {A} 为 {seq} 的取值集合',
    slotSpecs: [
      { key: 'A', label: '集合名', kind: 'ident', required: true },
      { key: 'seq', label: '数列', kind: 'term', required: true },
    ],
    check: (ctx, slots) => {
      const { state } = ctx;
      const goal = state.goals[state.goals.length - 1];
      if (goal === undefined) return alreadyComplete();
      const name = (slots.A ?? '').trim();
      if (name === '') {
        return { feedback: [fb.error('E0_PARSE_ERROR', mkMsg('E0_PARSE_ERROR', { slot: 'A', reason: '名称为空' }), { slot: 'A' })] };
      }
      if (state.vars[name] !== undefined) return { feedback: [dupVarFeedback(name)] };
      const ps = tryParseTerm(slots.seq, state, 'seq');
      if (!ps.ok) return { feedback: ps.feedback };
      if (ps.value.kind !== 'var' || state.vars[ps.value.name]?.sort !== 'Seq') {
        return { feedback: [fb.error('E1_QUANTIFIER_ORDER', '『记取值集合』需要应用于一个已引入的数列变量。')] };
      }
      const next: ProofState = {
        ...state,
        vars: { ...state.vars, [name]: { name, sort: 'RSet', kind: 'defined', definedAs: rng(ps.value) } },
      };
      return { state: next, feedback: [fb.ok('OK_STEP', `已记 ${name} 为 ${slots.seq} 的取值集合。`)] };
    },
  },
  {
    id: 'obtain_sup',
    label: '设上确界',
    zhPattern: '设 {s} 为 {A} 的上确界',
    slotSpecs: [
      { key: 's', label: '上确界名', kind: 'ident', required: true },
      { key: 'A', label: '集合', kind: 'term', required: true },
    ],
    check: (ctx, slots) => {
      const { state } = ctx;
      const goal = state.goals[state.goals.length - 1];
      if (goal === undefined) return alreadyComplete();
      const name = (slots.s ?? '').trim();
      if (name === '') {
        return { feedback: [fb.error('E0_PARSE_ERROR', mkMsg('E0_PARSE_ERROR', { slot: 's', reason: '名称为空' }), { slot: 's' })] };
      }
      if (state.vars[name] !== undefined) return { feedback: [dupVarFeedback(name)] };
      const pa = tryParseTerm(slots.A, state, 'A');
      if (!pa.ok) return { feedback: pa.feedback };
      const hit = findExistsFact(state, '为上确界', 1, pa.value);
      if (hit === null) {
        return {
          feedback: [fb.error('E3_NOTHING_TO_CONCLUDE', `上下文中没有「${slots.A ?? ''} 的上确界存在」的事实。请先引用确界原理。`)],
        };
      }
      const supStmt = atom('为上确界', vr(name, 'Real'), pa.value);
      const next: ProofState = {
        ...state,
        vars: { ...state.vars, [name]: { name, sort: 'Real', kind: 'assumed' } },
        assumptions: [...state.assumptions, { stmt: supStmt, from: 'obtain_sup' }],
      };
      return { state: next, feedback: [fb.ok('OK_STEP', `已设 ${name} 为上确界。`)] };
    },
  },
  {
    id: 'let_recursive',
    label: '递归定义',
    zhPattern: '递归定义 {var}:{sort}（{init}；{step}）',
    slotSpecs: [
      { key: 'var', label: '名称', kind: 'ident', required: true },
      { key: 'sort', label: '类型', kind: 'sort', required: true },
      { key: 'init', label: '初值', kind: 'expr', required: true },
      { key: 'step', label: '递推', kind: 'expr', required: true },
    ],
    check: (ctx, slots) => {
      const { state } = ctx;
      const goal = state.goals[state.goals.length - 1];
      if (goal === undefined) return alreadyComplete();
      const name = (slots.var ?? '').trim();
      if (name === '') {
        return { feedback: [fb.error('E0_PARSE_ERROR', mkMsg('E0_PARSE_ERROR', { slot: 'var', reason: '名称为空' }), { slot: 'var' })] };
      }
      if (state.vars[name] !== undefined) return { feedback: [dupVarFeedback(name)] };
      const sort = (slots.sort ?? 'Seq').trim();
      const e4 = fb.warn('E4_UNVERIFIED_CONTENT', mkMsg('E4_UNVERIFIED_CONTENT', { given: `递归构造 ${name}（引擎不展开验证递推合法性）` }));
      const next: ProofState = {
        ...state,
        vars: { ...state.vars, [name]: { name, sort: sort as ProofState['vars'][string]['sort'], kind: 'recursive', recNote: `${slots.init ?? ''}；${slots.step ?? ''}` } },
      };
      return { state: next, feedback: [fb.ok('OK_STEP', `已递归定义 ${name}。`), e4] };
    },
  },
  {
    id: 'take_subsequence',
    label: '取子列',
    zhPattern: '从 {seq} 取子列 {sub}',
    slotSpecs: [
      { key: 'seq', label: '原数列', kind: 'term', required: true },
      { key: 'sub', label: '子列名', kind: 'ident', required: true },
    ],
    check: (ctx, slots) => {
      const { state } = ctx;
      const goal = state.goals[state.goals.length - 1];
      if (goal === undefined) return alreadyComplete();
      const name = (slots.sub ?? '').trim();
      if (name === '') {
        return { feedback: [fb.error('E0_PARSE_ERROR', mkMsg('E0_PARSE_ERROR', { slot: 'sub', reason: '名称为空' }), { slot: 'sub' })] };
      }
      if (state.vars[name] !== undefined) return { feedback: [dupVarFeedback(name)] };
      const ps = tryParseTerm(slots.seq, state, 'seq');
      if (!ps.ok) return { feedback: ps.feedback };
      // 事实中找 ∃b, (是子列(b, seq) 且 收敛(b))
      for (const f of [...state.assumptions, ...state.assertions]) {
        if (f.stmt.kind !== 'exists') continue;
        const body = f.stmt.body;
        if (body.kind === 'and' && body.parts.length === 2) {
          const p1 = body.parts[0]!;
          const p2 = body.parts[1]!;
          if (
            p1.kind === 'atom' && p1.pred === '是子列' && p2.kind === 'atom' && p2.pred === '收敛'
            && p1.args[1] !== undefined && alphaTermEqual(p1.args[1], ps.value)
          ) {
            const subStmt = andS(atom('是子列', vr(name, 'Seq'), ps.value), atom('收敛', vr(name, 'Seq')));
            const next: ProofState = {
              ...state,
              vars: { ...state.vars, [name]: { name, sort: 'Seq', kind: 'assumed' } },
              assumptions: [...state.assumptions, { stmt: subStmt, from: 'take_subsequence' }],
            };
            return { state: next, feedback: [fb.ok('OK_STEP', `已取得子列 ${name}（是 ${slots.seq} 的子列且收敛）。`)] };
          }
        }
      }
      return {
        feedback: [fb.error('E3_NOTHING_TO_CONCLUDE', `上下文中没有「${slots.seq ?? ''} 存在收敛子列」的事实。请先引用致密性定理。`)],
      };
    },
  },
  {
    id: 'assume_cover',
    label: '设开覆盖',
    zhPattern: '设 {U} 为 {S} 的开覆盖',
    slotSpecs: [
      { key: 'U', label: '覆盖名', kind: 'ident', required: true },
      { key: 'S', label: '被覆盖集合', kind: 'term', required: true },
    ],
    check: (ctx, slots) => {
      const { state } = ctx;
      const goal = state.goals[state.goals.length - 1];
      if (goal === undefined) return alreadyComplete();
      const name = (slots.U ?? '').trim();
      if (name === '') {
        return { feedback: [fb.error('E0_PARSE_ERROR', mkMsg('E0_PARSE_ERROR', { slot: 'U', reason: '名称为空' }), { slot: 'U' })] };
      }
      if (state.vars[name] !== undefined) return { feedback: [dupVarFeedback(name)] };
      const ps = tryParseTerm(slots.S, state, 'S');
      if (!ps.ok) return { feedback: ps.feedback };
      const miss = checkFreshVars(freeTermVars(ps.value), state, 'S');
      if (miss) return { feedback: [miss] };
      const feedback = [fb.ok('OK_STEP', `已设 ${name} 为开覆盖。`)];
      if (!goalMentions(state, ['是开覆盖', '有有限子覆盖'])) {
        feedback.push(fb.warn('W_REDUNDANT', mkMsg('W_REDUNDANT', { reason: '当前目标似乎不涉及覆盖，确认是否需要设开覆盖。' })));
      }
      const next: ProofState = {
        ...state,
        vars: { ...state.vars, [name]: { name, sort: 'Cover', kind: 'assumed' } },
        assumptions: [...state.assumptions, { stmt: atom('是开覆盖', vr(name, 'Cover'), ps.value), from: 'assume_cover' }],
      };
      return { state: next, feedback };
    },
  },
];

/** cite_arch 用：claim 已构造好，跳过文本解析 */
function doCiteWithClaim(
  ctx: TemplateContext,
  thmId: string,
  args: Term[],
  claim: Stmt,
  _boundVar: string,
): { state?: ProofState; feedback: ReturnType<typeof fb.ok>[] | ReturnType<typeof fb.error>[] } {
  // 先确保目标/断言可写：直接复用 doCite 的文本通路会重新解析，因此这里内联其结论匹配
  const viaText = doCite(ctx, thmId, args.map((t) => serializeTerm(t)), serializeStmt(claim));
  return viaText;
}

// —— 最小文本序列化（供 doCite 文本通路；只覆盖本模板可产出的形态） ——
function serializeTerm(t: Term): string {
  switch (t.kind) {
    case 'var':
      return t.name;
    case 'num':
      return t.value;
    case 'const':
      return t.name;
    case 'apply':
      return `${serializeTerm(t.f)}_{${serializeTerm(t.arg)}}`;
    case 'binop':
      return `(${serializeTerm(t.left)}${t.op === 'plus' ? '+' : t.op === 'minus' ? '−' : t.op === 'times' ? '*' : '/'}${serializeTerm(t.right)})`;
    case 'pow':
      return `${serializeTerm(t.base)}**${serializeTerm(t.exp)}`;
    case 'abs':
      return `|${serializeTerm(t.inner)}|`;
    case 'interval':
      return `[${serializeTerm(t.lo)}, ${serializeTerm(t.hi)}]`;
    case 'rangeOf':
      return `${serializeTerm(t.seq)} 的取值集合`;
    case 'setComp':
      return `{${t.v.name}:${t.v.sort} | 不可序列化}`;
  }
}

function serializeStmt(s: Stmt): string {
  switch (s.kind) {
    case 'atom':
      return `${s.pred}(${s.args.map(serializeTerm).join(', ')})`;
    case 'and':
      return s.parts.map(serializeStmt).join(' 且 ');
    case 'or':
      return s.parts.map(serializeStmt).join(' 或 ');
    case 'not':
      return `非(${serializeStmt(s.inner)})`;
    case 'implies':
      return `${serializeStmt(s.antecedent)} → ${serializeStmt(s.consequent)}`;
    case 'forall':
      return `∀${s.var}:${s.sort}, ${serializeStmt(s.body)}`;
    case 'exists':
      return `∃${s.var}:${s.sort}, ${serializeStmt(s.body)}`;
  }
}

void dischargeWith;
