# Plan ③a 服务端 v2 接线（占位题数据 + Z3 守护进程 + v2 API）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 服务端接入 v2 引擎——3 道占位题的 v2 题库数据、Z3 调用移出事件循环的长驻 checker 守护进程、v2 API 三路由（含 API 级全程走查验收），为 Plan ③b（三栏 UI）提供完整后端。

**Architecture:** v2 checker（账本引擎 + Z3Auditor）驻留**长驻子进程**（tsx 子进程，stdin/stdout 按行 JSON-RPC）——服务器主进程异步队列串行发请求，子进程死亡自动重启。这样 Z3 的同步阻塞（notice 一次可达 3s×支数）完全移出 Node 事件循环（终审硬约束），且避开 worker_threads 的 TS loader 复杂度。v1 路由与 API 保持不变（共存）。

**Tech Stack:** Fastify（既有）+ node:child_process（长驻子进程）+ vitest；无新增 npm 依赖。运行时依赖：系统 z3 ≥5.4.1（已装；缺席时 CAD 通道落 unknown，系统照常运行——spec §7.3）。

**Spec:** `docs/v2-语句格式与判定规格.md` §8（题库数据/占位题）+ 终审交接清单（结论组 AST 按定理输出模板书写、Z3 调用移出请求路径）。计划与规格一起读。

## Global Constraints

- 全量零回归：基线 core 265（264+1 skip）/ curriculum 46 / web 8 / server 8；每任务结束全绿。
- **v1 API 与 v1 路由文件不动**（共存；v1 下架是 UI 层 Plan ③b 的事）。
- 长驻子进程用 `tsx` 运行（与 server dev 脚本同款加载器）；死亡自动重启（重启计数上限内）。
- Z3 缺席时系统照常运行：CAD 判定落 unknown（E5_NOT_AUDITABLE / notice 黄），永不误判绿。
- 语义 pin 沿袭（ℕ=Int≥1、/0=0、永不假绿）——见《v2-判定逻辑架构与扩展指南》§九。
- 注释中文写"为什么"；提交信息末尾 `Co-Authored-By: Claude Code <noreply@anthropic.com>`。
- 测试命令：server 包 `pnpm --filter @proof/server test`；core 包 `pnpm --filter @proof/core test`；全量 `pnpm -r test`。

## Review Focus

1. **子进程协议粘包**：stdin/stdout 按行 JSON——一次 write 多行或半行到达时解析必须正确（T2 按行缓冲测试钉）。
2. **守护进程死亡重启**：kill 子进程后下一个请求必须自动重启并成功应答，且**不丢请求**（T2 测试钉）。
3. **state 白名单不变量**：v2 check 的 state.allowedTheoremFns 不得超出题目 cfg（防伪造），ledger 其余字段结构校验（T3 测试钉）。
4. **结论组 AST 与定理输出模板 α 一致**（交接③）：例 2 结论组成员必须逐字按 nested_limit 输出形状书写——错一个量词排序证毕就判不过（T1 测试钉）。
5. **真 z3 缺席降级**：无 z3 环境下 v2 check 的 CAD 步落 E5_NOT_AUDITABLE 而非崩溃/挂起（T4 门控测试钉）。

---

### Task 1: 占位题 v2 题库数据（3 道 + 注册表）

**Files:**
- Create: `packages/curriculum-real/src/exercises-v2.ts`
- Modify: `packages/curriculum-real/src/index.ts`（追加导出）
- Test: `packages/curriculum-real/test/exercises-v2.test.ts`

**Interfaces:**
- Consumes: `@proof/core` 的 `initLedger`/`LedgerConfig`/`LedgerState`/builders。
- Produces（server 与 UI 消费）:
  ```ts
  export interface ExerciseV2 {
    id: string; title: string; statementZh: string;
    cfg: LedgerConfig;                    // conditionGroups / conclusionGroups / allowedTheoremFns
  }
  export function listV2Exercises(): ExerciseV2[]
  export function getV2Exercise(id: string): ExerciseV2 | undefined
  export function initV2Exercise(id: string): LedgerState   // initLedger(cfg)
  ```

**三道占位题内容（裁决 Q5 + spec §8.2，公式为笔误修正版）：**

1. `arch-from-sup`（用确界原理证明阿基米德性质）：
   - 题面：「对任意实数 x，存在自然数 n 使 x < n。」
   - conditionGroups: `[]`（无条件）
   - conclusionGroups: `[[fa('x','Real', ex('n','Nat', lt(vr('x','Real'), vr('n','Nat'))))]]`（∀x∃n x<n——与 T14 走查一致）
   - allowedTheoremFns: `['sup']`（**arc 禁用**——正是考点）
2. `app-sqrt2`（用确界原理证明 √2 的存在性）：
   - 题面：「存在正实数 x 使 x² = 2。」
   - conditionGroups: `[]`
   - conclusionGroups: `[[ex('x','Real', andS(gt(vr('x','Real'), num('0')), eqS({kind:'pow',base:vr('x','Real'),exp:num('2')}), num('2'))))]]`（∃x>0 ∧ x²=2；pow AST 按 C1 修复后的 matcher 已支持）
   - allowedTheoremFns: `['sup']`
3. `app-nested-common`（用闭区间套定理求 [0,1/n] 的公共点）：
   - 题面：「求区间列 Iₙ = [0, 1/n] 的公共点（即存在实数 a 属于每一个 Iₙ）。」
   - conditionGroups: `[]`（Iₙ 由构造语句创建，嵌套性由学生经判断语句/注意语句确立）
   - conclusionGroups: `[[fa('n','Nat', inA(vr('a','Real'), vr('Iₙ','IntvSeq')))]]`——**开形成员式，与 nested_limit 输出模板 `∀ℕ n, a∈Iₙ` 逐字同形**（终审交接③：结论组 AST 必须按定理输出模板书写；a 为自由变量，α 匹配 a.r 的断言闭包）
   - allowedTheoremFns: `['nested_limit']`

- [ ] **Step 1: 写失败测试**

```ts
import { describe, it, expect } from 'vitest';
import { listV2Exercises, getV2Exercise, initV2Exercise } from '../src/exercises-v2';
import { initLedger, assertedForm } from '@proof/core';
import { alphaEqualSym } from '@proof/core';
import { vr, num, fa, ex, lt, andS, gt, eqS, inA } from '@proof/core';

describe('占位题注册表', () => {
  it('三道题齐全且 id 唯一', () => {
    const ids = listV2Exercises().map((e) => e.id);
    expect(ids).toEqual(['arch-from-sup', 'app-sqrt2', 'app-nested-common']);
  });
  it('getV2Exercise 未知 id → undefined', () => {
    expect(getV2Exercise('nope')).toBeUndefined();
  });
});

describe('例 2 结论组与定理输出模板 α 一致（终审交接③）', () => {
  it('app-nested-common 结论组成员 = nested_limit 输出 a.r 的断言闭包', () => {
    const ex3 = getV2Exercise('app-nested-common')!;
    // 模拟定理产出：a.r 的公式即模板 `∀ℕ n, a∈Iₙ`（owner a，无 params）
    const aRForm = fa('n', 'Nat', inA(vr('a', 'Real'), vr('Iₙ', 'IntvSeq')));
    const member = ex3.cfg.conclusionGroups[0]![0]!;
    expect(alphaEqualSym(aRForm, member)).toBe(true);
  });
  it('initV2Exercise 返回空账本且带配置', () => {
    const st = initV2Exercise('app-nested-common');
    expect(st.cfg.allowedTheoremFns).toEqual(['nested_limit']);
    expect(st.order).toEqual([]);
  });
  it('arch-from-sup 白名单不含 arc（考点）', () => {
    const ex1 = getV2Exercise('arch-from-sup')!;
    expect(ex1.cfg.allowedTheoremFns).not.toContain('arc');
    expect(ex1.cfg.allowedTheoremFns).toContain('sup');
  });
});

describe('结论组 AST 可解析且形状正确', () => {
  it('app-sqrt2 结论 = ∃x>0 ∧ x²=2（pow AST）', () => {
    const ex2 = getV2Exercise('app-sqrt2')!;
    const m = ex2.cfg.conclusionGroups[0]![0]!;
    expect(m.kind).toBe('exists');
    expect(m.body.kind).toBe('and');
    const rhs = (m.body as { parts: { kind: string; args?: unknown[] }[] }).parts[1];
    expect(rhs!.kind).toBe('atom');
  });
  it('arch-from-sup 结论 = ∀x∃n(x<n)', () => {
    const m = getV2Exercise('arch-from-sup')!.cfg.conclusionGroups[0]![0]!;
    expect(m.kind).toBe('forall');
    expect(m.body.kind).toBe('exists');
  });
});
```

（`initV2Exercise` 内部 `initLedger(ex.cfg)`；`vr/num/fa/ex/lt/andS/gt/eqS/inA` 从 `@proof/core` 导入——builders 已再导出 gt/lt/le 等。）

- [ ] **Step 2: 运行确认失败**

Run: `pnpm --filter @proof/curriculum-real test`
Expected: FAIL（模块不存在）。

- [ ] **Step 3: 实现 `src/exercises-v2.ts`**

按 Interfaces 实现三个导出；公式用 builders 构造 AST（与测试导入一致）。三题的 conclusionGroups 成员必须**逐字**按上面公式（例 2 的开形成员是终审交接③的硬要求）。`curriculum-real` 的 package.json 若未依赖 `@proof/core` 需确认（v1 已依赖，无需改）。

- [ ] **Step 4: 运行确认通过**

Run: `pnpm --filter @proof/curriculum-real test && pnpm -r test`
Expected: 全绿零回归。

- [ ] **Step 5: Commit**

```bash
git add packages/curriculum-real/src/exercises-v2.ts packages/curriculum-real/src/index.ts packages/curriculum-real/test/exercises-v2.test.ts
git commit -m "feat(curriculum): v2 占位题数据——3 道题 + LedgerConfig 注册表（交接③：例 2 结论组按定理输出模板）

Co-Authored-By: Claude Code <noreply@anthropic.com>"
```

---

### Task 2: checker 守护进程（长驻子进程 + 行 JSON-RPC + 死亡重启）

**Files:**
- Create: `apps/server/src/checker-child.ts`（子进程入口）
- Create: `apps/server/src/checker-host.ts`（宿主：spawn + 按行缓冲 + 请求队列 + 重启）
- Test: `apps/server/test/checker-host.test.ts`

**Interfaces:**
- Produces:
  ```ts
  // checker-child.ts——子进程入口（tsx 运行）：stdin 按行收请求，stdout 按行回响应
  // 请求：{ id: string; op: 'init'; exerciseId: string } | { id: string; op: 'step'; state: LedgerState; step: LedgerStep }
  // 响应：{ id: string; ok: true; state: LedgerState; feedback: Feedback[]; usedPropIds?: string[] }
  //      | { id: string; ok: false; error: string }（未知题目/非法 op 等）
  export function handleRequest(msg: Req, registry: V2Registry): Resp   // 纯函数，可单测
  ```
  ```ts
  // checker-host.ts——宿主
  export interface CheckerHost {
    ready(): Promise<void>;                       // 子进程就绪（首次 spawn 完成）
    call(msg: Req): Promise<Resp>;                // 排队串行发请求；子进程死亡自动重启重发（重启上限 3 次/请求）
    dispose(): void;                              // 测试后关闭子进程
  }
  export function createCheckerHost(opts?: { command?: string; args?: string[] }): CheckerHost
  // 默认 command = process.execPath, args = ['--import','tsx', <checker-child.ts 路径>]
  ```

- [ ] **Step 1: 写失败测试**

```ts
import { describe, it, expect, afterAll } from 'vitest';
import { createCheckerHost } from '../src/checker-host';
import { handleRequest } from '../src/checker-child';
import { listV2Exercises } from '@proof/curriculum-real';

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
});

describe('checker-host（真子进程）', () => {
  const host = createCheckerHost();
  afterAll(() => host.dispose());
  it('ready 后 call init 成功', async () => {
    await host.ready();
    const r = await host.call({ id: 'a', op: 'init', exerciseId: 'arch-from-sup' });
    expect(r.ok).toBe(true);
  });
  it('子进程被杀后下一请求自动重启成功（Review Focus #2）', async () => {
    await host.ready();
    await host.call({ id: 'b', op: 'init', exerciseId: 'arch-from-sup' });
    host.killChildForTest();                       // 测试钩子：杀掉当前子进程
    const r = await host.call({ id: 'c', op: 'init', exerciseId: 'arch-from-sup' });
    expect(r.ok).toBe(true);                       // 自动重启并应答——请求不丢
  }, 20_000);
});
```

（`registry()` = 测试内构造的 { getV2Exercise } 注入；`killChildForTest` 为宿主的测试钩子方法。）

- [ ] **Step 2: 运行确认失败**

Run: `pnpm --filter @proof/server test`
Expected: FAIL（模块不存在）。

- [ ] **Step 3: 实现**

**`checker-child.ts`**（子进程入口，~40 行）：

```ts
// checker 子进程：stdin 按行 JSON 请求 → handleRequest → stdout 按行 JSON 响应
import { createInterface } from 'node:readline';
import { getV2Exercise } from '@proof/curriculum-real';
import { initLedger, createLedgerChecker, stubAuditor, createZ3Auditor } from '@proof/core';
import type { LedgerConfig, LedgerState, LedgerStep } from '@proof/core';

const z3Available = ... // 尝试 spawnSync('z3',['--version']).status===0（启动时探测一次，缺席用 stubAuditor——CAD 落 unknown，永不误判绿）
const auditor = z3Available ? createZ3Auditor({ timeoutMs: 3000 }) : stubAuditor;
const ledgers = new Map<string, LedgerState>();           // exerciseId → 当前账本（init 建立）

export function handleRequest(msg, registry): Resp { ... // init: initV2Exercise→ledgers.set；step: checker.step(ledgers.get(exerciseId), step)——exerciseId 从消息携带（msg.exerciseId） }
```

**注意两点**：①子进程需要持有**每题当前账本**（step 依赖上一步状态）——宿主每次 step 请求携带完整 `state`（无状态化，与 v1 API 同哲学），子进程**不持久化**，`handleRequest` 的 step 分支直接用消息里的 state；ledgers Map 仅 init 时返回初态用（或干脆 init 也无状态：请求带 exerciseId，返回 initLedger(ex.cfg)——**采用无状态版**，Map 删除）。②z3 探测：`spawnSync(process.env.Z3_PATH ?? 'z3', ['--version'])` 一次，结果缓存。

**`checker-host.ts`**（宿主，~80 行）：

```ts
// 长驻 checker 子进程宿主：spawn（tsx 跑 checker-child.ts）+ 按行缓冲 + 串行队列 + 死亡重启（每请求上限 3 次）
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { createInterface } from 'node:readline';

const CHILD = new URL('./checker-child.ts', import.meta.url).pathname;

export function createCheckerHost(opts: { command?: string } = {}) {
  let child: ChildProcess | null = null;
  const queue: Array<() => void> = [];
  let busy = false;
  const pending = new Map<string, { resolve: (r: Resp) => void; reject: (e: Error) => void; msg: Req; tries: number }>();

  function spawnChild(): void { ... spawn(process.execPath, ['--import', 'tsx', CHILD], { stdio: ['pipe','pipe','pipe'] }); 挂 readline('line') → 解析 JSON 按 id 分发 resolve；'close' → child=null，将所有 pending 标记待重试（重新入队）... }
  ...
}
```

**实现规格（执行者按此写全，测试钉行为）**：
- spawn 命令：`process.execPath` + `['--import', 'tsx', CHILD路径]`（与 dev 脚本同款 tsx 加载器；CHILD 路径用 `fileURLToPath(new URL('./checker-child.ts', import.meta.url))`）。
- **按行缓冲**：readline interface 逐行收，`JSON.parse` 后按 `msg.id` 分发到 pending Map——半行/多行由 readline 天然处理（Review Focus #1 的测试钉：一次 write 两行请求，两个响应都回来）。
- **串行队列**：`call()` 把请求排入队列，busy 时等待；发出后写 `JSON.stringify(msg)+'\n'` 到 stdin。
- **死亡重启**：`close` 事件且非 dispose → 对 pending 中的每个请求：tries<3 → 重新 spawnChild 并重发（同 id）；tries≥3 → reject ECheckerDead。**正在飞行的请求在子进程死亡时必然丢失响应——靠重发覆盖**（Review Focus #2）。
- `killChildForTest()`：`child.kill('SIGKILL')`（触发 close 重启逻辑——但 close 时 pending 的重发会立即对新子进程发请求 ✓）。
- `dispose()`：杀子进程、清 pending（reject 'disposed'）。

- [ ] **Step 4: 运行确认通过**

Run: `pnpm --filter @proof/server test`
Expected: PASS（含真子进程重启用例）；typecheck 0。

- [ ] **Step 5: Commit**

```bash
git add apps/server/src/checker-child.ts apps/server/src/checker-host.ts apps/server/test/checker-host.test.ts
git commit -m "feat(server): checker 守护进程——长驻子进程/行 JSON-RPC/死亡重启（Z3 移出事件循环）

Co-Authored-By: Claude Code <noreply@anthropic.com>"
```

---

### Task 3: v2 API 路由（三路由 + 校验）

**Files:**
- Modify: `apps/server/src/routes.ts`（追加 v2 三路由；v1 路由原样保留）
- Test: `apps/server/test/api-v2.test.ts`

**Interfaces:**
- Consumes: Task 1 题库注册表、Task 2 CheckerHost、`@proof/core` v2 导出（initLedger/createLedgerChecker 类型）。
- Produces:
  - `GET /api/v2/exercises` → `[{ id, title, statementZh }]`
  - `GET /api/v2/exercises/:id` → `{ id, title, statementZh, initialState: LedgerState, allowedTheorems: [{ id, zhName }] }`
  - `POST /api/v2/check` body `{ exerciseId, state: LedgerState, step: LedgerStep }` → judge 结果 `{ ok, state, feedback, usedPropIds? }`；校验失败 400。
  - routes 工厂接受宿主注入：`registerV2Routes(app, host: CheckerHost)`（测试注入假 host；生产接 Task 2 宿主）。

- [ ] **Step 1: 写失败测试**

```ts
import { describe, it, expect } from 'vitest';
import { buildApp } from './app-v2-test-utils';   // 构造 fastify 实例 + 假 host 注入（执行者写这个小工具）

const fakeHost = {
  ready: async () => {},
  call: async (msg: any) =>
    msg.op === 'init'
      ? { id: msg.id, ok: true, state: { order: [], props: {}, edges: [], vars: {}, branch: null, refutationTarget: null, cfg: {} } }
      : { id: msg.id, ok: true, state: null, feedback: [{ code: 'E5_NOT_AUDITABLE', severity: 'error', message: 'x' }], ok: false },
  dispose: () => {},
  killChildForTest: () => {},
};

describe('v2 API', () => {
  it('GET /api/v2/exercises 列三道占位题', async () => { ... expect(len).toBe(3) ... });
  it('GET /api/v2/exercises/:id 返回 initialState 与可用定理中文名', async () => { ... });
  it('POST /api/v2/check 转发宿主结果', async () => { ... 断言 feedback 透传 ... });
  it('state 缺分支 → 400', async () => { ... });
  it('allowedTheoremFns 越界 → 400（Review Focus #3 白名单不变量）', async () => { ... state.cfg.allowedTheoremFns 塞入未授权定理 ... });
});
```

（假 host 的 state 返回值要满足 v2 stateShapeOk 校验——LedgerState 全字段；执行者把校验器做成可独立导出的 `ledgerStateShapeOk`。）

- [ ] **Step 2: 运行确认失败**

Run: `pnpm --filter @proof/server test`
Expected: 新文件 FAIL（路由不存在）。

- [ ] **Step 3: 实现**

`routes.ts` 追加 `registerV2Routes(app, host)`；`index.ts` 组装真实宿主（createCheckerHost()）并注册。校验：exerciseId 存在（listV2Exercises）、LedgerState 形状（props/edges/vars/order/branch/refutationTarget/cfg 全字段类型核对——`ledgerStateShapeOk` 导出自 routes.ts 供测试）、**state.cfg.allowedTheoremFns ⊆ 题库 allowedTheoremFns**（白名单不变量——注意 state 里的 cfg 也可能被伪造，以**题库** cfg 为准校验 state.cfg 与 state 内所有产物）。

- [ ] **Step 4: 运行确认通过**

Run: `pnpm --filter @proof/server test && pnpm -r test`
Expected: 全绿零回归（v1 api.test 不变）。

- [ ] **Step 5: Commit**

```bash
git add apps/server/src/ apps/server/test/api-v2.test.ts
git commit -m "feat(server): v2 API 三路由——题目/初始账本/检查（白名单不变量校验）

Co-Authored-By: Claude Code <noreply@anthropic.com>"
```

---

### Task 4: API 级全程走查验收（真 z3 门控）+ 部署文档补全

**Files:**
- Create: `apps/server/test/cad-walkthrough-api.test.ts`
- Modify: `deploy/deploy.md`（checker 守护进程说明补全）

**Interfaces:**
- Consumes: Task 2/3 全部。
- Produces: 验收测试（真 z3 门控）：经 `/api/v2/check` 逐步走查**例 2 全程**（构造 → 嵌套性判断（真 z3 判绿）→ nested_limit → 证毕 OK_PROVED）+ 例 1 前半（反证开枝）。无 z3 → skip。

- [ ] **Step 1: 写测试（真 z3 门控 describe.skipIf）**

测试体：fastify inject 依次发——init（arch/nested 题目）→ construct `ints Iₙ=[0,1/n]` → decl `lem N = ∀ℕ n, Iₙ₊₁⊂Iₙ` → judge `Iₙ.init ⟹ N`（**断言 N 绿 + cad-verified——真 z3 判定的端到端证据**）→ theoremFn nested_limit → 证毕 OK_PROVED。每步断言 `ok` 与关键颜色。无 z3 → describe.skipIf 跳过（CI 兼容）。

- [ ] **Step 2: 运行确认通过（真 z3 门控）**

Run: `pnpm --filter @proof/server exec vitest run test/cad-walkthrough-api.test.ts`
Expected: 有 z3 → PASS；无 z3 → skip。

- [ ] **Step 3: 部署文档补全**

`deploy/deploy.md` 的 z3 节后追加：checker 守护进程说明（tsx 子进程、按需自动重启、Z3_PATH 透传、死亡重启语义）。

- [ ] **Step 4: 全量确认**

Run: `pnpm -r test`
Expected: 全绿零回归。

- [ ] **Step 5: Commit**

```bash
git add apps/server/test/cad-walkthrough-api.test.ts deploy/deploy.md
git commit -m "test(server): API 级例 2 全程走查（真 z3 门控）+ 守护进程部署说明

Co-Authored-By: Claude Code <noreply@anthropic.com>"
```

---

## 交付说明（完成后呈报）

1. 本计划交付 ③a（后端 + 数据 + 验收）；③b（三栏 UI + 软键盘 + 浏览器 e2e）在 ③a 合入后按实际 API 出计划。
2. 交接③核销：例 2 结论组按定理输出模板逐字书写（T1 测试钉死）。
3. 硬约束核销：Z3 同步阻塞已移出事件循环（长驻子进程 + 串行队列）。
4. 遗留：daemon 的 tsx 加载依赖与 dev/prod 脚本一致性（prod 构建若切换 tsc 编译产物需同步改 spawn 参数）。
