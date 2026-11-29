// 定理函数（spec §3.5/§6.0 前提关）：白名单 → 参数 → 前提 → 产出；输出继承条件命题颜色
import type { ErrorCode } from '../feedback';
import { fb } from '../feedback';
import { v2Msg } from './messages';
import type { LedgerState, PropColor } from './types';
import { assertedForm } from './types';
// 简报笔误订正（同 decl.ts）：Sort/Stmt 未被 v2/types 再导出，须从源模块 '../types' 引入
import type { Sort, Stmt } from '../types';
import { declareVar, declareProp, recordEdge, setColor } from './ledger';
import { matchEstablished, establishedFacts, termKey, canonQuant } from './audit';
import { THEOREM_FNS, THEOREM_ZH, buildConditions, buildOutputs, type Subs } from './theorems';
import { parseFnArg } from './statements';
// 简报笔误订正：SET_ELEM_SORT 在本处理器无用（排序关只比较排序名），不引入
import { parseTerm } from './parse';
import type { HandlerResult } from './decl';
import { inferSortV2 } from './decl';
import type { SemanticAuditor } from './auditor';

function err(code: ErrorCode, vars: Record<string, string>): HandlerResult {
  return { state: null, feedback: [fb.error(code, v2Msg(code, vars))], ok: false };
}
const COLOR_RANK: Record<PropColor, number> = { gray: 0, yellow: 1, green: 2, blue: 3 };

// 内建数集常量（parse.ts 同款 ℕ/ℚ/ℤ/ℝ → RSet）：它们不是账本变量，inferSortV2 查 vars 查不到，
// 以 local env 注入后 `set ℕ` 这类参数才能过排序关（简报订正⑤）
const BUILTIN_SET_SORTS: Record<string, Sort> = { ℕ: 'RSet', ℚ: 'Rat', ℤ: 'Int', ℝ: 'RSet' };

function envOf(st: LedgerState): Record<string, Sort> {
  const env: Record<string, Sort> = Object.fromEntries(Object.values(st.vars).map((v) => [v.name, v.sort]));
  return env;
}

function inheritedColor(colors: PropColor[]): PropColor {
  return colors.reduce((a, b) => (COLOR_RANK[b] > COLOR_RANK[a] ? b : a), 'gray' as PropColor);
}

export function applyTheoremFn(
  st: LedgerState, _auditor: SemanticAuditor,
  fnId: string, argTexts: string[], outVar: string, premiseIds: string[],
): HandlerResult {
  const def = THEOREM_FNS[THEOREM_ZH[fnId] ?? fnId];
  if (def === undefined) return err('E0_UNKNOWN_TEMPLATE', { id: fnId });
  // ① 白名单
  if (!st.cfg.allowedTheoremFns.includes(def.id)) {
    return err('E2_THEOREM_NOT_ALLOWED', { allowed: st.cfg.allowedTheoremFns.join('、'), thm: def.zhName });
  }
  // ② 参数
  if (argTexts.length !== def.argSpecs.length) {
    return err('E2_FN_ARG_BAD', { thm: def.zhName, reason: `需要 ${def.argSpecs.length} 个参数，给了 ${argTexts.length} 个` });
  }
  const env = envOf(st);
  const subs: Subs = {};
  for (let i = 0; i < argTexts.length; i++) {
    const spec = def.argSpecs[i]!;
    const fa2 = parseFnArg(argTexts[i]!, env);
    if (!fa2.ok) return err('E2_FN_ARG_BAD', { thm: def.zhName, reason: fa2.reason });
    const tv = parseTerm(fa2.value.termText, env);
    if (!tv.ok) return err('E2_FN_ARG_BAD', { thm: def.zhName, reason: tv.reason });
    // 排序关：inferSortV2 对数值位置按元素解释（seq/ints 族变量 → Real，spec §3.2），而定理参数取的是
    // 序列/集合对象本身——纯变量参数若其账本排序被 argSpec 接受则优先按账本排序（sup 的 SET_SORTS
    // 含 Seq、wei/mono_bounded 的 aₙ 即此用法）；ℕ/ℝ 等内建数集常量经 BUILTIN_SET_SORTS 补查
    const ledgerSort = tv.value.kind === 'var' ? st.vars[tv.value.name]?.sort : undefined;
    const got = ledgerSort !== undefined && spec.sorts.includes(ledgerSort)
      ? ledgerSort
      : inferSortV2(st, BUILTIN_SET_SORTS, tv.value);
    if (got === null || !spec.sorts.includes(got)) {
      return err('E2_FN_ARG_BAD', { thm: def.zhName, reason: `参数 ${spec.label} 排序不符（需要 ${spec.sorts.join('/')}，得到 ${String(got)}）` });
    }
    subs[spec.label] = { text: termKey(tv.value), sort: got };
  }
  // ③ 前提关：每条条件模板只在**所给命题池**（非灰）中找匹配（缺哪条报哪条）。
  // 简报订正：简报代码把全账本 establishedFacts 混入匹配池——已确立但未引用的命题也能顶替
  // 条件，前提关形同虚设（用例 ③「少给一条」钉死"所给命题池"语义，与本函数注释一致）
  const condStmts = buildConditions(def, subs);
  const pool = premiseIds.map((pid) => ({ pid, pp: st.props[pid] }));
  for (const { pid, pp } of pool) {
    if (pp === undefined) return err('E5_UNKNOWN_PROP', { id: pid });
  }
  const poolFacts = pool
    .filter(({ pp }) => pp !== undefined && pp.color !== 'gray')
    .map(({ pp }) => ({ propId: pp!.id, stmt: canonQuant(assertedForm(pp!)) }));
  const nonGrayColors = pool
    .filter(({ pp }) => pp !== undefined && pp.color !== 'gray')
    .map(({ pp }) => pp!.color);
  const matchedColors: PropColor[] = [];
  for (let i = 0; i < condStmts.length; i++) {
    const cond = canonQuant(condStmts[i]!);
    if (matchEstablished(cond, poolFacts, st) === null) {
      return err('E2_PRECONDITION_MISSING', { thm: def.zhName, missing: `第 ${i + 1} 条条件命题未在所给命题中确立` });
    }
    // 颜色归属（fix round 1，审查 Important）：一条条件可由多条所给命题承载，按引用顺序取首个
    // 非灰命中会把蓝承载的条件记成排在前面的黄（['N1','U'] 顺序下有上界实由蓝承载）——逐条收集
    // 能独立承载本条件的非灰池成员颜色，取最高（蓝>绿>黄）；条件靠多条命题拼合才成立时无单独
    // 承载者，退而取全体非灰所给命题的最高色（保守记强色）
    const carriers = pool
      .filter(({ pp }) => pp !== undefined && pp.color !== 'gray' &&
        matchEstablished(cond, [{ propId: pp.id, stmt: canonQuant(assertedForm(pp)) }], st) !== null)
      .map(({ pp }) => pp!.color);
    matchedColors.push(inheritedColor(carriers.length > 0 ? carriers : nonGrayColors));
  }
  // ④ 产出
  if (def.outputs === undefined || def.outSort === null) return err('E2_FN_ARG_BAD', { thm: def.zhName, reason: '该定理为判定型，请使用判定型句式' });
  if (st.vars[outVar] !== undefined || st.props[outVar] !== undefined) return err('E1_DUP_VAR', { name: outVar });
  const built = buildOutputs(def, subs, outVar);
  let out = declareVar(st, { name: outVar, sort: def.outSort, active: true, props: [] });
  const color = inheritedColor(matchedColors.length > 0 ? matchedColors : ['green']);
  for (const p of built.props) {
    const id = `${outVar}.${p.key}`;
    out = declareProp(out, { id, owner: outVar, params: [], formula: p.formula, color, badge: null, source: 'theorem' });
  }
  return { state: out, feedback: [fb.ok('OK_STEP', `「${def.zhName}」已用于 ${outVar}；性质命题 ${built.props.map((p) => `${outVar}.${p.key}`).join('、')} 染为 ${color}。`)], ok: true };
}

export function applyJudgedFn(
  st: LedgerState, _auditor: SemanticAuditor,
  fnId: string, conclusionId: string, premiseId: string, argTexts: string[] = [],
): HandlerResult {
  const def = THEOREM_FNS[THEOREM_ZH[fnId] ?? fnId];
  if (def === undefined) return err('E0_UNKNOWN_TEMPLATE', { id: fnId });
  // ① 白名单
  if (!st.cfg.allowedTheoremFns.includes(def.id)) {
    return err('E2_THEOREM_NOT_ALLOWED', { allowed: st.cfg.allowedTheoremFns.join('、'), thm: def.zhName });
  }
  const judged = def.judged;
  if (judged === undefined) return err('E2_FN_ARG_BAD', { thm: def.zhName, reason: '该定理不是判定型' });
  const pp = st.props[premiseId];
  const cp = st.props[conclusionId];
  if (pp === undefined) return err('E5_UNKNOWN_PROP', { id: premiseId });
  if (cp === undefined) return err('E5_UNKNOWN_PROP', { id: conclusionId });
  if (pp.color === 'gray') return err('E2_PRECONDITION_MISSING', { thm: def.zhName, missing: `前提命题「${premiseId}」尚未确立（灰）` });
  // ② 参数（判定型定理也可带参，如 finite_cover 的 I/Iₙ）
  const env: Record<string, Sort> = Object.fromEntries(Object.values(st.vars).map((v) => [v.name, v.sort]));
  const subs: Subs = {};
  for (let i = 0; i < def.argSpecs.length; i++) {
    const spec = def.argSpecs[i]!;
    const tv = parseTerm(argTexts[i] ?? spec.label, env);
    if (!tv.ok) return err('E2_FN_ARG_BAD', { thm: def.zhName, reason: tv.reason });
    const got = inferSortV2(st, BUILTIN_SET_SORTS, tv.value) ?? spec.sorts[0]!;
    subs[spec.label] = { text: termKey(tv.value), sort: got };
  }
  const facts = establishedFacts(st).map((f) => ({ ...f, stmt: canonQuant(f.stmt) }));
  facts.push({ propId: premiseId, stmt: canonQuant(assertedForm(pp)) });
  facts.push({ propId: conclusionId, stmt: canonQuant(assertedForm(cp)) });
  // 终审 I2：结论侧模板只与结论命题 cp 自身的断言闭包比对（锚定 cp），不得被前提/上下文事实顶替；
  // 前提侧模板仍与 pp + 上下文 facts 比对。双向反转时同理（tryOnce 内两行各司其职）。
  const cpFact = [{ propId: conclusionId, stmt: canonQuant(assertedForm(cp)) }];
  const tryOnce = (premiseTpl: Stmt, conclusionTpl: Stmt): HandlerResult | null => {
    if (matchEstablished(canonQuant(premiseTpl), facts, st) === null) {
      return err('E2_PRECONDITION_MISSING', { thm: def.zhName, missing: '前提侧命题与定理条件不一致' });
    }
    if (matchEstablished(canonQuant(conclusionTpl), cpFact, st) === null) {
      return err('E2_PRECONDITION_MISSING', { thm: def.zhName, missing: '结论侧命题与定理结论不一致' });
    }
    // 输出继承条件命题颜色（裁决一.3）+ 记边；控制器裁决「只升级不降级」：对已绿结论再次判定
    // 不得降色（黄前提不得把已绿结论染回黄）——取继承色与现色中优先级高者
    const color = inheritedColor([pp.color, cp.color]);
    let out = setColor(st, conclusionId, color);
    out = recordEdge(out, { premises: [premiseId], conclusion: conclusionId });
    return { state: out, feedback: [fb.ok('OK_STEP', `「${def.zhName}」成立：${premiseId} ⟹ ${conclusionId}，「${conclusionId}」染为 ${color}。`)], ok: true };
  };
  const fwd = tryOnce(judged.premise(subs), judged.conclusion(subs));
  if (fwd !== null && fwd.ok) return fwd;
  if (judged.bidirectional === true) {
    const rev = tryOnce(judged.conclusion(subs), judged.premise(subs));
    if (rev !== null && rev.ok) return rev;
  }
  return fwd ?? err('E2_PRECONDITION_MISSING', { thm: def.zhName, missing: '前提/结论均不匹配' });
}
