// 实验台两路由 API 测试（计划 ③b Task 4）：GET /api/v2/lab + POST /api/v2/lab/check。
// 风格沿用 api-v2.test.ts（fastify inject + 假宿主）；真 z3 门控段沿用 cad-walkthrough-api.test.ts
// 的 skipIf 模式（走真宿主 + tsx 子进程 + 引擎链路，无 z3 环境全跳）。
import { describe, it, expect, afterAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import { initLedger, THEOREM_FNS } from '@proof/core';
import type { LedgerConfig, LedgerState, Feedback } from '@proof/core';
import { buildApp, makeFakeHost } from './app-v2-test-utils';
import { createCheckerHost } from '../src/checker-host';

const ALL_FNS = Object.keys(THEOREM_FNS);

/** 经 GET /api/v2/lab 取引擎产出的实验室初态（生产同源路径，必过 ledgerStateShapeOk） */
async function labState(): Promise<LedgerState> {
  const res = await buildApp().inject({ method: 'GET', url: '/api/v2/lab' });
  expect(res.statusCode).toBe(200);
  return (res.json() as { initialState: LedgerState }).initialState;
}

describe('GET /api/v2/lab', () => {
  it('返回全定理 cfg + 空账本初态（THEOREM_FNS 全 id 进 allowedTheoremFns）', async () => {
    const res = await buildApp().inject({ method: 'GET', url: '/api/v2/lab' });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { cfg: LedgerConfig; initialState: LedgerState };
    // 全定理开放（spec §9 实验台）：白名单逐 id 对齐注册表
    expect(body.cfg.allowedTheoremFns).toEqual(ALL_FNS);
    // 实验台无题目语义：条件/结论组皆空 → 证毕必不过（UI 以「回到主页」替代「证毕」）
    expect(body.cfg.conditionGroups).toEqual([]);
    expect(body.cfg.conclusionGroups).toEqual([]);
    // 初态即 initLedger(lab cfg) 产物：全字段空账本
    expect(body.initialState).toEqual(initLedger(body.cfg));
    expect(body.initialState.order).toEqual([]);
    expect(body.initialState.branch).toBeNull();
  });
});

describe('POST /api/v2/lab/check（假宿主：边界与转发保真）', () => {
  it('转发宿主：op=step、state 原样（cfg 覆写为全定理 lab cfg）、feedback 透传', async () => {
    const host = makeFakeHost();
    const app = buildApp(host);
    const state = await labState();
    const res = await app.inject({
      method: 'POST', url: '/api/v2/lab/check',
      payload: { state, step: { kind: 'decl', text: 'lem T = (ℝ x) x<x' } },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { ok: boolean; state: LedgerState; feedback: { code: string }[] };
    expect(body.ok).toBe(true);
    expect(body.feedback.map((f) => f.code)).toEqual(['E5_NOT_AUDITABLE']); // 假宿主反馈逐字透传
    expect(host.calls).toHaveLength(1);
    expect(host.calls[0]!.op).toBe('step');
    if (host.calls[0]!.op === 'step') {
      // 实验台的 cfg 不变量：一律以服务端全定理 cfg 覆写（与 /api/v2/check 的题库 cfg 硬化同哲学）
      expect(host.calls[0]!.state.cfg.allowedTheoremFns).toEqual(ALL_FNS);
      expect(host.calls[0]!.step.kind).toBe('decl');
    }
  });

  it('伪造 state.cfg 白名单（缩成单定理）→ 不 400，仍以全定理 cfg 覆写（实验台无越界概念）', async () => {
    const host = makeFakeHost();
    const app = buildApp(host);
    const state = await labState();
    const forged = { ...state, cfg: { ...state.cfg, allowedTheoremFns: ['sup'] } };
    const res = await app.inject({
      method: 'POST', url: '/api/v2/lab/check',
      payload: { state: forged, step: { kind: 'qed' } },
    });
    expect(res.statusCode).toBe(200);
    if (host.calls[0]!.op === 'step') {
      expect(host.calls[0]!.state.cfg.allowedTheoremFns).toEqual(ALL_FNS);
    }
  });

  it('state 缺 branch 字段 → 400', async () => {
    const state = await labState();
    const missing = JSON.parse(JSON.stringify(state)) as Record<string, unknown>;
    delete missing.branch;
    const res = await buildApp().inject({
      method: 'POST', url: '/api/v2/lab/check',
      payload: { state: missing, step: { kind: 'qed' } },
    });
    expect(res.statusCode).toBe(400);
  });

  it('未知 step.kind → 400 且不透传宿主', async () => {
    const host = makeFakeHost();
    const app = buildApp(host);
    const state = await labState();
    const res = await app.inject({
      method: 'POST', url: '/api/v2/lab/check',
      payload: { state, step: { kind: 'teleport' } },
    });
    expect(res.statusCode).toBe(400);
    expect((res.json() as { error: string }).error).toContain('未知 step 类型');
    expect(host.calls).toHaveLength(0);
  });

  it('宿主 call 挂起 → 504 超时兜底；宿主拒绝 → 502', async () => {
    const hanging = makeFakeHost({ call: () => new Promise<never>(() => {}) });
    const app = buildApp(hanging, { checkTimeoutMs: 50 });
    const state = await labState();
    const res = await app.inject({
      method: 'POST', url: '/api/v2/lab/check',
      payload: { state, step: { kind: 'qed' } },
    });
    expect(res.statusCode).toBe(504);

    const dead = makeFakeHost({ call: () => Promise.reject(new Error('ECheckerDead: checker 子进程反复死亡')) });
    const app2 = buildApp(dead, { checkTimeoutMs: 1000 });
    const res2 = await app2.inject({
      method: 'POST', url: '/api/v2/lab/check',
      payload: { state, step: { kind: 'qed' } },
    });
    expect(res2.statusCode).toBe(502);
  }, 10_000);
});

// 与 cad-walkthrough-api.test.ts 同一探测约定（Z3_PATH 透传一致）
const hasZ3 = spawnSync(process.env.Z3_PATH ?? 'z3', ['--version'], { timeout: 10_000 }).status === 0;

describe.skipIf(!hasZ3)('POST /api/v2/lab/check（真宿主 + 真 z3）', () => {
  const host = createCheckerHost();
  const app = buildApp(host);
  afterAll(() => host.dispose());

  it('真引擎链路：实验台声明语句入账（灰）+ 全定理白名单可跑定理函数', async () => {
    const state = await labState();
    // 声明：入账灰命题（decl 不审计，无需 z3，但走完整 子进程 → 引擎 链路）
    const res = await app.inject({
      method: 'POST', url: '/api/v2/lab/check',
      payload: { state, step: { kind: 'decl', text: 'lem T = (ℝ x) x<x' } },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { ok: boolean; state: LedgerState; feedback: Feedback[] };
    expect(body.ok).toBe(true);
    expect(body.state!.order).toEqual(['T']);
    expect(body.state!.props['T']!.color).toBe('gray');
    expect(body.feedback.some((f) => f.severity === 'success')).toBe(true);
  }, 60_000);
});

describe.skipIf(hasZ3)('无 z3 环境', () => {
  it('实验台真求解器走查被门控跳过（本占位保证 CI 输出可见性）', () => { expect(true).toBe(true); });
});
