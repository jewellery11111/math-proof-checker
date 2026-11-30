// Z3 进程适配器（spec §7.3）：spawn + stdin 脚本 + 3s 超时杀进程；命令可注入以便假 z3 测试
// 另有同步变体 createZ3RunnerSync（spawnSync）：Z3Auditor 用——SemanticAuditor 契约与 judge/engine
// 全链路同步，Promise 化的 runner 会让 r.verdict 穿透接口失效，故求解在调用点同步阻塞。
import { spawn, spawnSync, type SpawnSyncReturns } from 'node:child_process';

export interface Z3RunResult { stdout: string; timedOut: boolean; exitCode: number | null }
export interface Z3Runner { run(script: string): Promise<Z3RunResult> }
export class Z3UnavailableError extends Error {}

export interface Z3RunnerOptions { command?: string; args?: string[]; timeoutMs?: number }

export function createZ3Runner(opts: Z3RunnerOptions = {}): Z3Runner {
  const command = opts.command ?? process.env.Z3_PATH ?? 'z3';
  const args = opts.args ?? ['-smt2', '-in'];
  const timeoutMs = opts.timeoutMs ?? 3000;
  return {
    run(script: string): Promise<Z3RunResult> {
      return new Promise((resolve, reject) => {
        const child = spawn(command, args, { stdio: ['pipe', 'pipe', 'pipe'] });
        let stdout = '';
        let timedOut = false;
        child.on('error', (e: NodeJS.ErrnoException) => {
          clearTimeout(timer);
          reject(new Z3UnavailableError(`z3 不可用（${command}）：${e.message}`));
        });
        child.stdout.on('data', (d: Buffer) => { stdout += d.toString(); });
        const timer = setTimeout(() => {
          timedOut = true;
          child.kill('SIGKILL');
          // macOS /bin/sh（bash 3.2）不会 exec 优化脚本末命令：假 z3 的 `sleep` 是 sh 的
          // 子进程，SIGKILL 只杀 sh，孤儿 sleep 继续持有 stdout 管道写端，EOF 永不到达，
          // 'close' 事件被拖到 30s 后。超时路径主动销毁流，让 'close' 立即触发。
          child.stdout.destroy();
          child.stderr.destroy();
        }, timeoutMs);
        child.on('close', (code) => {
          clearTimeout(timer);
          resolve({ stdout, timedOut, exitCode: code });
        });
        child.stdin.on('error', () => { /* 假脚本提前退出时 EPIPE——stdout 已收集即可 */ });
        child.stdin.end(script);
      });
    },
  };
}

export interface Z3RunnerSync { run(script: string): Z3RunResult }

/** 同步 runner：spawnSync 阻塞至子进程退出（调用线程挂起 timeoutMs 兜底）。
 * stderr 直接 ignore（不缓冲）：T3 交接备忘——真 z3 长诊断输出会写满 ~16KB 管道缓冲，
 * 「只写不读」的 stderr 会卡死子进程；同步路径读 stdout 本身即持续消费，stderr 丢弃即无死锁。
 * spawn 失败（ENOENT/EACCES 等）抛 Z3UnavailableError；timeout 到期以 ETIMEDOUT 标 timedOut。 */
export function createZ3RunnerSync(opts: Z3RunnerOptions = {}): Z3RunnerSync {
  const command = opts.command ?? process.env.Z3_PATH ?? 'z3';
  const args = opts.args ?? ['-smt2', '-in'];
  const timeoutMs = opts.timeoutMs ?? 3000;
  return {
    run(script: string): Z3RunResult {
      const r: SpawnSyncReturns<Buffer> = spawnSync(command, args, {
        input: script,
        timeout: timeoutMs,
        stdio: ['pipe', 'pipe', 'ignore'],   // T3 备忘：stderr 丢弃，防管道写满阻塞
        maxBuffer: 64 * 1024 * 1024,         // CAD 模型/get-model 输出可超默认 1MB
      });
      // timeout 到期时 r.error = ETIMEDOUT（stdout 已收集部分保留）；其余 spawn 错误 = 求解器不可用
      const errCode = r.error === undefined ? undefined : (r.error as NodeJS.ErrnoException).code;
      if (r.error !== undefined && errCode !== 'ETIMEDOUT') {
        throw new Z3UnavailableError(`z3 不可用（${command}）：${r.error.message}`);
      }
      return { stdout: r.stdout?.toString() ?? '', timedOut: errCode === 'ETIMEDOUT', exitCode: r.status };
    },
  };
}
