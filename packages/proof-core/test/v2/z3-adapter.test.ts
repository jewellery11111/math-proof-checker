import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { createZ3Runner, createZ3RunnerSync } from '../../src/v2/z3-adapter';

let dir: string;
let echoScript: string;   // 回显固定 sat 输出
let hangScript: string;   // sleep 超时

beforeAll(() => {
  dir = mkdtempSync('/tmp/z3-fixture-');
  echoScript = `${dir}/fake-z3.sh`;
  writeFileSync(echoScript, '#!/bin/sh\ncat > /dev/null\necho sat\n', { mode: 0o755 });
  hangScript = `${dir}/hang-z3.sh`;
  writeFileSync(hangScript, '#!/bin/sh\ncat > /dev/null\nsleep 30\n', { mode: 0o755 });
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe('createZ3Runner', () => {
  it('正常脚本：收集 stdout，不超时', async () => {
    // 本机沙箱 + vitest worker 启动期 libuv 线程池拥塞会使子进程 EOF 波动到 ~2.3s
    //（裸 node spawn 仅 4-7ms），2s 预算会偶发误判超时——预算放宽到 10s。
    const r = await createZ3Runner({ command: echoScript, timeoutMs: 10_000 }).run('(check-sat)');
    expect(r.timedOut).toBe(false);
    expect(r.stdout).toContain('sat');
  }, 20_000);
  it('挂起脚本：timeoutMs 到期杀进程并标 timedOut', async () => {
    const r = await createZ3Runner({ command: hangScript, timeoutMs: 300 }).run('(check-sat)');
    expect(r.timedOut).toBe(true);
  }, 10_000);
  it('二进制不存在 → Z3UnavailableError', async () => {
    expect(() => createZ3Runner({ command: '/nonexistent/z3-binary' })).not.toThrow();
    await expect(createZ3Runner({ command: '/nonexistent/z3-binary' }).run('x')).rejects.toThrow(/z3|ENOENT/i);
  }, 10_000);
});

describe('createZ3RunnerSync（Z3Auditor 同步路径）', () => {
  it('正常脚本：同步返回收集 stdout，不超时', () => {
    const r = createZ3RunnerSync({ command: echoScript, timeoutMs: 10_000 }).run('(check-sat)');
    expect(r.timedOut).toBe(false);
    expect(r.stdout).toContain('sat');
  }, 20_000);
  it('挂起脚本：timeoutMs 到期标 timedOut（孤儿 sleep 持管道也不拖返回——子进程退出即收）', () => {
    const r = createZ3RunnerSync({ command: hangScript, timeoutMs: 300 }).run('(check-sat)');
    expect(r.timedOut).toBe(true);
  }, 10_000);
  it('二进制不存在 → Z3UnavailableError', () => {
    expect(() => createZ3RunnerSync({ command: '/nonexistent/z3-binary' }).run('x')).toThrow(/z3|ENOENT/i);
  }, 10_000);
});
