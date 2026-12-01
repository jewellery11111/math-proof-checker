// checker 子进程入口（tsx 运行）：stdin 按行 JSON 请求 → handleRequest → stdout 按行 JSON 响应。
// 无状态设计（计划 Task 2 裁决①）：init 只按题库 cfg 返回初态；step 请求自带完整 state，
// 子进程不持久化任何账本——子进程死亡重启后新进程立即等价可用。
// Z3 的同步阻塞（notice 一次可达 3s×支数）全部发生在本进程内，宿主事件循环零阻塞（终审硬约束）。
import { createInterface } from 'node:readline';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getV2Exercise } from '@proof/curriculum-real';
import { initLedger, createLedgerChecker, stubAuditor, createZ3Auditor } from '@proof/core';
import type { LedgerConfig, LedgerState, LedgerStep, Feedback } from '@proof/core';

/** v2 checker 行 JSON-RPC 请求（计划 Task 2 Interfaces） */
export type Req =
  | { id: string; op: 'init'; exerciseId: string }
  | { id: string; op: 'step'; state: LedgerState; step: LedgerStep };

/** v2 checker 行 JSON-RPC 响应：ok:true 必带可用 state（被拒步骤原样带回 + E0 反馈）；
 * ok:false 仅限协议级失败（未知题目 / 非法 op / state 缺失 / 引擎异常） */
export type Resp =
  | { id: string; ok: true; state: LedgerState; feedback: Feedback[]; usedPropIds?: string[] }
  | { id: string; ok: false; error: string };

/** handleRequest 可注入的题目注册表（测试注假表；子进程 main 注真表） */
export interface V2Registry {
  getV2Exercise(id: string): { cfg: LedgerConfig } | undefined;
}

// —— z3 可用性探测：一次缓存（缺 PATH 上的 z3 时 CAD 通道整体降级 stubAuditor——CAD 落
// unknown / notice 黄，永不误判绿，spec §7.3）。惰性首用探测而非模块顶层：本模块也被
// 纯函数测试 import，顶层 spawnSync 会让测试进程无谓打一次 z3 --version。
let z3Probe: boolean | null = null;
function z3Available(): boolean {
  if (z3Probe === null) {
    const r = spawnSync(process.env.Z3_PATH ?? 'z3', ['--version'], { timeout: 10_000 });
    z3Probe = r.status === 0;
  }
  return z3Probe;
}

// checker 与审计器都是一次建好复用：z3 审计器自带查询缓存，重建等于丢缓存
let checker: ReturnType<typeof createLedgerChecker> | null = null;
function getChecker(): ReturnType<typeof createLedgerChecker> {
  if (checker === null) {
    const auditor = z3Available() ? createZ3Auditor({ timeoutMs: 3000 }) : stubAuditor;
    checker = createLedgerChecker(auditor);
  }
  return checker;
}

/** 请求处理纯函数（可单测）：init / step 分发；任何异常折成 ok:false 不让子进程崩溃 */
export function handleRequest(msg: Req, registry: V2Registry): Resp {
  try {
    if (msg === null || typeof msg !== 'object' || typeof msg.id !== 'string') {
      return { id: '', ok: false, error: '非法请求：缺 id' };
    }
    if (msg.op === 'init') {
      const ex = registry.getV2Exercise(msg.exerciseId);
      if (ex === undefined) return { id: msg.id, ok: false, error: `未知 v2 题目：${msg.exerciseId}` };
      return { id: msg.id, ok: true, state: initLedger(ex.cfg), feedback: [] };
    }
    if (msg.op === 'step') {
      // 无状态 step：消息携带完整 state（含 cfg）直接喂引擎；结构缺失属协议级失败
      if (msg.state === null || typeof msg.state !== 'object' || msg.step === null || typeof msg.step !== 'object') {
        return { id: msg.id, ok: false, error: '非法 step 请求：state/step 缺失' };
      }
      const r = getChecker().step(msg.state, msg.step);
      // 引擎拒绝（state:null）≠ 协议失败：原状态原样带回 + 反馈（客户端据反馈码渲染）
      return r.state === null
        ? { id: msg.id, ok: true, state: msg.state, feedback: r.feedback }
        : { id: msg.id, ok: true, state: r.state, feedback: r.feedback, usedPropIds: r.usedPropIds };
    }
    return { id: (msg as { id: string }).id, ok: false, error: `非法 op：${String((msg as { op?: unknown }).op)}` };
  } catch (e) {
    // 兜底：引擎深层异常不得杀掉子进程（杀进程会让宿主走重启路径，代价远大于一行错误响应）
    const msg0 = e instanceof Error ? e.message : String(e);
    const id = msg !== null && typeof msg === 'object' && typeof (msg as { id?: unknown }).id === 'string'
      ? (msg as { id: string }).id
      : '';
    return { id, ok: false, error: `checker 内部异常：${msg0}` };
  }
}

/** 子进程 main：仅在本模块被直接执行时运行（vitest import 本模块跑纯函数测试，不抢 stdin） */
export function main(): void {
  const rl = createInterface({ input: process.stdin });
  rl.on('line', (line: string) => {
    const t = line.trim();
    if (t === '') return;
    let msg: Req;
    try {
      msg = JSON.parse(t) as Req;
    } catch {
      return; // 坏行忽略——协议不崩溃（宿主只认带 id 的响应，噪音行天然无害）
    }
    const resp = handleRequest(msg, { getV2Exercise });
    process.stdout.write(JSON.stringify(resp) + '\n');
  });
  // stdin EOF（宿主 dispose 关管道）→ 排空 stdout 后退出，不留孤儿进程；
  // 空 write 的回调即「此前所有响应已刷入管道」——直接 exit 可能截断最后的响应
  rl.on('close', () => process.stdout.write('', () => process.exit(0)));
}

const isDirectRun = process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) main();
