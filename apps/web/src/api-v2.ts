// v2 API 客户端（计划 ③b Task 1）：命题账本题目/检查/lab 的薄封装，风格沿用 api.ts
// 前端零判定逻辑：这里只做请求组装与结果透传，一切成败以服务器 feedback 为准
import type { LedgerConfig, LedgerState, LedgerStep, LedgerCheckResult } from '@proof/core';

export interface V2ExerciseListItem {
  id: string;
  title: string;
  statementZh: string;
}

export interface V2AllowedTheorem {
  id: string;
  zhName: string;
}

export interface V2ExerciseView {
  id: string;
  title: string;
  statementZh: string;
  initialState: LedgerState;
  allowedTheorems: V2AllowedTheorem[];
}

export interface LabView {
  cfg: LedgerConfig;
  initialState: LedgerState;
}

// 与 core LedgerCheckResult 同形：ok / state(可为 null) / feedback / usedPropIds
export type V2CheckResult = LedgerCheckResult;

// api.ts 的 json 助手未导出；v1 文件一律不动，故此处重复同一 7 行实现
async function json<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error ?? `请求失败（${res.status}）`);
  }
  return res.json() as Promise<T>;
}

export function fetchV2Exercises(): Promise<V2ExerciseListItem[]> {
  return fetch('/api/v2/exercises').then((r) => json<V2ExerciseListItem[]>(r));
}

export function fetchV2Exercise(id: string): Promise<V2ExerciseView> {
  return fetch(`/api/v2/exercises/${encodeURIComponent(id)}`).then((r) => json<V2ExerciseView>(r));
}

// 实验台入口（路由由 Task 4 在 server 侧补齐：GET /api/v2/lab → 全定理 cfg + 初态）
export function fetchV2Lab(): Promise<LabView> {
  return fetch('/api/v2/lab').then((r) => json<LabView>(r));
}

export function postV2Check(body: {
  exerciseId: string;
  state: LedgerState;
  step: LedgerStep;
}): Promise<V2CheckResult> {
  return fetch('/api/v2/check', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }).then((r) => json<V2CheckResult>(r));
}

// lab 无 exerciseId（cfg 由 state 自带）；与 /api/v2/check 同形，服务端一律以全定理 lab cfg 覆写
export function postV2LabCheck(body: { state: LedgerState; step: LedgerStep }): Promise<V2CheckResult> {
  return fetch('/api/v2/lab/check', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }).then((r) => json<V2CheckResult>(r));
}
