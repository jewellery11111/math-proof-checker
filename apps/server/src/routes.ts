// API 路由（计划 Task 18）：无状态检查服务 + 学生视图下发
import type { FastifyInstance } from 'fastify';
import { createChecker, stmtToZh } from '@proof/core';
import type { ProofState, Step } from '@proof/core';
import { chapterDefs, EXERCISES, getExercise, studentView } from '@proof/curriculum-real';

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
