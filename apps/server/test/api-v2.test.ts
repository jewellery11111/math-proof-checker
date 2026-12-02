// v2 API 路由测试（计划 Task 3；Review Focus #3 白名单不变量钉在此处）
import { describe, it, expect } from 'vitest';
import { buildApp, makeFakeHost } from './app-v2-test-utils';
import type { LedgerState } from '@proof/core';

const E1 = 'arch-from-sup'; // 题库授权 allowedTheoremFns: ['sup']

/** 经 v2 详情路由取引擎产出的合法初态（与生产路径同源，必过 ledgerStateShapeOk） */
async function initialStateOf(id: string): Promise<LedgerState> {
  const res = await buildApp().inject({ method: 'GET', url: `/api/v2/exercises/${id}` });
  expect(res.statusCode).toBe(200);
  return (res.json() as { initialState: LedgerState }).initialState;
}

describe('GET /api/v2/exercises', () => {
  it('列三道占位题（id/title/statementZh，无教师数据）', async () => {
    const res = await buildApp().inject({ method: 'GET', url: '/api/v2/exercises' });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { id: string; title: string; statementZh: string }[];
    expect(body).toHaveLength(3);
    expect(body.every((e) => typeof e.id === 'string' && e.title !== '' && e.statementZh !== '')).toBe(true);
    expect(JSON.stringify(body)).not.toContain('referenceSteps');
    expect(JSON.stringify(body)).not.toContain('cfg');
  });
});

describe('GET /api/v2/exercises/:id', () => {
  it('返回 initialState 与可用定理中文名', async () => {
    const res = await buildApp().inject({ method: 'GET', url: `/api/v2/exercises/${E1}` });
    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      id: string; title: string; statementZh: string;
      initialState: LedgerState; allowedTheorems: { id: string; zhName: string }[];
    };
    expect(body.id).toBe(E1);
    expect(body.statementZh).toContain('自然数');
    // 初态为引擎 initLedger 产物：全字段账本 + 题库 cfg
    expect(body.initialState.order).toEqual([]);
    expect(body.initialState.branch).toBeNull();
    expect(body.initialState.cfg.allowedTheoremFns).toEqual(['sup']);
    // 定理 id → 中文名映射（THEOREM_FNS 注册表）
    expect(body.allowedTheorems).toEqual([{ id: 'sup', zhName: '确界原理（上）' }]);
  });

  it('未知 id → 404', async () => {
    const res = await buildApp().inject({ method: 'GET', url: '/api/v2/exercises/nope' });
    expect(res.statusCode).toBe(404);
  });
});

describe('POST /api/v2/check', () => {
  it('转发宿主结果：feedback 透传、被拒步骤原样带回', async () => {
    const host = makeFakeHost();
    const app = buildApp(host);
    const state = await initialStateOf(E1);
    const res = await app.inject({
      method: 'POST', url: '/api/v2/check',
      payload: { exerciseId: E1, state, step: { kind: 'decl', text: 'lem T = (ℝ x) x<x' } },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { ok: boolean; state: LedgerState; feedback: { code: string }[] };
    expect(body.ok).toBe(true);
    expect(body.feedback.map((f) => f.code)).toEqual(['E5_NOT_AUDITABLE']); // 宿主反馈逐字透传
    expect(body.state.order).toEqual(state.order);                          // 原状态带回
    // 转发保真：op/step/state 到达宿主
    expect(host.calls).toHaveLength(1);
    expect(host.calls[0]!.op).toBe('step');
    if (host.calls[0]!.op === 'step') {
      expect(host.calls[0]!.step.kind).toBe('decl');
      expect(host.calls[0]!.state.cfg.allowedTheoremFns).toEqual(['sup']);
    }
  });

  it('state 缺分支（branch 字段缺失）→ 400', async () => {
    const app = buildApp();
    const state = await initialStateOf(E1);
    const missing = JSON.parse(JSON.stringify(state)) as Record<string, unknown>;
    delete missing.branch; // branch 必须显式存在（null 或 BranchFrame）
    const res = await app.inject({
      method: 'POST', url: '/api/v2/check',
      payload: { exerciseId: E1, state: missing, step: { kind: 'qed' } },
    });
    expect(res.statusCode).toBe(400);
  });

  it('state 结构非法（非对象）→ 400', async () => {
    const res = await buildApp().inject({
      method: 'POST', url: '/api/v2/check',
      payload: { exerciseId: E1, state: { order: 'not-an-array' }, step: { kind: 'qed' } },
    });
    expect(res.statusCode).toBe(400);
  });

  it('allowedTheoremFns 越界 → 400（Review Focus #3 白名单不变量）', async () => {
    const app = buildApp();
    const state = await initialStateOf(E1); // 题库只授权 ['sup']
    const forged = {
      ...state,
      cfg: { ...state.cfg, allowedTheoremFns: ['sup', 'nested_limit'] }, // 伪造 state.cfg
    };
    const res = await app.inject({
      method: 'POST', url: '/api/v2/check',
      payload: { exerciseId: E1, state: forged, step: { kind: 'qed' } },
    });
    expect(res.statusCode).toBe(400);
  });

  it('未知 step.kind → 400（#1：LedgerStep 封闭集外不透传子进程）', async () => {
    const host = makeFakeHost();
    const app = buildApp(host);
    const state = await initialStateOf(E1);
    const res = await app.inject({
      method: 'POST', url: '/api/v2/check',
      payload: { exerciseId: E1, state, step: { kind: 'teleport' } },
    });
    expect(res.statusCode).toBe(400);
    expect((res.json() as { error: string }).error).toContain('未知 step 类型');
    expect(host.calls).toHaveLength(0);    // 边界判掉，不透传宿主
  });

  it('未知 exerciseId → 404（T1 交接：initV2Exercise 未知 id 会抛 Error）', async () => {
    const res = await buildApp().inject({
      method: 'POST', url: '/api/v2/check',
      payload: { exerciseId: 'nope', state: {}, step: { kind: 'qed' } },
    });
    expect(res.statusCode).toBe(404);
  });

  it('宿主 call 挂起 → 504 超时兜底（T2 审查交接：宿主无单请求 deadline）', async () => {
    const hanging = makeFakeHost({ call: () => new Promise<never>(() => {}) });
    const app = buildApp(hanging, { checkTimeoutMs: 50 });
    const state = await initialStateOf(E1);
    const res = await app.inject({
      method: 'POST', url: '/api/v2/check',
      payload: { exerciseId: E1, state, step: { kind: 'qed' } },
    });
    expect(res.statusCode).toBe(504);
  }, 10_000);

  it('宿主 call 拒绝（ECheckerDead）→ 502', async () => {
    const dead = makeFakeHost({ call: () => Promise.reject(new Error('ECheckerDead: checker 子进程反复死亡')) });
    const app = buildApp(dead, { checkTimeoutMs: 1000 });
    const state = await initialStateOf(E1);
    const res = await app.inject({
      method: 'POST', url: '/api/v2/check',
      payload: { exerciseId: E1, state, step: { kind: 'qed' } },
    });
    expect(res.statusCode).toBe(502);
  });
});
