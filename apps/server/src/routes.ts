// API 路由（计划 Task 18）：无状态检查服务 + 学生视图下发
// v2 路由（计划 Task 3）：命题账本三路由 + LedgerState 形状/白名单校验 + 宿主调用超时兜底
// v2 实验台两路由（计划 ③b Task 4）：GET /api/v2/lab（全定理 cfg）+ POST /api/v2/lab/check
import type { FastifyInstance, FastifyReply } from 'fastify';
import { createChecker, stmtToZh, initLedger, THEOREM_FNS } from '@proof/core';
import type { ProofState, Step, LedgerConfig, LedgerState, LedgerStep } from '@proof/core';
import { chapterDefs, EXERCISES, getExercise, studentView } from '@proof/curriculum-real';
import { listV2Exercises, getV2Exercise } from '@proof/curriculum-real';
import type { CheckerHost } from './checker-host';
import type { Req } from './checker-child';

const checker = createChecker(chapterDefs);

function stateShapeOk(s: unknown): s is ProofState {
  if (typeof s !== 'object' || s === null) return false;
  const st = s as Record<string, unknown>;
  if (!Array.isArray(st.goals) || !Array.isArray(st.assumptions) || !Array.isArray(st.assertions)) return false;
  if (!Array.isArray(st.marks) || !st.marks.every((m) => typeof m === 'number')) return false;
  if (typeof st.vars !== 'object' || st.vars === null) return false;
  if (!Array.isArray(st.allowedTheoremIds) || !st.allowedTheoremIds.every((t) => typeof t === 'string')) return false;
  if (!Array.isArray(st.allowedTemplateIds) || !st.allowedTemplateIds.every((t) => typeof t === 'string')) return false;
  return st.goals.every((g) => typeof g === 'object' && g !== null && typeof (g as { stmt?: unknown }).stmt === 'object');
}

export function registerRoutes(app: FastifyInstance): void {
  app.get('/api/exercises', async () => {
    return EXERCISES.map((e) => ({
      id: e.id,
      title: e.title,
      statementZh: stmtToZh(e.statement, chapterDefs.predicates),
    }));
  });

  app.get('/api/exercises/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const ex = getExercise(id);
    if (ex === undefined) {
      return reply.code(404).send({ error: `题目「${id}」不存在` });
    }
    const cfg = {
      id: ex.id, title: ex.title, statement: ex.statement,
      whitelistTheoremIds: ex.whitelistTheoremIds, templateIds: ex.templateIds,
    };
    return { ...studentView(ex), initialState: checker.initState(cfg) };
  });

  app.post('/api/check', async (req, reply) => {
    const body = req.body as { exerciseId?: unknown; state?: unknown; step?: { templateId?: unknown; slots?: unknown } } | undefined;
    const ex = typeof body?.exerciseId === 'string' ? getExercise(body.exerciseId) : undefined;
    if (ex === undefined) {
      return reply.code(400).send({ error: '未知题目或 exerciseId 缺失' });
    }
    if (!stateShapeOk(body?.state)) {
      return reply.code(400).send({ error: 'state 结构非法' });
    }
    const state = body.state as ProofState;
    // Review Focus #5：state 白名单不得超出题目白名单
    const whitelistOk = state.allowedTheoremIds.every((t) => ex.whitelistTheoremIds.includes(t));
    if (!whitelistOk) {
      return reply.code(400).send({ error: 'state 中含本题白名单之外的定理' });
    }
    // Review Focus #5：句式必须属于本题启用集
    const step = body?.step;
    if (
      typeof step?.templateId !== 'string'
      || typeof step.slots !== 'object' || step.slots === null
      || !ex.templateIds.includes(step.templateId)
    ) {
      return reply.code(400).send({ error: 'step 非法或句式不属于本题' });
    }
    return checker.check(state, step as Step);
  });
}

// ===================== v2：命题账本 API（计划 Task 3） =====================

// T2 审查交接：CheckerHost 无单请求 deadline——子进程僵死（如 Z3 卡死）时 call 永久
// pending，路由层必须自己兜底超时（默认 15s）。已知限制：超时后在飞请求仍占住宿主
// 串行队列，彻底解法需宿主侧支持取消，超出本任务范围。
const DEFAULT_CHECK_TIMEOUT_MS = 15_000;

class CheckerTimeoutError extends Error {}

/** 给无 deadline 的宿主 call 包一层超时（到点 reject CheckerTimeoutError，原 Promise 不取消） */
function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new CheckerTimeoutError(`checker ${ms}ms 内未响应`)), ms);
    p.then(
      (v) => { clearTimeout(t); resolve(v); },
      (e) => { clearTimeout(t); reject(e); },
    );
  });
}

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}

function isStrArray(v: unknown): v is string[] {
  return Array.isArray(v) && v.every((x) => typeof x === 'string');
}

// v2 封闭枚举（core v2/types.ts）：边界处按集合核对，越界即形状非法
const SORTS: ReadonlySet<string> = new Set([
  'Real', 'Nat', 'Seq', 'RSet', 'IntSeq', 'Cover',
  'RealPos', 'Rat', 'RatPos', 'NatPos', 'Int',
  'Intv', 'IntvOpen', 'IntvClosed', 'IntvSeq', 'IntvSeqOpen', 'IntvSeqClosed',
]);
const PROP_COLORS: ReadonlySet<string> = new Set(['gray', 'yellow', 'blue', 'green']);
const PROP_BADGES: ReadonlySet<string> = new Set(['unverified-link', 'cad-verified']);
const PROP_SOURCES: ReadonlySet<string> = new Set([
  'declared', 'translation', 'refutation', 'judgment', 'theorem', 'notice', 'construct',
]);
const PARAM_KINDS: ReadonlySet<string> = new Set(['formal', 'ref', 'bound', 'new']);

/** Stmt/Term 只核对判别字段（kind: string）——深层结构由引擎与审计负责，路由只守边界 */
function stmtShapeOk(v: unknown): boolean {
  return isObj(v) && typeof v.kind === 'string';
}

function branchShapeOk(b: unknown): boolean {
  if (!isObj(b)) return false;
  if (!isStrArray(b.propIds) || typeof b.edgeCount !== 'number') return false;
  if (!isStrArray(b.activated) || !isStrArray(b.newVars)) return false;
  if (!isObj(b.prevVarState) || !Object.values(b.prevVarState).every((x) => typeof x === 'boolean')) return false;
  return true;
}

function cfgShapeOk(c: unknown): boolean {
  if (!isObj(c)) return false;
  const groupsOk = (g: unknown): boolean =>
    Array.isArray(g) && g.every((grp) => Array.isArray(grp) && grp.every(stmtShapeOk));
  if (!groupsOk(c.conditionGroups) || !groupsOk(c.conclusionGroups)) return false;
  return isStrArray(c.allowedTheoremFns);
}

/**
 * LedgerState 边界形状校验（导出供测试）：props/order/edges/vars/branch/
 * refutationTarget/cfg 七字段逐个核对类型；字段缺失（如 branch undefined）即非法。
 * 独立函数而非内联：假 host 的返回值在测试里也要过它。
 */
export function ledgerStateShapeOk(s: unknown): s is LedgerState {
  if (!isObj(s)) return false;
  // props: Record<string, PropEntry>
  if (!isObj(s.props)) return false;
  for (const p of Object.values(s.props)) {
    if (!isObj(p)) return false;
    if (typeof p.id !== 'string') return false;
    if (!Array.isArray(p.params)) return false;
    for (const d of p.params) {
      if (!isObj(d)) return false;
      if (typeof d.name !== 'string' || typeof d.sort !== 'string' || !SORTS.has(d.sort)) return false;
      if (typeof d.kind !== 'string' || !PARAM_KINDS.has(d.kind)) return false;
    }
    if (!stmtShapeOk(p.formula)) return false;
    if (typeof p.color !== 'string' || !PROP_COLORS.has(p.color)) return false;
    if (!(p.badge === null || (typeof p.badge === 'string' && PROP_BADGES.has(p.badge)))) return false;
    if (typeof p.source !== 'string' || !PROP_SOURCES.has(p.source)) return false;
  }
  // order: string[]
  if (!isStrArray(s.order)) return false;
  // edges: RelEdge[]（premises: string[]，conclusion: string）
  if (!Array.isArray(s.edges)) return false;
  for (const e of s.edges) {
    if (!isObj(e) || !isStrArray(e.premises) || typeof e.conclusion !== 'string') return false;
  }
  // vars: Record<string, VarEntry>
  if (!isObj(s.vars)) return false;
  for (const v of Object.values(s.vars)) {
    if (!isObj(v)) return false;
    if (typeof v.name !== 'string' || typeof v.sort !== 'string' || !SORTS.has(v.sort)) return false;
    if (typeof v.active !== 'boolean' || !isStrArray(v.props)) return false;
    if (v.activatedBy !== undefined && typeof v.activatedBy !== 'string') return false;
  }
  // branch: BranchFrame | null（字段必须存在——undefined 视为非法）
  if (s.branch === undefined || !(s.branch === null || branchShapeOk(s.branch))) return false;
  // refutationTarget: string | null
  if (!(s.refutationTarget === null || typeof s.refutationTarget === 'string')) return false;
  // cfg: LedgerConfig
  if (!cfgShapeOk(s.cfg)) return false;
  return true;
}

/** step 只做最小边界核对（kind 判别字段）；深层解析错误由引擎折成 E0 反馈 */
function ledgerStepShapeOk(step: unknown): step is LedgerStep {
  return isObj(step) && typeof step.kind === 'string';
}

/**
 * 宿主调用 + 超时兜底 + 错误→HTTP 映射（/api/v2/check 与 /api/v2/lab/check 共用，Task 4 抽取）：
 * 协议 ok:false → 502（checker 侧故障）；挂起超时 → 504；其余异常 → 502。
 * z3 判定全在子进程内跑（宿主串行队列转发），路由层绝不阻塞事件循环
 */
async function stepViaHost(
  reply: FastifyReply,
  host: CheckerHost,
  msg: Req,
  checkTimeoutMs: number,
): Promise<unknown> {
  try {
    const resp = await withTimeout(host.call(msg), checkTimeoutMs);
    if (!resp.ok) {
      // 协议级失败（引擎异常等）：checker 侧故障，502
      return reply.code(502).send({ error: resp.error });
    }
    return { ok: true, state: resp.state, feedback: resp.feedback, usedPropIds: resp.usedPropIds };
  } catch (e) {
    const detail = e instanceof Error ? e.message : String(e);
    if (e instanceof CheckerTimeoutError) {
      return reply.code(504).send({ error: `checker 服务超时：${detail}` });
    }
    return reply.code(502).send({ error: `checker 服务不可用：${detail}` });
  }
}

// v2 步骤 kind 封闭集（core v2/types.ts LedgerStep 十种）：未知 kind 不能透传给子进程
// ——引擎不识别会折成协议级失败落 502，边界处就该 400（#1）
const STEP_KINDS: ReadonlySet<string> = new Set([
  'decl', 'construct', 'judge', 'translate', 'refute',
  'contradiction', 'notice', 'theoremFn', 'qed', 'abortRefutation',
]);

export interface V2RouteOpts {
  /** 宿主调用超时（默认 15s；测试注入更短值）——/api/v2/check 与 /api/v2/lab/check 共用 */
  checkTimeoutMs?: number;
}

/** v2 路由（题目三路由 + 实验台两路由；host 注入：测试传假 host，生产接 Task 2 createCheckerHost()）；v1 路由不受影响 */
export function registerV2Routes(app: FastifyInstance, host: CheckerHost, opts: V2RouteOpts = {}): void {
  const checkTimeoutMs = opts.checkTimeoutMs ?? DEFAULT_CHECK_TIMEOUT_MS;

  app.get('/api/v2/exercises', async () => {
    return listV2Exercises().map((e) => ({ id: e.id, title: e.title, statementZh: e.statementZh }));
  });

  app.get('/api/v2/exercises/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const ex = getV2Exercise(id);
    if (ex === undefined) {
      return reply.code(404).send({ error: `题目「${id}」不存在` });
    }
    // 初态直接 initLedger(ex.cfg)（不走 initV2Exercise：其未知 id 抛 Error，404 已在上判掉）
    return {
      id: ex.id,
      title: ex.title,
      statementZh: ex.statementZh,
      initialState: initLedger(ex.cfg),
      // 定理 id → 中文名（THEOREM_FNS 注册表查 zhName；未知 id 兜底原样透出）
      allowedTheorems: ex.cfg.allowedTheoremFns.map((fn) => ({ id: fn, zhName: THEOREM_FNS[fn]?.zhName ?? fn })),
    };
  });

  app.post('/api/v2/check', async (req, reply) => {
    const body = req.body as { exerciseId?: unknown; state?: unknown; step?: unknown } | undefined;
    const ex = typeof body?.exerciseId === 'string' ? getV2Exercise(body.exerciseId) : undefined;
    // T1 交接：未知 id 必须在路由层判掉——initV2Exercise/子进程对未知 id 抛 Error 而非 404
    if (ex === undefined) {
      return reply.code(404).send({ error: `题目「${String(body?.exerciseId ?? '')}」不存在` });
    }
    if (!ledgerStateShapeOk(body?.state)) {
      return reply.code(400).send({ error: 'state 结构非法' });
    }
    const state = body.state as LedgerState;
    // Review Focus #3 白名单不变量：state.cfg 可伪造，一律以题库 cfg 为准——
    // state.cfg.allowedTheoremFns ⊆ 题库授权集，越界即 400
    const unauthorized = state.cfg.allowedTheoremFns.filter((fn) => !ex.cfg.allowedTheoremFns.includes(fn));
    if (unauthorized.length > 0) {
      return reply.code(400).send({ error: `state 中含本题白名单之外的定理函数：${unauthorized.join('、')}` });
    }
    // #2 一行硬化：白名单校验只盯 allowedTheoremFns，state.cfg 其余字段（如 conclusionGroups）
    // 仍可伪造——校验通过后一律以题库 cfg 覆写，引擎与审计只信题库数据
    state.cfg = ex.cfg;
    if (!ledgerStepShapeOk(body?.step)) {
      return reply.code(400).send({ error: 'step 结构非法' });
    }
    const step = body.step as LedgerStep;
    // #1：kind 必须属于 LedgerStep 封闭集——未知 kind 透传给子进程会折成协议级失败（502），
    // 在边界处直接 400
    if (!STEP_KINDS.has(step.kind)) {
      return reply.code(400).send({ error: `未知 step 类型：${step.kind}` });
    }
    const msg: Req = { id: String(req.id), op: 'step', state, step };
    return stepViaHost(reply, host, msg, checkTimeoutMs);
  });

  // —— 实验台两路由（计划 ③b Task 4，spec §9：全部定理默认可用、无题目语义）——

  // 全定理开放 cfg：白名单 = THEOREM_FNS 注册表全 id；条件/结论组为空——实验台无证毕目标
  const LAB_CFG: LedgerConfig = {
    conditionGroups: [],
    conclusionGroups: [],
    allowedTheoremFns: Object.keys(THEOREM_FNS),
  };

  app.get('/api/v2/lab', async () => {
    return { cfg: LAB_CFG, initialState: initLedger(LAB_CFG) };
  });

  app.post('/api/v2/lab/check', async (req, reply) => {
    const body = req.body as { state?: unknown; step?: unknown } | undefined;
    if (!ledgerStateShapeOk(body?.state)) {
      return reply.code(400).send({ error: 'state 结构非法' });
    }
    const state = body.state as LedgerState;
    // cfg 硬化（与 /api/v2/check 的题库覆写同哲学）：state.cfg 可伪造，一律以服务端
    // 全定理 lab cfg 覆写——实验台没有可越界的白名单，引擎与审计只信服务端数据
    state.cfg = LAB_CFG;
    if (!ledgerStepShapeOk(body?.step)) {
      return reply.code(400).send({ error: 'step 结构非法' });
    }
    const step = body.step as LedgerStep;
    // kind 封闭集：未知 kind 透传子进程会折成协议级失败（502），边界处直接 400（#1 同源）
    if (!STEP_KINDS.has(step.kind)) {
      return reply.code(400).send({ error: `未知 step 类型：${step.kind}` });
    }
    const msg: Req = { id: String(req.id), op: 'step', state, step };
    return stepViaHost(reply, host, msg, checkTimeoutMs);
  });
}
