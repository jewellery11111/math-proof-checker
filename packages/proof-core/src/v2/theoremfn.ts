// 定理函数（spec §3.5/§6.0 前提关）：白名单 → 参数 → 前提 → 产出；输出继承条件命题颜色
import type { ErrorCode } from '../feedback';
import { fb } from '../feedback';
import { v2Msg } from './messages';
import type { LedgerState, PropColor } from './types';
import { assertedForm } from './types';
// 简报笔误订正（同 decl.ts）：Sort/Stmt 未被 v2/types 再导出，须从源模块 '../types' 引入
import type { Sort, Stmt } from '../types';
import { declareVar, declareProp, recordEdge, setColor } from './ledger';
import { matchEstablished, establishedFacts, termKey, canonQuant, seqNonemptyMatch, relaxVariants, type EstablishedFact } from './audit';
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

/**
 * 一条条件的全部可接受写法（裁决 #15）：内层 OR 的各模板（B3 数列双形：指标形 / 成员形）各自 canon 后
 * 经 relaxVariants 做 ≤/≥ 正位置逐原子严格化（B2），取并集去重（JSON 键——变体是纯数据 AST，
 * 同一管线产出的键序稳定）。任一写法被承载即该条件成立。
 */
function conditionVariants(orTemplates: Stmt[]): Stmt[] {
  const out: Stmt[] = [];
  const seen = new Set<string>();
  for (const tplStmt of orTemplates) {
    for (const v of relaxVariants(canonQuant(tplStmt))) {
      const key = JSON.stringify(v);
      if (!seen.has(key)) {
        seen.add(key);
        out.push(v);
      }
    }
  }
  return out;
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
  // ③ 前提关（2026-12-02 裁决：灰前提方案扩展到定理函数，对齐判断语句第三轮裁决 #2）：
  // 每条条件模板只在**所给命题池**中找匹配（缺哪条报哪条），池**不再滤灰**——实验台里 lem
  // 声明的灰命题可直接引用。简报订正：简报代码把全账本 establishedFacts 混入匹配池——已确立
  // 但未引用的命题也能顶替条件，前提关形同虚设（用例 ③「少给一条」钉死"所给命题池"语义）
  // 条件变体（裁决 #15）：conditions 为 Stmt[][]——外层 AND 逐条须成立，内层 OR 是同一条件的多种
  // 数学等价写法（B3 数列双形：指标形 `∃M, ∀ℕ n, aₙ≤M` / 成员形 `∃M, ∀t, t∈aₙ ⟶ t≤M`）；每种写法
  // 再经 relaxVariants 做 ≤/≥ 正位置逐原子严格化（B2：学生的 `aₙ<M` 是更强前提，逐原子 2^k 变体）。
  // 全部写法取并集去重后任一被承载即该条件成立；颜色归属规则不变——承载者＝能独立承载任一写法的池成员
  const condGroups = buildConditions(def, subs);
  const pool = premiseIds.map((pid) => ({ pid, pp: st.props[pid] }));
  for (const { pid, pp } of pool) {
    if (pp === undefined) return err('E5_UNKNOWN_PROP', { id: pid });
  }
  const poolFacts = pool
    .map(({ pp }) => ({ propId: pp!.id, stmt: canonQuant(assertedForm(pp!)) }));
  const matchedColors: PropColor[] = [];
  for (let i = 0; i < condGroups.length; i++) {
    const variants = conditionVariants(condGroups[i]!);
    const carriedBy = (facts: EstablishedFact[]): boolean =>
      variants.some((v) => matchEstablished(v, facts, st) !== null);
    // 背景规则 seq_nonempty（2026-12-03 裁决 #9）：数列对象默认非空——∃t, t∈A（A 为 Seq
    // 账本变量）结构满足，无须所给命题。自然语言证明不对这类平凡存在性作证明。
    const structural = variants.some((v) => seqNonemptyMatch(v, st) !== null);
    const carried = carriedBy(poolFacts);
    if (!carried && !structural) {
      return err('E2_PRECONDITION_MISSING', { thm: def.zhName, missing: `第 ${i + 1} 条条件命题未在所给前提中给出` });
    }
    // 颜色归属（fix round 1 + 灰前提放开）：一条条件可由多条所给命题承载——逐条收集能独立
    // 承载本条件的池成员颜色，取最高（蓝>绿>黄>灰）。灰+非灰混合承载时非灰者独立成立该条件，
    // 冗余灰不拖累；**全部承载者皆灰 → 该条件记灰**（含灰支不染色，颜色只从全部确立的前提流出）。
    const carriers = pool
      .filter(({ pp }) => carriedBy([{ propId: pp!.id, stmt: canonQuant(assertedForm(pp!)) }]))
      .map(({ pp }) => pp!.color);
    if (carriers.length > 0) {
      matchedColors.push(inheritedColor(carriers));
      continue;
    }
    // 无单独承载者（条件靠多条命题拼合才成立）：全体池成员皆为承载——池内含灰 → 记灰，
    // 否则取全体最高色（保守记强色）。结构满足且池内无人承载（纯背景规则放行）→ 不计色：
    // 它没有承重前提，不得借它染色也不得因它拖累
    if (structural && !carried) continue;
    matchedColors.push(
      pool.some(({ pp }) => pp!.color === 'gray')
        ? 'gray'
        : inheritedColor(pool.map(({ pp }) => pp!.color)),
    );
  }
  // ④ 产出
  if (def.outputs === undefined || def.outSort === null) return err('E2_FN_ARG_BAD', { thm: def.zhName, reason: '该定理为判定型，请使用判定型句式' });
  if (st.vars[outVar] !== undefined || st.props[outVar] !== undefined) return err('E1_DUP_VAR', { name: outVar });
  const built = buildOutputs(def, subs, outVar);
  let out = declareVar(st, { name: outVar, sort: def.outSort, active: true, props: [] });
  // 含灰支不染色（对齐裁决 #2）：任一条件仅由灰承载 → 输出性质命题保持原色灰；
  // 全部承载者非灰 → 按原继承规则取最高色（无条件定理记绿，arc 即此用法）。
  // 注意：matchedColors 为空的绿兜底仅"无条件定理"可达——注册表内每个函数型定理都至少有
  // 一条非结构形状条件；若未来注册"唯一条件可被 seq_nonempty 结构满足"的定理，零前提即染绿，
  // 违背"颜色只从全部确立的前提流出"——届时应在此改为显式拒绝而非绿兜底
  const hasGraySupport = matchedColors.includes('gray');
  const color: PropColor = hasGraySupport ? 'gray' : inheritedColor(matchedColors.length > 0 ? matchedColors : ['green']);
  for (const p of built.props) {
    const id = `${outVar}.${p.key}`;
    out = declareProp(out, { id, owner: outVar, params: [], formula: p.formula, color, badge: null, source: 'theorem' });
  }
  const propsText = built.props.map((p) => `${outVar}.${p.key}`).join('、');
  const dyeText = hasGraySupport
    ? `性质命题 ${propsText} 保持灰色（所给前提含灰支，不染色）`
    : `性质命题 ${propsText} 染为 ${color}`;
  return { state: out, feedback: [fb.ok('OK_STEP', `「${def.zhName}」已用于 ${outVar}；${dyeText}。`)], ok: true };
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
  // 灰前提放开（2026-12-02 裁决，对齐判断语句裁决 #2）：灰命题可作判定型前提——匹配照做、
  // 边计入；染色取 inheritedColor([灰, 结论原色]) = 结论原色，天然「含灰支不染色」且不降级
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
    // 前提侧放宽（裁决 #15 B2）：学生对前提写更强的严格形式（正位置 ≤→<、≥→> 的任一子集）亦成立——
    // 严格变体 ⟹ 模板，链保持健全。结论侧锚定 cp **不放宽**（定理只给 ≤ 版，「≤有界 ⟹ <有界」要换
    // M+1，是真实推理；双向定理反向尝试时两模板对调，原前提模板落到结论侧同样不放宽）
    if (!relaxVariants(canonQuant(premiseTpl)).some((v) => matchEstablished(v, facts, st) !== null)) {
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
    // 灰前提时结论保持原色（不染色），反馈如实区分「染色」与「保持」
    const dyeText = pp.color === 'gray'
      ? `前提含灰支不染色，「${conclusionId}」保持 ${color}`
      : `「${conclusionId}」染为 ${color}`;
    return { state: out, feedback: [fb.ok('OK_STEP', `「${def.zhName}」成立：${premiseId} ⟹ ${conclusionId}，${dyeText}。`)], ok: true };
  };
  const fwd = tryOnce(judged.premise(subs), judged.conclusion(subs));
  if (fwd !== null && fwd.ok) return fwd;
  if (judged.bidirectional === true) {
    const rev = tryOnce(judged.conclusion(subs), judged.premise(subs));
    if (rev !== null && rev.ok) return rev;
  }
  return fwd ?? err('E2_PRECONDITION_MISSING', { thm: def.zhName, missing: '前提/结论均不匹配' });
}
