// checker 守护进程测试（计划 Task 2；Review Focus #1 按行缓冲 / #2 死亡重启 钉在此处）
import { describe, it, expect, afterAll } from 'vitest';
import { spawn, type ChildProcess } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { createCheckerHost } from '../src/checker-host';
import { handleRequest } from '../src/checker-child';
import type { Req, Resp } from '../src/checker-child';
import { getV2Exercise } from '@proof/curriculum-real';

// 测试内构造的 { getV2Exercise } 注入（简报：registry() 即此）
const registry = () => ({ getV2Exercise });

// 与宿主默认 spawn 命令一致的子进程直启（行协议粘包测试用）
const CHILD = fileURLToPath(new URL('../src/checker-child.ts', import.meta.url));

function spawnChild(): ChildProcess {
  return spawn(process.execPath, ['--import', 'tsx', CHILD], { stdio: ['pipe', 'pipe', 'pipe'] });
}

describe('checker-child handleRequest（纯函数单测）', () => {
  it('init：返回题目初始账本', () => {
    const r = handleRequest({ id: '1', op: 'init', exerciseId: 'arch-from-sup' }, registry());
    expect(r.ok).toBe(true);
    if (r.ok) expect((r.state as { order: string[] }).order).toEqual([]);
  });
  it('未知题目 → ok:false', () => {
    const r = handleRequest({ id: '2', op: 'init', exerciseId: 'nope' }, registry());
    expect(r.ok).toBe(false);
  });
  it('非法 op → ok:false', () => {
    const r = handleRequest({ id: '3', op: 'bogus' } as unknown as Req, registry());
    expect(r.ok).toBe(false);
  });
  it('step：合法 decl → 账本前进（与核心引擎同语义）', () => {
    // 初态不经 initLedger 重复造：直接经 init 请求取
    const r0 = handleRequest({ id: '4', op: 'init', exerciseId: 'arch-from-sup' }, registry());
    if (!r0.ok) throw new Error('init 应成功');
    const r = handleRequest(
      { id: '5', op: 'step', state: r0.state, step: { kind: 'decl', text: 'lem T = (ℝ x) ∃ℕ n, x<n' } },
      registry(),
    );
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.state.order).toEqual(['T']);
      expect(r.feedback.some((f) => f.severity === 'success')).toBe(true);
    }
  });
  it('step：引擎拒绝（解析失败）→ 协议仍 ok:true，原状态不变 + E0 反馈（钉：引擎拒绝 ≠ 协议失败）', () => {
    const r0 = handleRequest({ id: '6', op: 'init', exerciseId: 'arch-from-sup' }, registry());
    if (!r0.ok) throw new Error('init 应成功');
    const r = handleRequest(
      { id: '7', op: 'step', state: r0.state, step: { kind: 'decl', text: '完全不是声明语句的文本' } },
      registry(),
    );
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.state).toEqual(r0.state);          // 状态保持不变
      expect(r.feedback[0]?.code).toBe('E0_PARSE_ERROR');
    }
  });
});

describe('子进程行协议粘包（Review Focus #1）', () => {
  it('一次 write 两行请求 → 两个响应都回来', async () => {
    const child = spawnChild();
    try {
      const lines: string[] = [];
      const all = new Promise<string[]>((resolve) => {
        const rl = createInterface({ input: child.stdout! });
        rl.on('line', (l) => {
          if (l.trim() === '') return;
          lines.push(l);
          if (lines.length === 2) { rl.close(); resolve(lines); }
        });
      });
      const r1 = JSON.stringify({ id: 'p1', op: 'init', exerciseId: 'arch-from-sup' });
      const r2 = JSON.stringify({ id: 'p2', op: 'init', exerciseId: 'app-sqrt2' });
      child.stdin!.write(`${r1}\n${r2}\n`);         // 关键：单次 write 两行
      const out = await all;
      const ids = out.map((l) => (JSON.parse(l) as { id: string }).id).sort();
      expect(ids).toEqual(['p1', 'p2']);
    } finally {
      child.kill('SIGKILL');
    }
  }, 20_000);

  it('半行分片到达（两次 write 拼一行）→ 解析仍正确', async () => {
    const child = spawnChild();
    try {
      const lines: string[] = [];
      const all = new Promise<string[]>((resolve) => {
        const rl = createInterface({ input: child.stdout! });
        rl.on('line', (l) => {
          if (l.trim() === '') return;
          lines.push(l);
          if (lines.length === 1) { rl.close(); resolve(lines); }
        });
      });
      const full = JSON.stringify({ id: 'f1', op: 'init', exerciseId: 'arch-from-sup' });
      const cut = Math.floor(full.length / 2);
      child.stdin!.write(full.slice(0, cut));       // 前半行（无换行）
      await new Promise((r) => setTimeout(r, 60));  // 让分片边界真实发生
      child.stdin!.write(`${full.slice(cut)}\n`);   // 后半行
      const out = await all;
      expect((JSON.parse(out[0]!) as { id: string }).id).toBe('f1');
    } finally {
      child.kill('SIGKILL');
    }
  }, 20_000);
});

describe('checker-host（真子进程）', () => {
  const host = createCheckerHost();
  afterAll(() => host.dispose());

  it('ready 后 call init 成功', async () => {
    await host.ready();
    const r = await host.call({ id: 'a', op: 'init', exerciseId: 'arch-from-sup' });
    expect(r.ok).toBe(true);
  });

  it('全程走查：init → step decl 经真子进程（账本前进）', async () => {
    await host.ready();
    const r0 = await host.call({ id: 'w0', op: 'init', exerciseId: 'arch-from-sup' });
    expect(r0.ok).toBe(true);
    if (!r0.ok) return;
    const r = await host.call({
      id: 'w1', op: 'step', state: r0.state, step: { kind: 'decl', text: 'lem T = (ℝ x) ∃ℕ n, x<n' },
    });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.state.order).toEqual(['T']);
  }, 20_000);

  it('子进程被杀后下一请求自动重启成功（Review Focus #2）', async () => {
    await host.ready();
    await host.call({ id: 'b', op: 'init', exerciseId: 'arch-from-sup' });
    host.killChildForTest();                       // 测试钩子：杀掉当前子进程
    const r = await host.call({ id: 'c', op: 'init', exerciseId: 'arch-from-sup' });
    expect(r.ok).toBe(true);                       // 自动重启并应答——请求不丢
  }, 20_000);

  it('在飞请求在子进程死亡后不丢（自动重发到新子进程）', async () => {
    await host.ready();
    const p = host.call({ id: 'm1', op: 'init', exerciseId: 'arch-from-sup' });
    host.killChildForTest();                       // 立刻杀——请求可能仍在飞
    const r = await p;
    expect(r.ok).toBe(true);                       // 要么原子进程已答，要么重发成功
  }, 20_000);

  it('并发三请求经串行队列全部应答', async () => {
    await host.ready();
    const rs = await Promise.all([
      host.call({ id: 'q1', op: 'init', exerciseId: 'arch-from-sup' }),
      host.call({ id: 'q2', op: 'init', exerciseId: 'app-sqrt2' }),
      host.call({ id: 'q3', op: 'init', exerciseId: 'app-nested-common' }),
    ]);
    expect(rs.map((r) => r.ok)).toEqual([true, true, true]);
  }, 20_000);
});

describe('dispose 语义（独立 host）', () => {
  it('dispose 后 call 拒绝', async () => {
    const h2 = createCheckerHost();
    await h2.ready();
    h2.dispose();
    await expect(h2.call({ id: 'd1', op: 'init', exerciseId: 'arch-from-sup' })).rejects.toThrow();
  }, 20_000);

  it('子进程反复启动失败 → 每请求重试 3 次后以 ECheckerDead 拒绝（重启上限）', async () => {
    const h3 = createCheckerHost({ command: 'definitely-not-a-real-binary-xyz' });
    await expect(h3.call({ id: 'x1', op: 'init', exerciseId: 'arch-from-sup' })).rejects.toThrow(/ECheckerDead/);
    h3.dispose();
  }, 20_000);
});

// I1 回归：call() 先行拉起子进程（spawn 事件已消费）后，ready() 必须立即 resolve——
// 修复前 ensureBoot 只等 once('spawn')，事件已发永不再触发，ready() 永久挂死
describe('ready 在 call 之后（I1 回归）', () => {
  it('call() 成功后 ready() 立即返回（不挂死）', async () => {
    const h4 = createCheckerHost();        // 独立 host：ready 从未被调用过，child 由 call 直接拉起
    try {
      const r = await h4.call({ id: 'i1', op: 'init', exerciseId: 'arch-from-sup' });
      expect(r.ok).toBe(true);             // call 已拉起本代子进程并应答
      const verdict = await Promise.race([
        h4.ready().then(() => 'resolved' as const),
        new Promise<'timeout'>((resolve) => setTimeout(() => resolve('timeout'), 2000)),
      ]);
      expect(verdict).toBe('resolved');    // 修复前：once('spawn') 不再触发 → 等到 2s 超时
    } finally {
      h4.dispose();
    }
  }, 20_000);
});

// 类型层面自检：Resp 判别联合在调用点的收窄可用（钉协议形状）
type _RespShape = Resp extends { ok: boolean; id: string } ? true : false;
const _respShape: _RespShape = true;
void _respShape;
