// server 集成测试（计划 Task 18；Review Focus #5 钉在此处）
import { describe, it, expect, beforeAll } from 'vitest';
import { buildServer } from '../src/index';
import type { FastifyInstance } from 'fastify';

let app: FastifyInstance;

beforeAll(async () => {
  app = await buildServer({ webDist: null });
});

const E9 = 'app-sup-unique';

const blankState = () => ({
  goals: [], vars: {}, assumptions: [], assertions: [], marks: [],
  allowedTheoremIds: [], allowedTemplateIds: [],
});

describe('GET /api/exercises', () => {
  it('返回 11 题列表且不含参考证明', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/exercises' });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { id: string; title: string; statementZh: string }[];
    expect(body).toHaveLength(11);
    expect(body[0]).toHaveProperty('statementZh');
    expect(JSON.stringify(body)).not.toContain('referenceSteps');
  });
});

describe('GET /api/exercises/:id', () => {
  it('返回学生视图 + 初始状态（无教师数据）', async () => {
    const res = await app.inject({ method: 'GET', url: `/api/exercises/${E9}` });
    expect(res.statusCode).toBe(200);
    const body = res.json() as Record<string, unknown>;
    expect(body.id).toBe(E9);
    expect((body.templates as unknown[]).length).toBeGreaterThan(0);
    expect(body.initialState).toBeDefined();
    expect(JSON.stringify(body)).not.toContain('referenceSteps');
    expect(JSON.stringify(body)).not.toContain('mistakes');
  });
  it('未知 id → 404', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/exercises/nope' });
    expect(res.statusCode).toBe(404);
  });
});

describe('POST /api/check', () => {
  it('合法步骤 → 200 CheckResult', async () => {
    const detail = await app.inject({ method: 'GET', url: `/api/exercises/${E9}` });
    const state = (detail.json() as { initialState: object }).initialState;
    const res = await app.inject({
      method: 'POST', url: '/api/check',
      payload: { exerciseId: E9, state, step: { templateId: 'take_any', slots: { var: 'A', sort: 'RSet' } } },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { ok: boolean; feedback: { code: string }[] };
    expect(body.ok).toBe(true);
    expect(body.feedback.length).toBeGreaterThan(0);
  });

  it('未知 exerciseId → 400', async () => {
    const res = await app.inject({
      method: 'POST', url: '/api/check',
      payload: { exerciseId: 'nope', state: blankState(), step: { templateId: 'take_any', slots: {} } },
    });
    expect(res.statusCode).toBe(400);
  });

  it('state 白名单含白名单外定理 → 400（Review Focus #5）', async () => {
    const state = { ...blankState(), allowedTheoremIds: ['cauchy_criterion'] };
    const res = await app.inject({
      method: 'POST', url: '/api/check',
      payload: { exerciseId: E9, state, step: { templateId: 'take_any', slots: { var: 'A', sort: 'RSet' } } },
    });
    expect(res.statusCode).toBe(400);
  });

  it('state 结构非法 → 400', async () => {
    const res = await app.inject({
      method: 'POST', url: '/api/check',
      payload: { exerciseId: E9, state: { goals: 'not-an-array' }, step: { templateId: 'take_any', slots: {} } },
    });
    expect(res.statusCode).toBe(400);
  });

  it('templateId 不属于本题启用集 → 400', async () => {
    const res = await app.inject({
      method: 'POST', url: '/api/check',
      payload: { exerciseId: E9, state: blankState(), step: { templateId: 'cite_arch', slots: {} } },
    });
    expect(res.statusCode).toBe(400);
  });
});
