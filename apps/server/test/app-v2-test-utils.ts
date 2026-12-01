// v2 路由测试工具（计划 Task 3）：fastify 实例构造 + 假 CheckerHost 注入。
// 假 host 语义与 checker-child.handleRequest 对齐：init 按空 cfg 返回全字段初态；
// step 被拒 → 原状态原样带回 + 反馈（ Resp.ok:true，协议层成功）。
import Fastify from 'fastify';
import type { FastifyInstance } from 'fastify';
import { initLedger } from '@proof/core';
import type { LedgerState } from '@proof/core';
import { registerV2Routes } from '../src/routes';
import type { CheckerHost } from '../src/checker-host';
import type { Req, Resp } from '../src/checker-child';

/** 形状合法的空账本（简报：假 host 的 state 返回值必须满足 ledgerStateShapeOk 全字段校验） */
export function blankLedgerState(): LedgerState {
  return initLedger({ conditionGroups: [], conclusionGroups: [], allowedTheoremFns: [] });
}

export interface FakeHost extends CheckerHost {
  /** 收到的请求记录（断言转发保真用） */
  calls: Req[];
}

export function makeFakeHost(overrides: Partial<CheckerHost> = {}): FakeHost {
  const calls: Req[] = [];
  const base: FakeHost = {
    calls,
    ready: async () => {},
    call: async (msg: Req): Promise<Resp> => {
      calls.push(msg);
      if (msg.op === 'init') {
        return { id: msg.id, ok: true, state: blankLedgerState(), feedback: [] };
      }
      // step：被拒步骤——原样带回 state + E5 反馈（与引擎「拒绝≠协议失败」语义一致）
      return {
        id: msg.id, ok: true, state: msg.op === 'step' ? msg.state : blankLedgerState(),
        feedback: [{ code: 'E5_NOT_AUDITABLE', severity: 'error', message: 'x' }],
      };
    },
    killChildForTest: () => {},
    dispose: () => {},
  };
  return { ...base, ...overrides, calls };
}

/** 构造注入假 host 的 v2 路由 app（opts.checkTimeoutMs 供超时兜底测试缩短等待） */
export function buildApp(
  host: CheckerHost = makeFakeHost(),
  opts: { checkTimeoutMs?: number } = {},
): FastifyInstance {
  const app = Fastify({ logger: false });
  registerV2Routes(app, host, opts);
  return app;
}
