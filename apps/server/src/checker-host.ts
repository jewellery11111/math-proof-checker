// 长驻 checker 子进程宿主：spawn（tsx 跑 checker-child.ts）+ 按行缓冲 + 串行队列 + 死亡重启。
// 为什么长驻子进程：Z3 审计是同步阻塞（notice 一次可达 3s×支数），放在请求路径会冻住
// Fastify 事件循环（终审硬约束）——引擎全链路同步契约决定了不能用 Promise 化的 z3 runner，
// 故把整个引擎搬进子进程，宿主只做异步队列转发。
import { spawn, type ChildProcess } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import type { Req, Resp } from './checker-child.ts';

// 子进程入口路径：与宿主同目录。spawn 命令 = process.execPath + ['--import','tsx',此路径]
// （与 server dev 脚本同款 tsx 加载器；依赖 cwd 可解析 tsx——server 一律以 apps/server 为 cwd 启动）
const CHILD = fileURLToPath(new URL('./checker-child.ts', import.meta.url));

const MAX_TRIES = 3; // 每请求死亡重启上限：超过即 ECheckerDead（防 spawn 风暴）

export interface CheckerHost {
  /** 子进程就绪（首次 spawn 完成；死亡后再次调用会等新子进程） */
  ready(): Promise<void>;
  /** 排队串行发请求；子进程死亡自动重启重发（重启上限 MAX_TRIES 次/请求） */
  call(msg: Req): Promise<Resp>;
  /** 测试钩子：SIGKILL 当前子进程，触发 close → 死亡重启路径 */
  killChildForTest(): void;
  /** 关闭子进程并拒绝所有未决请求（测试后清理） */
  dispose(): void;
}

interface Pending {
  msg: Req;
  resolve: (r: Resp) => void;
  reject: (e: Error) => void;
  tries: number;
}

export function createCheckerHost(opts: { command?: string; args?: string[] } = {}): CheckerHost {
  const command = opts.command ?? process.execPath;
  const args = opts.args ?? ['--import', 'tsx', CHILD];

  let child: ChildProcess | null = null;
  let disposed = false;
  let busy = false;                       // 串行队列：true = 有请求在飞
  let bootReject: ((e: Error) => void) | null = null;
  let boot: Promise<void> | null = null;
  // 本代子进程是否已发出 spawn 事件（I1：call() 先行拉起后，ready() 见此标志立即 resolve——
  // spawn 事件已被消费，once('spawn') 永不再触发，否则 ready() 挂死）
  let spawnedThisGen = false;
  const queue: Array<() => void> = [];    // 待发请求（FIFO；死亡重启的在飞请求插队回填）
  const pending = new Map<string, Pending>(); // id → 在飞请求（响应按 id 分发）

  function ensureChild(): ChildProcess {
    if (child !== null) return child;
    const c = spawn(command, args, { stdio: ['pipe', 'pipe', 'pipe'] });
    child = c;
    spawnedThisGen = false;               // 换代：spawn 标志重置，等本代 spawn 事件再置 true
    // spawn 标志必须在 ensureChild 处注册（而非 ensureBoot）：call() 先行拉起时 boot 的
    // once('spawn') 尚未挂上，事件无处接收——见下方 ensureBoot 的 spawnedThisGen 分支
    c.once('spawn', () => { spawnedThisGen = true; });

    // 按行缓冲（Review Focus #1）：readline 天然处理半行/多行到达——一次 write 多行请求
    // 也会逐行拆开 JSON.parse，再按 id 分发到 pending
    const rl = createInterface({ input: c.stdout! });
    rl.on('line', (line: string) => {
      const t = line.trim();
      if (t === '') return;
      let resp: Resp;
      try {
        resp = JSON.parse(t) as Resp;
      } catch {
        return; // 非 JSON 行（启动杂音）忽略
      }
      if (resp === null || typeof resp !== 'object' || typeof resp.id !== 'string') return;
      const p = pending.get(resp.id);
      if (p === undefined) return;        // 旧代子进程的迟到响应——丢弃
      pending.delete(resp.id);
      busy = false;
      p.resolve(resp);
      pump();
    });

    // stderr 必须持续排空：tsx/z3 杂音写满管道缓冲会卡死子进程（T3 交接备忘同因）
    c.stderr?.on('data', () => {});
    c.stdin?.on('error', () => {});       // 写已死进程的 EPIPE——由下方死亡路径统一重试

    // 死亡处理：仅对「当前代」子进程生效一次（error 与 close 可能都触发；旧代的迟到
    // error/close 不得动新代的 pending）。在飞请求的响应必然丢失——靠重发覆盖（Review Focus #2）。
    let deathHandled = false;
    const onDeath = (): void => {
      if (disposed || deathHandled || child !== c) return;
      deathHandled = true;
      child = null;
      spawnedThisGen = false;             // 本代已死：标志清零（新一代由 ensureChild 再重置）
      rl.close();
      busy = false;
      // pending 重新入队（保序插队：先发的先重试）；tries 超限的拒绝
      const retry: Pending[] = [];
      for (const [id, p] of pending) {
        pending.delete(id);
        p.tries += 1;
        if (p.tries >= MAX_TRIES) {
          p.reject(new Error(`ECheckerDead: checker 子进程反复死亡（请求 ${p.msg.id} 已重试 ${MAX_TRIES} 次）`));
        } else {
          retry.push(p);
        }
      }
      for (let i = retry.length - 1; i >= 0; i--) queue.unshift(() => send(retry[i]!));
      pump();
    };
    c.on('close', onDeath);
    c.on('error', onDeath);               // spawn 失败（ENOENT 等）也走重试路径
    return c;
  }

  function send(p: Pending): void {
    const c = ensureChild();
    pending.set(p.msg.id, p);
    c.stdin?.write(JSON.stringify(p.msg) + '\n');
    // 写入失败（EPIPE）经子进程 'error'/'close' 事件 → onDeath 重试，此处无需回调
  }

  function pump(): void {
    if (disposed) {
      queue.length = 0;
      return;
    }
    if (busy) return;
    const next = queue.shift();
    if (next === undefined) return;
    busy = true;
    next();
  }

  function ensureBoot(): Promise<void> {
    if (child !== null && boot !== null) return boot;
    const c = ensureChild();
    // I1：本代已 spawn（如 call() 先行拉起子进程）——spawn 事件已消费，once('spawn')
    // 永不再触发；该代子进程必然已在运行，立即 resolve（否则 ready() 永久挂死）
    if (spawnedThisGen) {
      boot = Promise.resolve();
      return boot;
    }
    boot = new Promise<void>((res, rej) => {
      bootReject = rej;
      c.once('spawn', () => res());
      c.once('error', (e: Error) => rej(new Error(`checker 子进程启动失败：${e.message}`)));
    });
    // 失败的 boot 不缓存（顺带消化内部拒绝）：spawn 失败后 child 已被置 null，
    // 若缓存旧拒因，下次 ready() 会拿到 rejected promise 而不再尝试新 spawn
    boot.catch(() => { boot = null; });
    return boot;
  }

  return {
    ready(): Promise<void> {
      if (disposed) return Promise.reject(new Error('ECheckerDead: checker 宿主已 dispose'));
      return ensureBoot();
    },

    call(msg: Req): Promise<Resp> {
      if (disposed) {
        return Promise.reject(new Error('ECheckerDead: checker 宿主已 dispose'));
      }
      if (msg === null || typeof msg !== 'object' || typeof msg.id !== 'string') {
        return Promise.reject(new Error('非法请求：缺 id'));
      }
      return new Promise<Resp>((resolve, reject) => {
        const p: Pending = { msg, resolve, reject, tries: 0 };
        queue.push(() => send(p));
        pump();
      });
    },

    killChildForTest(): void {
      // 不先置 child=null：close 事件需命中「当前代」判断才能走到 pending 重试逻辑
      child?.kill('SIGKILL');
    },

    dispose(): void {
      disposed = true;
      queue.length = 0;
      for (const [id, p] of pending) {
        pending.delete(id);
        p.reject(new Error('ECheckerDead: checker 宿主已 dispose'));
      }
      busy = false;
      bootReject?.(new Error('ECheckerDead: checker 宿主已 dispose'));
      child?.kill('SIGKILL');
      child = null;
    },
  };
}
