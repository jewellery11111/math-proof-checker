// Z3 进程适配器（spec §7.3）：spawn + stdin 脚本 + 3s 超时杀进程；命令可注入以便假 z3 测试
import { spawn } from 'node:child_process';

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
