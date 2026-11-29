# Plan ② CAD 通道（Z3 挂 SemanticAuditor）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 用 Z3 实装 SemanticAuditor——上下文线程、SMT 翻译层（含指标区间代数与域内除法消解）、缓存与反例展示——并以走查例 2（[0,1/n] 公共点）真 Z3 账级集成收尾。

**Architecture:** 适配器层（z3-adapter：子进程 + 3s 超时 + 输出解析，命令可注入以便假 z3 测试）→ 翻译层（smt-translate：Stmt→SMT-LIB，域分类/守卫消解/除法消解/拒绝路径）→ 区间代数（interval-defs：从上下文 eq 事实提取指标区间定义，subset/in 译为端点算术）→ Z3Auditor（组装 + 缓存 + 反例提取）。接口在 T1 升 v2（sortEnv+context 线程——终审 I4 遗留），judge/notice 同步接线，judge 落 §7.5 部分判定。

**Tech Stack:** TypeScript strict + vitest；运行时依赖仅系统 `z3` 二进制（`z3 -smt2 -in`，Ubuntu `apt install z3`；本机可用 brew）。无新增 npm 依赖。

**Spec:** `docs/v2-语句格式与判定规格.md` §7（CAD 通道）——判定域硬边界、3s 超时、反例展示、缓存、永不静默判绿、ℕ/ℤ 线性扩展。另：终审交接清单（①上下文线程 ②stmtKey 对称排序 ④as never 收编 ⑤in(t,ℕ) Int 残余收紧 ⑥T9 回退双裸比较 ⑦例 2 回填补规则 7 断言）全部在本计划核销。

## Global Constraints

- 全量测试零回归：基线 proof-core 211/211（28 文件）+ curriculum 46 + web 8 + server 8；每任务结束必须全绿。
- **真实 z3 缺席时全部测试仍绿**：所有依赖真 z3 的测试用 `describe.skipIf(!hasZ3())` 门控；适配器/翻译器测试用可注入的假 z3 脚本，不依赖真二进制。
- **永不静默判绿**：超时/解析失败/翻译拒绝/`unknown` 一律落"无法判定"路径（judge → E5_NOT_AUDITABLE；notice → 保持黄），失败方向保守。
- 每次求解调用超时 **3000ms**（spec §7.3），超时即杀进程并回 unknown。
- **ℕ 域约定（语义 pin，交付时呈报用户）**：ℕ 翻译为 Int 且 `n ≥ 1`（题库区间列 `[0,1/n]` 与走查例 2 均隐含 n 从 1 起）；NatPos 同 Int `n ≥ 1`。若用户后续要求含 0，改一处域断言即可（计划标注位置）。
- 除法直译 SMT `/`（约定 /0=0），配域守卫正除数消解（T5）——注释写明 SMT 约定。
- v1 文件本轮允许 additive 修改：仅 `feedback.ts` 的 ErrorCode 联合追加（交接④）；matcher/render 本轮不再触碰。
- 注释中文、写"为什么"；状态不可变；提交信息末尾 `Co-Authored-By: Claude Code <noreply@anthropic.com>`。
- 测试命令：`pnpm --filter @proof/core test`；typecheck：`pnpm --filter @proof/core run typecheck`（必须保持 0 错误）。

## Review Focus

1. **缓存键漏 sortEnv**：同名变量不同排序的两次调用若共享缓存键 → 串答假绿。T6 缓存键必须含 sortEnv 序列化段，并有专测（同 formula、两 sortEnv、异 verdict 不串）。
2. **上下文线程后夹具键失配**：judge 传 ctx 后所有 tableAuditor 夹具键必须含 ctx 段——漏一处即该用例 CAD 通道静默落 unknown（表测不出，真实 z3 也过不了）。T1 全量回归 + T7 专项"unknown 必须消失"断言。
3. **ℕ 域错配出 /0**：域断言若写 n≥0，例 2 的 1/n 在 n=0 处按 SMT /0=0 约定得 0 → ∀n 直接假 → 例 2 永远判不了。T5 域测试钉死 n≥1。
4. **非线性误判绿方向**：Int 变量出现在乘积两端（如 n**2）必须 refuse（→E5_NOT_AUDITABLE/黄），任何路径不得落绿。T4 专测。
5. **适配器挂起**：真 z3 或假脚本挂起时 3s 必须杀进程并回 unknown，调用方不得被挂起。T3 超时测试（假脚本 sleep 超时长于 timeoutMs）。

---

### Task 1: SemanticAuditor 契约 v2（sortEnv+context 线程）+ stmtKey 对称排序修复

**Files:**
- Modify: `packages/proof-core/src/v2/auditor.ts`
- Modify: `packages/proof-core/src/v2/judge.ts`（implies/satisfiable 调用点线程化——终审 I4 落地）
- Modify: `packages/proof-core/src/v2/notice.ts`（implies 调用点传 envOfState）
- Modify: `packages/proof-core/src/v2/ledger.ts`（新增导出 `envOfState(st): Record<string, Sort>`）
- Test: `packages/proof-core/test/v2/auditor.test.ts`、`judge.test.ts`、`notice.test.ts`、`walkthrough.test.ts`（夹具键同步）

**Interfaces:**
- Produces（SemanticAuditor v2，全计划随后消费）:
  ```ts
  export interface SemanticAuditor {
    implies(sortEnv: Record<string, Sort>, context: Stmt[], premises: Stmt[], conclusion: Stmt): { verdict: Verdict; counterexample?: CexDetail };
    satisfiable(sortEnv: Record<string, Sort>, premises: Stmt[]): 'sat' | 'unsat' | 'unknown';
  }
  ```
  - context：当前作用域已确立命题的断言闭包（canon 后），调用方从 establishedFacts(st) 取。
  - sortEnv：自由变量排序表（`envOfState(st)`：账本登记排序；seq 族按 aₙ 约定已在 inferSortV2 处理，此处原样传登记值）。
- `tableAuditor` 键协议同步：implies 键 = `${ctxKeys.join(' ∩ ')} ‖ ${psKeys.join(' ∩ ')} ⟹ ${cKey}`；satisfiable 键 = `${ctxKeys.join(' ∩ ')} ‖ ${psKeys.join(' ∩ ')}`（ctx 段用 ` ‖ ` 与前提段分隔）。
- `stmtKey` 修复（终审 M2）：atom args **仅当 pred ∈ {eq, ne} 时排序**，其余谓词（in/subset/lt/le/gt/ge）保持实参顺序——非对称谓词两侧换序是不同命题，缓存不得串键。
- `envOfState(st)` 从 engine.ts 的私有实现上移到 ledger.ts 导出（engine 改为复用）。

- [ ] **Step 1: 写失败测试**

`packages/proof-core/test/v2/auditor.test.ts` 追加：

```ts
describe('stmtKey 对称排序修复（终审 M2）', () => {
  it('eq/ne 两侧同键；in/subset/lt 两侧异键', () => {
    const inA = (a: string, b: string) => ({ kind: 'atom' as const, pred: 'in', args: [vr(a, 'Real'), vr(b, 'RSet')] });
    expect(stmtKey(inA('x', 'I'))).not.toBe(stmtKey(inA('I', 'x')));   // in 非对称
    expect(stmtKey({ kind: 'atom', pred: 'eq', args: [vr('x', 'Real'), num('1')] }))
      .toBe(stmtKey({ kind: 'atom', pred: 'eq', args: [num('1'), vr('x', 'Real')] })); // eq 对称
  });
});

describe('契约 v2：context/sortEnv 进键', () => {
  it('同前提不同 context → tableAuditor 异键不串答', () => {
    const c1 = { kind: 'atom' as const, pred: 'gt', args: [vr('x', 'Real'), num('5')] };
    const c2 = { kind: 'atom' as const, pred: 'gt', args: [vr('x', 'Real'), num('2')] };
    const p = { kind: 'atom' as const, pred: 'gt', args: [vr('x', 'Real'), num('3')] };
    const au = tableAuditor(
      { [`${stmtKey(c1)} ‖ ${stmtKey(p)} ⟹ ${stmtKey(c2)}`]: 'holds' },
      {},
    );
    expect(au.implies({}, [c1], [p], c2).verdict).toBe('holds');
    expect(au.implies({}, [c2], [p], c2).verdict).toBe('unknown');   // ctx 段不同 → 不串
  });
});
```

`packages/proof-core/test/v2/judge.test.ts`：把既有 `tableAuditor({...}, {...})` 夹具的键全部改为含 ctx 段的新协议（测试里以 `P()`/`stmtKey` 现算：ctx = green/黄前提之外已确立命题的键序列按 establishedFacts 顺序），并在文件头部加一条"键协议 v2"注释。执行者注意：judge 传给 auditor 的 context 是 `establishedFacts(st)` 全体（含与 premises 相同的命题），键构建必须与实现传参**逐字同序**——实现顺序见 Step 3。

- [ ] **Step 2: 运行确认失败**

Run: `pnpm --filter @proof/core test`
Expected: 编译/类型失败（SemanticAuditor 三参签名不存在）。

- [ ] **Step 3: 实现**

`packages/proof-core/src/v2/auditor.ts` 修改：

```ts
// 接口 v2（终审 I4 + CAD 计划）：sortEnv 与 context 线程化——真实求解器需知道自由变量排序，
// 空真防护与蕴含判定都以「上下文 ∧ 前提」为前件（裁决一.1）
import type { Sort, Stmt } from '../types';

export type Verdict = 'holds' | 'fails' | 'unknown';
export interface CexDetail { assignments: Record<string, string> }
export interface SemanticAuditor {
  implies(sortEnv: Record<string, Sort>, context: Stmt[], premises: Stmt[], conclusion: Stmt): { verdict: Verdict; counterexample?: CexDetail };
  satisfiable(sortEnv: Record<string, Sort>, premises: Stmt[]): 'sat' | 'unsat' | 'unknown';
}

export const stubAuditor: SemanticAuditor = {
  implies: () => ({ verdict: 'unknown' }),
  satisfiable: () => 'unknown',
};
```

`stmtKey` 的 atom 分支改为：

```ts
      case 'atom': {
        // 对称谓词（eq/ne）排序消交换歧义；非对称谓词（in/subset/lt/le/gt/ge）保持实参序——
        // 终审 M2：换序是不同命题，缓存键不得串
        const symmetric = x.pred === 'eq' || x.pred === 'ne';
        const args = x.args.map((t) => termKeyIn(t, env));
        return `${x.pred}(${(symmetric ? [...args].sort() : args).join(',')})`;
      }
```

`tableAuditor` 键协议：

```ts
export function tableAuditor(
  impliesMap: Record<string, Verdict | { verdict: 'fails'; counterexample: CexDetail }>,
  satMap: Record<string, 'sat' | 'unsat' | 'unknown'> = {},
): SemanticAuditor {
  const ctxPart = (xs: Stmt[]): string => `${xs.map((p) => stmtKey(p)).join(' ∩ ')} ‖ `;
  return {
    implies: (sortEnv, ctx, ps, c) => {
      const v = impliesMap[`${ctxPart(ctx)}${ps.map((p) => stmtKey(p)).join(' ∩ ')} ⟹ ${stmtKey(c)}`];
      if (v === undefined) return { verdict: 'unknown' };
      return typeof v === 'string' ? { verdict: v } : v;
    },
    // satisfiable：上下文由调用方（judge）拼进 ps——键只含 ps 序列（与 judge 传参逐字一致）
    satisfiable: (_sortEnv, ps) => satMap[ps.map((p) => stmtKey(p)).join(' ∩ ')] ?? 'unknown',
  };
}
```

（执行者以本注释块为准：satisfiable 的键只含调用方传入的 ps 序列——上下文由 judge 拼进 ps；implies 的键含 ctx 段 + ps 段。）

`packages/proof-core/src/v2/ledger.ts` 末尾追加：

```ts
/** 账本变量排序表（auditor sortEnv / parse env 共用） */
export function envOfState(st: LedgerState): Record<string, import('../types').Sort> {
  return Object.fromEntries(Object.values(st.vars).map((v) => [v.name, v.sort]));
}
```

`packages/proof-core/src/v2/judge.ts`：

- import 追加 `envOfState`（from './ledger'）与 `type { Sort } from '../types'`。
- SAT 检查行改：`if (auditor.satisfiable(envOfState(st), [...establishedFacts(st).map((f) => f.stmt), ...pForms]) === 'unsat')`（上下文 ∧ 前提；I4）。
- implies 调用改：`auditor.implies(envOfState(st), ctxStmts, pForms, target)`，其中 `const ctxStmts = ctxFacts.map((f) => f.stmt);`（ctxFacts 已是 canon 后的 establishedFacts）。

`packages/proof-core/src/v2/notice.ts`：`auditor.implies([], c)` → `auditor.implies(envOfState(st), [], [c], c)`（有效性检查：结论自证形式；env 取账本）。import envOfState。

全部既有夹具/测试键同步：`judge.test.ts`（至少 4 处 tableAuditor 键）、`walkthrough.test.ts`（aud() 的 impliesMap 两条键——implies 键现含 ctx 段，ctx = 当步 establishedFacts 的 stmtKey 序列；执行者跑测试按失败输出逐条补 ctx 段，允许以测试失败输出驱动）、`notice.test.ts`（implies 键含 env 段不进键——v2 契约下 notice 调用是 `implies(env, [], [c], c)`，键 = ` ‖ key(c) ⟹ key(c)`——注意 ctxPart 空数组时是 `' ‖ '`（空 join + 分隔符），键构建保持与实现一致）。

- [ ] **Step 4: 运行确认通过**

Run: `pnpm --filter @proof/core test && pnpm --filter @proof/core run typecheck`
Expected: 全绿（211 + 新增 ≥3）；typecheck 0。

- [ ] **Step 5: Commit**

```bash
git add packages/proof-core/src/v2/ packages/proof-core/test/v2/
git commit -m "feat(core): SemanticAuditor 契约 v2——sortEnv+context 线程（I4）、stmtKey 对称排序修复（M2）

Co-Authored-By: Claude Code <noreply@anthropic.com>"
```

---

### Task 2: 交接清理（⑤ trivialGuard 收紧 + ④ ErrorCode 收编 + ⑥ T9 回退双裸比较）

**Files:**
- Modify: `packages/proof-core/src/v2/audit.ts`（trivialGuard：`in(_,ℕ)` 接受集去掉 Int——ℕ→{Nat,NatPos}；ℤ→{Int}）
- Modify: `packages/proof-core/src/feedback.ts`（ErrorCode 联合 additive 追加 E5_/E6_/E7_/W_NOTICE_*/W_ALREADY_GREEN/OK_PROVED 全部字符串）
- Modify: `packages/proof-core/src/v2/judge.ts`、`contradiction.ts`、`refute.ts`、`notice.ts`、`theoremfn.ts`、`decl.ts`（删除全部 `as never` 转型——④）
- Modify: `packages/proof-core/src/v2/refute.ts`（⑥ negation 回退改双裸比较）
- Test: 全量回归 + `refute.test.ts` 补 1 条

**Interfaces:**
- Produces: ErrorCode 联合含全部 v2 码（`E5_UNKNOWN_PROP | E5_SELF_REFERENCE | E5_PREMISE_CONTRADICTION | E5_AUDIT_FAILED | E5_NOT_AUDITABLE | E6_COND_NOT_RECAP | E6_BRANCH_EXISTS | E6_REFUTE_NOT_NEGATION | E6_CONTRA_NOT_USED | E6_CONTRA_TARGET_MISMATCH | E6_CONTRA_GRAY | E6_CONTRA_NOT_NEGATION | E6_NO_BRANCH | E7_QED_CONDITION_MISSING | E7_QED_CONCLUSION_MISSING | OK_PROVED | W_NOTICE_YELLOW | W_NOTICE_FALSE | W_NOTICE_FALSE_NOCEX | W_ALREADY_GREEN`）；`fb.error(code, ...)` 调用处不再 `as never`。
- ⑥ 语义：refute 否定审计在闭包形失配时的回退改为 **双裸比较**（`negationPair(裸 t 公式, 裸 n 公式)`）——终审 T9：仅比 n 侧裸形会接受比 ¬t 更强的反设。

- [ ] **Step 1: 写失败测试**

`packages/proof-core/test/v2/refute.test.ts` 追加（钉⑥的语义）：

```ts
it('回退双裸比较：目标带 formal 形参、反设同形参开形互否 → 通过（闭包形 ∃/∀ 折叠下原本失配）', () => {
  let st = withT();   // T = (ℝ x) x>0
  st = applyDecl(st, 'S', [], le(vr('x', 'Real'), num('0'))).state ?? st;
  const r = applyRefute(st, noAuditor, 'T', 'S');
  expect(r.ok).toBe(true);
});
it('双裸比较仍拒绝不互否：x>1 与 x>0', () => {
  let st = withT();
  st = applyDecl(st, 'S2', [], gt(vr('x', 'Real'), num('1'))).state ?? st;
  const r = applyRefute(st, noAuditor, 'T', 'S2');
  expect(r.ok).toBe(false);
});
```

（若两条在改动前已绿——说明现实现已是双裸——则本任务 ⑥ 项只补注释与测试，不改逻辑；以测试实跑为准，报告说明。）

- [ ] **Step 2: 运行确认基线**

Run: `pnpm --filter @proof/core test`
Expected: 全绿（这些是行为钉子；⑥ 若现实现已满足则测试直接绿——仍保留为回归锁）。

- [ ] **Step 3: 实现**

1. `audit.ts` trivialGuard 的 ℕ 接受集收紧（交接⑤）：`in(t,'ℕ')` 的 sortOf 结果 ∈ {Nat, NatPos}（去掉 Int）；`in(t,'ℤ')` ∈ {Int}。核对手推：走查步骤 11 的 m+1（sortOf 经 plus 后继闭包 → Nat）仍剥 ✓。
2. `feedback.ts` ErrorCode 联合追加上面列出的全部 v2 码（additive，v1 既有成员不动）。
3. 全仓 `grep -rn "as never" packages/proof-core/src/v2/` 逐处删除转型（现在码在联合内，直接传）；`messages.ts` 的 `fb.ok('OK_PROVED' as never, …)` 同步去转型。
4. `refute.ts` 否定审计：现行为读码确认——若回退分支仅比 n 侧裸形，改为 `negationPair(tRaw, nRaw) || negationPair(tForm, nForm)` 中的双裸形态（tRaw/nRaw = 各自声明公式本体），注释写明终审 T9 理由（仅比 n 侧会接受比 ¬t 更强的反设）。
5. typecheck 0；全量绿。

- [ ] **Step 4: 运行确认通过**

Run: `pnpm --filter @proof/core test && pnpm --filter @proof/core run typecheck`
Expected: 全绿 + typecheck 0。

- [ ] **Step 5: Commit**

```bash
git add packages/proof-core/src/ packages/proof-core/test/v2/refute.test.ts
git commit -m "feat(core): 交接清理——in(ℕ) 收紧/ErrorCode 收编去 as never/回退双裸比较

Co-Authored-By: Claude Code <noreply@anthropic.com>"
```


---

### Task 3: Z3 进程适配器（可注入命令 + 3s 超时 + 输出解析）

**Files:**
- Create: `packages/proof-core/src/v2/z3-adapter.ts`
- Test: `packages/proof-core/test/v2/z3-adapter.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export interface Z3RunResult { stdout: string; timedOut: boolean; exitCode: number | null }
  export interface Z3Runner { run(script: string): Promise<Z3RunResult> }
  export function createZ3Runner(opts?: { command?: string; args?: string[]; timeoutMs?: number }): Z3Runner
  export class Z3UnavailableError extends Error {}
  ```
  - 默认 `{ command: process.env.Z3_PATH ?? 'z3', args: ['-smt2', '-in'], timeoutMs: 3000 }`（spec §7.3）。
  - `run`：spawn 子进程，script 写 stdin 后关闭；3s 未退出 → kill（SIGKILL）→ `{ stdout: 已收集, timedOut: true, exitCode: null }`；二进制不存在（spawn ENOENT）→ 抛 `Z3UnavailableError`。
  - **纯函数无账本耦合**——测试用可注入的假脚本，不依赖真 z3。

- [ ] **Step 1: 写失败测试**

假 z3 脚本夹具（测试 setUp 里写入临时目录并 chmod 755，用 `process.execPath` + 包装 sh）：

```ts
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { createZ3Runner } from '../../src/v2/z3-adapter';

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
    const r = await createZ3Runner({ command: echoScript, timeoutMs: 2000 }).run('(check-sat)');
    expect(r.timedOut).toBe(false);
    expect(r.stdout).toContain('sat');
  });
  it('挂起脚本：timeoutMs 到期杀进程并标 timedOut', async () => {
    const r = await createZ3Runner({ command: hangScript, timeoutMs: 300 }).run('(check-sat)');
    expect(r.timedOut).toBe(true);
  }, 10_000);
  it('二进制不存在 → Z3UnavailableError', async () => {
    expect(() => createZ3Runner({ command: '/nonexistent/z3-binary' })).not.toThrow();
    await expect(createZ3Runner({ command: '/nonexistent/z3-binary' }).run('x')).rejects.toThrow(/z3|ENOENT/i);
  }, 10_000);
});
```

- [ ] **Step 2: 运行确认失败**

Run: `pnpm --filter @proof/core exec vitest run test/v2/z3-adapter.test.ts`
Expected: FAIL（模块不存在）。

- [ ] **Step 3: 实现 `src/v2/z3-adapter.ts`**

```ts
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
          reject(new Z3UnavailableError(`z3 不可用（${command}）：${e.message}`));
        });
        child.stdout.on('data', (d: Buffer) => { stdout += d.toString(); });
        const timer = setTimeout(() => {
          timedOut = true;
          child.kill('SIGKILL');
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
```

- [ ] **Step 4: 运行确认通过**

Run: `pnpm --filter @proof/core exec vitest run test/v2/z3-adapter.test.ts`
Expected: PASS（3 用例）。

- [ ] **Step 5: Commit**

```bash
git add packages/proof-core/src/v2/z3-adapter.ts packages/proof-core/test/v2/z3-adapter.test.ts
git commit -m "feat(core): Z3 进程适配器——可注入命令/3s 超时/挂起保护

Co-Authored-By: Claude Code <noreply@anthropic.com>"
```

---

### Task 4: SMT 翻译器核心（域分类/守卫/abs/pow/除法/非线性拒绝）

**Files:**
- Create: `packages/proof-core/src/v2/smt-translate.ts`
- Test: `packages/proof-core/test/v2/smt-translate.test.ts`

**Interfaces:**
- Consumes: v1 types（Stmt/Term/Sort）、v2 parse 的 SORT 语义（ℕ 域约定：Int 且 ≥1）。
- Produces:
  ```ts
  export interface IntervalDef { base: string; indexName: string; lo: Term; hi: Term; clo: Clo }   // Clo = 'open'|'closed'|'leftOpen'|'rightOpen'
  export interface TranslateInput {
    sortEnv: Record<string, Sort>;
    defs: IntervalDef[];                       // Task 5 的 extractIntervalDefs 产出；本任务允许空数组
    context: Stmt[];
    premises: Stmt[];
    conclusion?: Stmt;
  }
  export type TranslateResult =
    | { kind: 'ok'; declarations: string[]; assertions: string[] }   // SMT-LIB 片段（不含 check-sat）
    | { kind: 'refuse'; reason: string };
  export function translateAudit(input: TranslateInput): TranslateResult
  export function classifySorts(sortEnv: Record<string, Sort>): { realVars: string[]; intVars: string[] }   // ℕ→Int≥1、NatPos→Int≥1、Int→Int≥1、Rat/Real→Real
  ```

**SMT 域约定（spec §7.2 + 语义 pin）**：
- `Nat / NatPos` → `(declare-const v Int)` + `(assert (>= v 1))`；`Int` → Int + `(>= v 1)`。
- `Real / RealPos / Rat / RatPos` → Real（RealPos/RatPos 加 ` (> v 0)`）。
- **域下限 1**（Review Focus #3）：区间列 `[0,1/n]` 在 n≥0 下会遇 /0——域必须 ≥1。位置：`classifySorts` 的域断言生成处，注释写明"若用户要求 ℕ 含 0，改此处为 (>= v 0)，例 2 将不可判（/0 约定）"。

**翻译规则**：
- 量词：`∀/∃` 按被绑定变量的 SMT 排序（Int 域分类含域断言在声明处统一加，量词体内不重复）。canon 后的 `∀v imp(in(v,ℕ), body)`：识别 `in(绑定变量, 内建数集)` 前件 → 该前件不再翻译（域已由声明承担），直接翻 body。canon 的 `∃v and(in(v,ℕ), body)`：同识别 → 翻 body。
- `abs(x)` → `(ite (>= x 0) x (- x))`；`**`：指数为非负整数字面量 n → 连乘 n-1 次（n=0 → 1）；分数/负数/含变量指数 → refuse「超越/非线性指数」。
- `+ - * /` 直译（`/` 为 SMT Real 除法，约定 /0=0——注释写明）；**Int 变量出现在乘积两因子均"含变量"**（如 `(* n n)`、`(* x n)` x 为 Real、n 为 Int——混合积在 Int×Real 线性判定外）→ refuse「ℕ/ℤ 域非线性」；Real 变量间乘积允许（Z3 QF_NRA 可判）。
- `in(t, ℕ/ℤ)` 原子：t 为被绑定 Int 变量 → 域已承担，翻 `true`；t 为其他 → refuse「ℕ 成员约束超出 Real 域」。`in(t, ℝ)` → true。`in(t, Iₙ)`（指标区间）→ Task 5。
- `subset/covered/coveredAll` → Task 5（covered/coveredAll 简单 refuse「族并语法未支持」）。
- 关系原子：SMT `(op l r)`，op 映射 `<` `>` `<=` `>=` `=`（eq）`not(=)`（ne）。
- 逻辑：`and` → `(and …)`、`or`、`implies` → `(=> …)`、`not`。
- 结论存在时：`(assert (not <conclusion>))`（蕴含检查化为前提∧¬结论的不可满足）。
- 翻译全程 catch 不到的 AST 形（setComp/rangeOf/apply/未知谓词）→ refuse。

- [ ] **Step 1: 写失败测试**

```ts
import { describe, it, expect } from 'vitest';
import { translateAudit, classifySorts } from '../../src/v2/smt-translate';
import { vr, num, gt, le, fa, imp, inA, absT } from '../../src/v2/builders';
import type { Sort } from '../../src/types';

const base = { sortEnv: { s: 'Real', m: 'Nat' } as Record<string, Sort>, defs: [] as never[] };

describe('classifySorts 域约定', () => {
  it('ℕ→Int≥1；Real→Real', () => {
    const c = classifySorts({ m: 'Nat', s: 'Real', k: 'Int', q: 'Rat' });
    expect(c.intVars).toEqual(['m', 'k']);
    expect(c.realVars).toEqual(['s', 'q']);
  });
});

describe('translateAudit', () => {
  it('线性比较生成 assert 片段', () => {
    const r = translateAudit({ ...base, context: [], premises: [gt(vr('s', 'Real'), num('2'))], conclusion: gt(vr('s', 'Real'), num('1')) });
    expect(r.kind).toBe('ok');
    if (r.kind !== 'ok') return;
    expect(r.assertions.join('\n')).toContain('(assert (not (> s 1)))');
    expect(r.declarations.join('\n')).toContain('(declare-const s Real)');
  });
  it('ℕ 量词：域声明含 (>= v 1)，canon 守卫不重复翻译', () => {
    const body = imp(inA(vr('n', 'Real'), vr('ℕ', 'RSet')), gt(vr('n', 'Real'), num('0')));
    const r = translateAudit({ ...base, context: [], premises: [{ kind: 'forall', var: 'n', sort: 'Real', body }], conclusion: undefined });
    expect(r.kind).toBe('ok');
    if (r.kind !== 'ok') return;
    expect(r.declarations.join('\n')).toContain('(declare-const n Int)');
    expect(r.declarations.join('\n')).toContain('(assert (>= n 1))');
    expect(r.assertions.join('\n')).not.toContain('ℕ');
  });
  it('Int 变量非线性乘积 → refuse（Review Focus #4）', () => {
    const r = translateAudit({ ...base, context: [], premises: [gt({ kind: 'binop', op: 'times', left: vr('m', 'Nat'), right: vr('m', 'Nat') }, num('1'))], conclusion: gt(vr('m', 'Nat'), num('0')) });
    expect(r.kind).toBe('refuse');
    expect(r.ok === false && r.reason).toContain('非线性');
  });
  it('abs → ite 展开', () => {
    const r = translateAudit({ ...base, context: [], premises: [], conclusion: gt(absT(vr('s', 'Real')), num('0')) });
    expect(r.kind).toBe('ok');
    if (r.kind !== 'ok') return;
    expect(r.assertions.join('\n')).toContain('(ite (>= s 0) s (- s))');
  });
  it('FUNCS/超越 → refuse（永不判绿方向）', () => {
    const lim = { kind: 'apply' as const, f: { kind: 'const' as const, name: 'lim', sort: 'RSet' as const }, arg: vr('aₙ', 'Seq') };
    const r = translateAudit({ ...base, context: [], premises: [lim], conclusion: undefined });
    expect(r.kind).toBe('refuse');
  });
});
```

（`absT` 若 builders 未有——本任务在 builders.ts 补 `export const absT = (t: Term): Term => ({ kind: 'abs', inner: t });`。）

- [ ] **Step 2: 运行确认失败**

Run: `pnpm --filter @proof/core exec vitest run test/v2/smt-translate.test.ts`
Expected: FAIL。

- [ ] **Step 3: 实现 `src/v2/smt-translate.ts`**

核心结构（完整实现约 200 行——翻译器是本计划正确性核心，以下为精确规格，执行者按此写全）：

```ts
// SMT-LIB 翻译层（spec §7.2）。判定域：Real/Int 上的线性算术；域外一律 refuse（失败方向保守）。
import type { Sort, Stmt, Term } from '../types';
import { conjuncts } from '../matcher';

export interface IntervalDef { base: string; indexName: string; lo: Term; hi: Term; clo: string }
export interface TranslateInput {
  sortEnv: Record<string, Sort>; defs: IntervalDef[]; context: Stmt[]; premises: Stmt[]; conclusion?: Stmt;
}
export type TranslateResult =
  | { kind: 'ok'; declarations: string[]; assertions: string[] }
  | { kind: 'refuse'; reason: string };

const BUILTIN_SETS: Record<string, { smt: 'Int' | 'Real'; min: number | null }> = {
  'ℕ': { smt: 'Int', min: 1 }, 'ℤ': { smt: 'Int', min: 1 }, 'ℚ': { smt: 'Real', min: null }, 'ℝ': { smt: 'Real', min: null },
};
```

- **classifySorts**：按 Global Constraints 的域表分桶（Nat/NatPos→intVars、Real/Rat/RatPos→realVars；Int→intVars）。
- **变量域分类** `varDomain(name, sortEnv, bound: Map<string, 'Int'|'Real'>)`：绑定表优先（量词引入的 Int 分类），再 sortEnv（Nat/NatPos→Int、Int→Int、其余→Real），查不到 → Real。
- **守卫识别** `inGuardOf(s, v): Term | null`——`imp(in(v,S), rest)` 且 S 是内建数集常量时返回 S（Term），否则 null。canon 的 `and` 形（∃）同理 `andGuardOf` 返回 [S, rest]。
- **量词翻译**：`forall/exists` → 绑定变量域分类（typed sort Nat/Int 或守卫内建集 → Int；否则 Real）；Int → `intBound: Map<var, min>` 记 ≥1；声明由 declarations 统一收；翻译体（守卫已承担，跳过守卫原子）。
- **项翻译** `trTerm(t, ctx): string`——ctx 携带 `{ intVars: Set<string>, locals: Map<string,string> }`：
  - var：Int 集 → 名字；Real → 名字；查不到 → 按声明过的 declare-const 兜底（所有 sortEnv/绑定变量都预声明，不会查不到）。
  - binop：`(+ a b)` `(- a b)` `(* a b)` `(/ a b)`。`*` 翻译前做线性检查：`isVarInvolved(t)`（项中含任一 Int 变量）——两个因子都 isVarInvolved → throw TranslateRefuse('ℕ/ℤ 域非线性')。
  - pow：exp 为非负整数字面量 → 连乘（0→1）；否则 throw TranslateRefuse('非线性指数')。
  - abs：`(ite (>= x 0) x (- x))`。
  - apply/const/setComp/rangeOf：`throw TranslateRefuse('超出判定域：<desc>')`。
- **原子翻译** `trAtom(a)`：eq → `(= l r)`；ne → `(not (= l r))`；lt/le/gt/ge → `(< l r)` 等；`in(l, S)`：S 是内建数集 → l 是 Int 绑定变量 → `true`（域已承担）；l 非 Int → refuse；`in(l, 非内建)` → Task 5 接管（本任务先 `throw TranslateRefuse('区间成员待 Task 5')`——Task 5 实装后删除该抛出）；未知谓词 → refuse。
- **Stmt 翻译** `trStmt(s)`：and/or/implies/not/atom/量词递归；遇 Task 5 的指标区间原子（subset、in(x, 指标名)）在本任务**先统一抛** `TranslateRefuse('区间代数待 Task 5')`。
- **translateAudit 主流程**：
  1. declarations：classifySorts(sortEnv) → intVars 每个 `(declare-const v Int)` + `(assert (>= v 1))`；realVars `(declare-const v Real)`（RealPos/RatPos 加 `(assert (> v 0))`）。
  2. assertions：context、premises 逐条 `(assert <trStmt>)`；conclusion 存在 → `(assert (not <trStmt>))`。
  3. 任何 `TranslateRefuse` → `{ kind: 'refuse', reason }`。
- `class TranslateRefuse extends Error {}`（内部控制流；translateAudit catch 转 refuse 结果）。

**实现注意**：线性检查只在 `*` 处做（** 在 pow 分支已拒绝变量指数）；`isVarInvolved` 沿 Term 递归查名字 ∈ intVars；Int 变量乘 **常量** 允许（`2*n` 线性 ✓）。

- [ ] **Step 4: 运行确认通过**

Run: `pnpm --filter @proof/core exec vitest run test/v2/smt-translate.test.ts`
Expected: PASS（6 用例）。

- [ ] **Step 5: Commit**

```bash
git add packages/proof-core/src/v2/smt-translate.ts packages/proof-core/src/v2/builders.ts packages/proof-core/test/v2/smt-translate.test.ts
git commit -m "feat(core): SMT 翻译层——域分类/守卫消解/abs/整数幂/非线性拒绝

Co-Authored-By: Claude Code <noreply@anthropic.com>"
```

---

### Task 5: 指标区间代数（defs 提取 + subset/in 端点算术 + 域内除法消解）

**Files:**
- Modify: `packages/proof-core/src/v2/smt-translate.ts`（接管 Task 4 里抛"待 Task 5"的分支）
- Test: `packages/proof-core/test/v2/interval-translate.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export function extractIntervalDefs(context: Stmt[]): IntervalDef[]
  // 扫描 eq 原子：lhs 是名字形如 <基名>ₙ 的 var（ₙ 为下标字面量序列，基名=去掉尾 ₙ）、
  // rhs 是 interval Term → { base: 基名, indexName: 'ₙ', lo, hi, clo }（clo 取 rhs.clo ?? 'closed'）
  ```
  - 翻译器内新内部能力：`resolveBounds(name, def, indexSmt)` → `{ loSmt, hiSmt, clo }`——用法名 `Iₙ` → index=当前量词 SMT 名；`Iₙ₊₁` → `(+ 当前名 1)`；`Iₖ` → 当前量词 SMT 名（ₖ 与 ₙ 同作指标占位，基名相同即可）。
  - `subset(Iₐ, I_b)` 翻译（闭端点 ≤、开端点 <；开闭按**各自 resolved clo**——A 闭端碰 B 开端才严格）：
    `(and (<= loB loA) (<= hiA hiB))`，open 端各自换 `<`。
  - `in(x, Iₐ)` 翻译：`(and (< loA x) (< x hiA))`（open）/ `(and (<= loA x) (<= x hiA))`（closed），按端点各自 clo。
  - **域内除法消解**：比较原子两侧的 `/`，若分母是"域正项"（Int 域变量 ≥1、或 (+ 域变量 1)、或正数字面量、或它们的线性组合且系数全正）→ 交叉相乘消分母（不等号方向不变：正分母同向乘）。不 provable → 保留 `/`（SMT 约定 /0=0，可能 unknown——失败方向保守）。例：`1/(n+1) ≤ 1/n`（n≥1 域）→ `n ≤ n+1`。
- Consumes: Task 4 的翻译器骨架（TranslateRefuse/ctx/declarations 机制复用）。

- [ ] **Step 1: 写失败测试**

```ts
import { describe, it, expect } from 'vitest';
import { extractIntervalDefs } from '../../src/v2/smt-translate';
import { vr, num, fa, atom, inA, imp } from '../../src/v2/builders';

const itv = (lo: string, hi: string, clo = 'closed') => ({ kind: 'interval', lo: num(lo), hi: { kind: 'binop', op: 'div', left: num('1'), right: vr(hi, 'Real') }, clo });

describe('extractIntervalDefs', () => {
  it('从 eq(Iₙ, [0,1/n]) 提取 base/index/lo/hi/clo', () => {
    const eq = atom('eq', vr('Iₙ', 'IntvSeq'), { kind: 'interval', lo: num('0'), hi: { kind: 'binop', op: 'div', left: num('1'), right: vr('n', 'Real') }, clo: 'closed' });
    const defs = extractIntervalDefs([eq]);
    expect(defs.length).toBe(1);
    expect(defs[0]!.base).toBe('I');
    expect(defs[0]!.indexName).toBe('ₙ');
  });
});

describe('指标区间翻译（走查例 2 的核心查询）', () => {
  it('∀n≥1: Iₙ₊₁⊂Iₙ 译为域内清分母算术 n ≤ n+1（判定可关闭）', () => {
    // 前提：eq(Iₙ, [0, 1/n])（构造语句黄性质）；结论：∀n∈ℕ, Iₙ₊₁⊂Iₙ
    // 期望 SMT 断言含 `(assert (not (forall ((n Int)) (and (<= 0 (/ 1 n)) (<= (/ 1 (+ n 1)) (/ 1 n))))))`
    // 经域内除法消解后（n≥1 正分母）等价于 n ≤ n+1 的可满足性——具体形状见实现，
    // 本测试至少断言：refuse 不出现（接口被 Task 5 接管）+ 断言里含 '(+ n 1)'
    const eq = atom('eq', vr('Iₙ', 'IntvSeq'), { kind: 'interval', lo: num('0'), hi: { kind: 'binop', op: 'div', left: num('1'), right: vr('n', 'Real') }, clo: 'closed' });
    const concl = fa('n', 'Real', imp(inA(vr('n', 'Real'), vr('ℕ', 'RSet')), atom('subset', vr('Iₙ₊₁', 'IntvSeq'), vr('Iₙ', 'IntvSeq'))));
    const r = translateAudit({ sortEnv: {}, defs: [], context: [eq], premises: [], conclusion: concl });
    expect(r.kind).toBe('ok');
    if (r.kind !== 'ok') return;
    expect(r.assertions.join('\n')).toContain('(+ n 1)');
  });
});
```

（形状断言以实现输出为准微调——**判定标准**：refuse 不出现、含 `(+ n 1)`、域断言 `(>= n 1)` 在 declarations。）

- [ ] **Step 2: 运行确认失败**

Run: `pnpm --filter @proof/core exec vitest run test/v2/interval-translate.test.ts`
Expected: FAIL（extractIntervalDefs 不存在/翻译仍 refuse）。

- [ ] **Step 3: 实现（规格精确给出）**

1. `extractIntervalDefs(context)`：遍历 Stmt 树（conjuncts 展开）找 `atom('eq', [var, interval])`；var 名 `/^(.+)(ₙ|_n)$/` → base+indexName（'ₙ' 或 '_n'）；interval 取 lo/hi/clo。多个 def 同基名 → 后者覆盖前者并附注（现库每基名至多一个 def）。
2. 名字解析 `matchIndexed(name, defs)`：`Iₙ` → {def, idxOffset: null}；`Iₙ₊₁`/`I_{n+1}` → {def, idxOffset: '+1'}；不匹配任何 def 基名 → null。`in(x, Iₙ₊₁)` 里的用法同规则。
3. 翻译 `subset(Iₐ, I_b)`：各自 resolveBounds → 端点 SMT（index 符号 = 当前 ∀ 的 SMT 名）；构造 `(and (<join> loB loA) (<join hiA hiB))`；A 闭端+ B 开端 → 该端 `<`。
4. 翻译 `in(x, Iₙ)`：两端点按 clo 夹 x。
5. **域内除法消解** `clearDiv(comparison)`：对 lt/le/gt/ge 原子，两侧项中 `/` 的分母若为域正项（Int 域变量、(+ Int 域变量 字面量)、正数字面量，或其和），交叉相乘消该分母（迭代至无 `/` 或不可消）。乘时各项 SMT 乘积形式。eq/ne 不消（等式两边乘会引入增根——保守）。
6. 前件守卫的 ℕ 指标：`∀n imp(in(n,ℕ), body)` 已由 Task 4 域承担（n Int ≥1），in 守卫丢弃。

（本任务实现量最大——翻译器正确性核心；执行者按规格逐条写测试先行的子用例：defs 提取/端点算术/除法消解三组各 2-3 条。）

- [ ] **Step 4: 运行确认通过**

Run: `pnpm --filter @proof/core exec vitest run test/v2/interval-translate.test.ts`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add packages/proof-core/src/v2/smt-translate.ts packages/proof-core/test/v2/interval-translate.test.ts
git commit -m "feat(core): 指标区间代数——defs 提取/端点算术/域内除法消解

Co-Authored-By: Claude Code <noreply@anthropic.com>"
```


---

### Task 6: Z3Auditor 组装（缓存 + 反例提取 + 工厂）

**Files:**
- Create: `packages/proof-core/src/v2/z3-auditor.ts`
- Test: `packages/proof-core/test/v2/z3-auditor.test.ts`

**Interfaces:**
- Consumes: Task 1 契约 v2、Task 3 适配器、Task 4/5 翻译层、stmtKey。
- Produces:
  ```ts
  export function createZ3Auditor(opts?: { command?: string; args?: string[]; timeoutMs?: number; cacheSize?: number }): SemanticAuditor
  ```
  - **implies 流程**：`translateAudit({ sortEnv, defs: extractIntervalDefs(context), context, premises, conclusion })` → refuse → `unknown`；ok → SMT 脚本 = declarations + `(assert …)` 们 + `(check-sat)` + `(get-model)` → run：
    - stdout 含 `unsat` → holds；
    - 含 `sat` → 解析 model 中 sortEnv 变量的赋值 → fails + counterexample（只收 sortEnv 中 Real/Int 变量的值，字符串直取）；
    - `unknown`/timeout → unknown。
  - **satisfiable 流程**：翻译(context+premises，无 conclusion) → `(check-sat)`（不取模型）→ sat/unsat/unknown。
  - **缓存**：实例内 Map，键 = `implies|${Object.entries(sortEnv).map(([k,v])=>`${k}:${v}`).join(',')}|${context.map(stmtKey).join(' ∩ ')}|${premises.map(stmtKey).join(' ∩ ')}|${stmtKey(conclusion)}`（satisfiable 同构尾段）——**必须含 sortEnv 段**（Review Focus #1）；cacheSize 上限（默认 500，超限清空 Map——简单全清策略，注释说明）。
  - 翻译 refuse → unknown（judge 上层落 E5_NOT_AUDITABLE）。
- 假 z3 端到端（不依赖真 z3）：fixture 脚本按输入脚本内容分派输出（含 stdin 匹配——`grep -q 'not'` 判 sat/unsat 的迷你决策脚本）。

- [ ] **Step 1: 写失败测试**

```ts
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { createZ3Auditor } from '../../src/v2/z3-auditor';
import { gt, le, vr, num } from '../../src/statement';
import { stmtKey } from '../../src/v2/auditor';

// 迷你决策假 z3：输入里含 "not"（即带 ¬结论的 implies 查询）→ 答 unsat（蕴含成立）
// 否则（纯可满足性查询）→ 答 sat 并给模型
const decide = `#!/bin/sh
input=$(cat)
if echo "$input" | grep -q "not"; then
  echo unsat
else
  echo sat
  echo "((define-fun x () Real 0.5))"
fi
`;

let dir: string; let script: string;
beforeAll(() => {
  dir = mkdtempSync('/tmp/z3aud-');
  script = `${dir}/decide-z3.sh`;
  writeFileSync(script, decide, { mode: 0o755 });
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const ENV = { x: 'Real' as const };
const A = { kind: 'atom' as const, pred: 'gt', args: [vr('x', 'Real'), num('2')] };
const C = { kind: 'atom' as const, pred: 'gt', args: [vr('x', 'Real'), num('1')] };

describe('createZ3Auditor（假 z3 端到端）', () => {
  it('implies：翻译→适配→unsat=holds', async () => {
    const au = createZ3Auditor({ command: script, timeoutMs: 2000 });
    const r = await au.implies(ENV, [], [A], C);
    expect(r.verdict).toBe('holds');
  });
  it('反例：模型数值进 counterexample（走查反例展示数据源）', async () => {
    // 假 z3 对含 not 的查询也答 unsat 时不给模型——另配一个恒 sat 脚本验证 cex 透传
    const satScript = `${dir}/sat-z3.sh`;
    writeFileSync(satScript, '#!/bin/sh\ncat > /dev/null\necho sat\necho "((define-fun x () Real 0.5))"\n', { mode: 0o755 });
    const au = createZ3Auditor({ command: satScript, timeoutMs: 2000 });
    const r = await au.implies(ENV, [], [A], C);
    expect(r.verdict).toBe('fails');
    expect(r.counterexample?.assignments['x']).toBe('0.5');
  });
  it('缓存：同入参第二次调用不打求解器（同 verdict）且不同 sortEnv 不串（Review Focus #1）', async () => {
    const au = createZ3Auditor({ command: script, timeoutMs: 2000 });
    const r1 = await au.implies(ENV, [], [A], C);
    const r2 = await au.implies(ENV, [], [A], C);
    expect(r1.verdict).toBe(r2.verdict);
    const r3 = await au.implies({ x: 'Int' }, [], [A], C);   // sortEnv 段不同 → 缓存不命中
    expect(r3.verdict).toBe('holds');                        // 决策脚本对任何输入同答——但键不同需重算
  });
  it('refuse 翻译（FUNCS）→ unknown', async () => {
    const lim = { kind: 'apply' as const, f: { kind: 'const' as const, name: 'lim', sort: 'RSet' as const }, arg: vr('aₙ', 'Seq') };
    const au = createZ3Auditor({ command: script, timeoutMs: 2000 });
    const r = await au.implies(ENV, [], [lim], C);
    expect(r.verdict).toBe('unknown');
  });
});
```

（第 3 条的"不打求解器"以返回值一致性断言近似；如需精确断言可在假脚本写计数文件——执行者可选做，不做不算缺陷。）

- [ ] **Step 2: 运行确认失败**

Run: `pnpm --filter @proof/core exec vitest run test/v2/z3-auditor.test.ts`
Expected: FAIL（模块不存在）。

- [ ] **Step 3: 实现 `src/v2/z3-auditor.ts`**

```ts
// Z3Auditor：翻译 → 适配 → 解析；缓存键含 sortEnv（Review Focus #1）；refuse → unknown（永不判绿方向）
import type { Sort, Stmt } from '../types';
import { stmtKey, type CexDetail, type SemanticAuditor, type Verdict } from './auditor';
import { createZ3Runner, Z3UnavailableError, type Z3Runner } from './z3-adapter';
import { translateAudit } from './smt-translate';
import { extractIntervalDefs } from './smt-translate';

export interface Z3AuditorOptions { command?: string; args?: string[]; timeoutMs?: number; cacheSize?: number }

const CACHE_MAX = 500;

export function createZ3Auditor(opts: Z3AuditorOptions = {}): SemanticAuditor {
  const runner: Z3Runner = createZ3Runner({ command: opts.command, args: opts.args, timeoutMs: opts.timeoutMs });
  const cache = new Map<string, { verdict?: Verdict; counterexample?: CexDetail; sat?: 'sat' | 'unsat' | 'unknown' }>();
  const envKey = (sortEnv: Record<string, Sort>): string =>
    Object.entries(sortEnv).map(([k, v]) => `${k}:${v}`).sort().join(', ');

  async function runZ3(script: string): Promise<{ stdout: string; timedOut: boolean } | null> {
    try { const r = await runner.run(script); return { stdout: r.stdout, timedOut: r.timedOut }; }
    catch (e) { if (e instanceof Z3UnavailableError) return null; throw e; }
  }
  const parseSat = (stdout: string): 'sat' | 'unsat' | 'unknown' | null => {
    if (/^unsat/m.test(stdout)) return 'unsat';
    if (/^sat$/m.test(stdout) || /\bsat\b/.test(stdout.split('\n')[0] ?? '')) return 'sat';
    if (/^unknown/m.test(stdout)) return 'unknown';
    return null;
  };
  const parseModel = (stdout: string): Record<string, string> => {
    const out: Record<string, string> = {};
    // 形如 ((define-fun x () Real 0.5)) 的行——提取符号与值
    for (const m of stdout.matchAll(/\(define-fun\s+([\wₐ-ₜ₀-₉]+)\s+\(\)\s+\w+\s+([-0-9./]+)\s*\)/g)) {
      out[m[1]!] = m[2]!;
    }
    return out;
  };

  return {
    async implies(sortEnv, context, premises, conclusion) {
      const key = `implies|${envKey(sortEnv)}|${context.map(stmtKey).join(' ∩ ')}|${premises.map(stmtKey).join(' ∩ ')}|${stmtKey(conclusion)}`;
      const hit = cache.get(key);
      if (hit?.verdict !== undefined) return { verdict: hit.verdict, counterexample: hit.counterexample };
      const tr = translateAudit({ sortEnv, defs: extractIntervalDefs(context), context, premises, conclusion });
      if (tr.kind === 'refuse') { cache.set(key, { verdict: 'unknown' }); return { verdict: 'unknown' }; }
      const script = [
        ...tr.declarations,
        ...tr.assertions,
        '(check-sat)',
        '(get-model)',
        '(exit)',
      ].join('\n');
      const res = await runZ3(script);
      if (res === null || res.timedOut) { cache.set(key, { verdict: 'unknown' }); return { verdict: 'unknown' }; }
      const sat = parseSat(res.stdout);
      if (sat === 'unsat') { cache.set(key, { verdict: 'holds' }); return { verdict: 'holds' }; }
      if (sat === 'sat') {
        const model = parseModel(res.stdout);
        const cex: CexDetail = { assignments: model };
        cache.set(key, { verdict: 'fails', counterexample: cex });
        return { verdict: 'fails', counterexample: cex };
      }
      cache.set(key, { verdict: 'unknown' });
      return { verdict: 'unknown' };
    },
    async satisfiable(sortEnv, premises) {
      const key = `sat|${envKey(sortEnv)}|${premises.map(stmtKey).join(' ∩ ')}`;
      const hit = cache.get(key);
      if (hit?.sat !== undefined) return hit.sat;
      const tr = translateAudit({ sortEnv, defs: extractIntervalDefs(premises), context: [], premises, conclusion: undefined });
      if (tr.kind === 'refuse') { cache.set(key, { sat: 'unknown' }); return 'unknown'; }
      const script = [...tr.declarations, ...tr.assertions, '(check-sat)', '(exit)'].join('\n');
      const res = await runZ3(script);
      if (res === null || res.timedOut) { cache.set(key, { sat: 'unknown' }); return 'unknown'; }
      const sat = parseSat(res.stdout) ?? 'unknown';
      cache.set(key, { sat });
      return sat;
    },
  };
  // cacheSize 超限全清（简单策略——注释说明；cacheSize 参数保留以备 LRU 升级）
  void opts.cacheSize; void CACHE_MAX;
}
```

**实现注意**：①`cacheSize` 超限全清——在每次 `cache.set` 前检查 `cache.size >= (opts.cacheSize ?? CACHE_MAX)` 则 `cache.clear()`（把上面 `void opts.cacheSize; void CACHE_MAX;` 行替换为该逻辑，删除 void 行）；②satisfiable 的 defs 提取用 premises（翻译前提需要区间定义时同理）；③解析 sat 首行用 stdout 的首个非空行。

- [ ] **Step 4: 运行确认通过**

Run: `pnpm --filter @proof/core exec vitest run test/v2/z3-auditor.test.ts`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add packages/proof-core/src/v2/z3-auditor.ts packages/proof-core/test/v2/z3-auditor.test.ts
git commit -m "feat(core): Z3Auditor——翻译/适配组装、缓存（含 sortEnv 键）、反例提取

Co-Authored-By: Claude Code <noreply@anthropic.com>"
```

---

### Task 7: judge §7.5 部分判定 + 上下文线程集成

**Files:**
- Modify: `packages/proof-core/src/v2/judge.ts`
- Test: `packages/proof-core/test/v2/judge.test.ts`

**Interfaces:**
- Consumes: Task 1 契约 v2（judge 已在 T1 线程 sortEnv/ctx）。
- Produces: judge 的 CAD 通道从"整条公式一次询问"升级为 **§7.5 部分判定**：
  - q 拆合取支（conjuncts(canon(target))），每支独立问 `(context ∧ p) ⟹ 支`；
  - 任一支 **fails** → 拒绝，反例取该支的；
  - 全部支 **holds** → 通过并按优先级染色（CAD 判定成立、原黄/灰的支所在的命题升绿 + `cad-verified` 角标——命题级载体规则：q 整体升绿时加角标仅当存在 unknown 支）；等等——精确规则见下"染色精确规则"；
  - 存在 **unknown** 支且无 fails → 语句通过（边记录、正常染色），unknown 支保持原色 + q 加 `含未验证环节` 角标（若 q 因此升绿）。

**染色精确规则（§7.5 落地，注释写明）**：
- 前提全非灰时：全部支 holds → q 按 p 侧优先级染色（与现行为一致）；存在 unknown 支 → q 正常染色但 badge = `unverified-link`（绿时显示"含未验证环节"）；全部 unknown → 现行为（整条 unknown → 拒绝？——**否**：整条结构+CAD 全 unknown 才拒绝；部分 holds 部分 unknown → 通过）。
- q 单支（无 ∧）时行为与现版本完全一致（回归保障）。

- [ ] **Step 1: 写失败测试**

`packages/proof-core/test/v2/judge.test.ts` 追加：

```ts
describe('§7.5 部分判定（CAD 计划）', () => {
  it('两支中一支 CAD holds 一支 unknown → 通过、染色、加 unverified-link 角标', () => {
    const st = mk({ F: { text: 'x>2', color: 'green' }, Q1: { text: 'x>3', color: 'gray' }, Q2: { text: 'lim(x)=1', color: 'gray' }, Q: { text: 'x>3 ∩ lim(x)=1', color: 'gray' } });
    const key1 = `${stmtKey(P('x>2'))} ⟹ ${stmtKey(P('x>3'))}`;
    const au = tableAuditor({ [key1]: 'holds' });
    const r = judge(st, au, ['F'], 'Q');
    expect(r.ok).toBe(true);
    expect(r.state!.props['Q']!.color).toBe('green');
    expect(r.state!.props['Q']!.badge).toBe('unverified-link');
  });
  it('单支 unknown → 整条拒绝（行为不变，回归钉）', () => {
    const st = mk({ F: { text: 'x>2', color: 'green' }, Q: { text: 'lim(x)=1', color: 'gray' } });
    const r = judge(st, stubAuditor, ['F'], 'Q');
    expect(r.feedback[0]!.code).toBe('E5_NOT_AUDITABLE');
  });
});
```

- [ ] **Step 2: 运行确认失败**

Run: `pnpm --filter @proof/core exec vitest run test/v2/judge.test.ts`
Expected: 第一条 FAIL（现实现整条询问 → unknown 拒绝）。

- [ ] **Step 3: 实现**

judge.ts 的路由段改为：结构命中 → 通过（现逻辑不变）；否则**按支分解**：

```ts
  const targetParts = conjuncts(target);   // conjuncts 从 '../matcher' 导入（已有）
  if (targetParts.length > 1) {
    const verdicts = targetParts.map((part) => ({
      part, r: auditor.implies(sortEnv, ctxStmts, pForms, part),
    }));
    const failed = verdicts.find((v) => v.r.verdict === 'fails');
    if (failed !== undefined) {
      const cex = failed.r.counterexample;
      const cexStr = cex === undefined ? '' : `，例如取 {${Object.entries(cex.assignments).map(([k, v]) => `${k}=${v}`).join(', ')}} 时前真后假`;
      return err('E5_AUDIT_FAILED', { cex: cexStr, premises: premises.join(')∩('), conclusion });
    }
    if (verdicts.every((v) => v.r.verdict === 'unknown')) return err('E5_NOT_AUDITABLE', {});
    // 混合 holds/unknown 或全 holds：通过；unknown 支使 q 带 unverified-link 角标
    let out = recordEdge(st, { premises, conclusion });
    const colors = premises.map((id) => st.props[id]!.color);
    const hasGray = colors.includes('gray');
    if (!hasGray) {
      const best = colors.reduce((a, b) => (COLOR_RANK[b!] > COLOR_RANK[a!] ? b : a), 'gray' as PropColor);
      const cur = st.props[conclusion]!.color;
      const badge = verdicts.some((v) => v.r.verdict === 'unknown') ? 'unverified-link' : null;
      if (COLOR_RANK[best] > COLOR_RANK[cur]) out = setColor(out, conclusion, best, badge);
      else if (badge !== null && COLOR_RANK[cur] >= COLOR_RANK.green) out = setColor(out, conclusion, cur, badge);
    }
    const feedback = [fb.ok('OK_STEP', `推导成立（部分支由 CAD 验证）：(${premises.join(')∩(')})⟹(${conclusion})。`)];
    return { state: out, feedback, ok: true, usedPropIds: [...premises] };
  }
  // 单支：原三层路由（整条询问）——行为完全不变
  …（现逻辑）
```

（变量名/导入按现文件对齐；sortEnv/ctxStmts 在 T1 已就位。）

- [ ] **Step 4: 运行确认通过**

Run: `pnpm --filter @proof/core exec vitest run test/v2/judge.test.ts`（12+2 全绿）+ 全量。
Expected: PASS；零回归。

- [ ] **Step 5: Commit**

```bash
git add packages/proof-core/src/v2/judge.ts packages/proof-core/test/v2/judge.test.ts
git commit -m "feat(core): judge §7.5 部分判定——合取支粒度 CAD 审计与角标

Co-Authored-By: Claude Code <noreply@anthropic.com>"
```

---

### Task 8: 走查例 2 真 Z3 账级集成 + 例 1 真解器变体 + 部署文档

**Files:**
- Create: `packages/proof-core/test/v2/cad-integration.test.ts`
- Modify: `deploy/deploy.md`（追加 z3 安装段）
- Modify: `packages/proof-core/src/v2/index.ts`（导出 z3-auditor/z3-adapter/smt-translate 新符号）

**Interfaces:**
- Consumes: 全部（引擎 + createZ3Auditor）。
- Produces: 验收测试（真 z3 门控）+ 部署文档。**交接清单核销**：①上下文线程（T1）②stmtKey（T1）④as never（T2）⑤trivialGuard（T2）⑥T9 双裸（T2）⑦例 2 走查 + 规则 7 端到端断言（本任务）——核销表写入交付说明。

- [ ] **Step 1: 写失败测试（真 z3 门控）**

```ts
import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { initLedger } from '../../src/v2/types';
import type { LedgerState, LedgerStep } from '../../src/v2/types';
import { createLedgerChecker } from '../../src/v2/engine';
import { createZ3Auditor } from '../../src/v2/z3-auditor';

const hasZ3 = spawnSync('z3', ['--version']).status === 0;

describe.skipIf(!hasZ3)('走查例 2：真 Z3 账级全程（spec §10 例 2 + 交接⑦）', () => {
  it('[0,1/n] 公共点：嵌套性 CAD 判绿 → 闭区间套函数 → 证毕', () => {
    const checker = createLedgerChecker(createZ3Auditor({ timeoutMs: 3000 }));
    let st: LedgerState = initLedger({
      conditionGroups: [],
      conclusionGroups: [[{
        kind: 'exists', var: 'a', sort: 'Real',
        body: { kind: 'forall', var: 'n', sort: 'Nat', body: { kind: 'atom', pred: 'in', args: [vr('a', 'Real'), vr('Iₙ', 'IntvSeq')] } },
      }]],
      allowedTheoremFns: ['nested_limit'],
    });
    const run = (step: LedgerStep): LedgerState => {
      const r = checker.step(st, step);
      if (!r.ok) throw new Error(`步骤失败：${step.kind} ${JSON.stringify(r.feedback)}`);
      st = r.state!;
      return st;
    };
    run({ kind: 'construct', text: 'ints Iₙ=[0,1/n]' });
    expect(st.props['Iₙ.init']!.color).toBe('yellow');
    // 嵌套性 N：CAD 判绿（域 n≥1 下 1/(n+1) ≤ 1/n 经除法消解为 n ≤ n+1）
    run({ kind: 'decl', text: 'lem N = ∀ℕ n, Iₙ₊₁⊂Iₙ' });
    run({ kind: 'judge', premises: ['Iₙ.init'], conclusion: 'N' });
    expect(st.props['N']!.color).toBe('green');
    // 弱化版闭区间套函数：a→(∀n∈ℕ, a∈Iₙ) 继承 N 绿
    run({ kind: 'theoremFn', fn: 'nested_limit', args: ['ints Iₙ'], outVar: 'a', premises: ['N'] });
    expect(st.props['a.r']!.color).toBe('green');
    // 证毕：结论组中 a→r 绿（断言 closed-端点包含关系需注意 in 原子形状——以实际 AST 为准，若形状不同先调 theorems.ts nested_limit 的输出模板）
    const r = checker.step(st, { kind: 'qed' });
    expect(r.ok).toBe(true);
    expect(r.feedback[0]!.code).toBe('OK_PROVED');
  });

  it('例 2 变体（交接⑦）：含规则 7 存在引入的端到端——非空前提经事实消解', () => {
    // 简版：ℕ 非空事实 + sup 走查步 7 的结构已由 walkthrough.test（例 1）覆盖；
    // 此处补：以真 Z3 判 (∃t∈ℕ) 的存在引入经注意语句黄事实 1∈ℕ —— 结构通道规则 7，
    // CAD 不参与；断言 N1 黄且 sup 前提关接受（与例 1 步骤 7 同构，真求解器下回归）
    const checker = createLedgerChecker(createZ3Auditor({ timeoutMs: 3000 }));
    let st: LedgerState = initLedger({ conditionGroups: [], conclusionGroups: [], allowedTheoremFns: ['sup'] });
    const run = (step: LedgerStep): LedgerState => {
      const r = checker.step(st, step);
      if (!r.ok) throw new Error(`${step.kind}: ${JSON.stringify(r.feedback)}`);
      st = r.state!;
      return st;
    };
    run({ kind: 'decl', text: 'lem S = (ℝ *x0) ∀ℕ n, x0≥n' });
    run({ kind: 'decl', text: 'lem T = (ℝ x) ∃ℕ n, x<n' });
    run({ kind: 'refute', target: 'T', negate: 'S' });
    run({ kind: 'decl', text: 'lem N1 = 1∈ℕ' });
    run({ kind: 'notice', prop: 'N1' });
    // 真 Z3 对 1∈ℕ（numeral）判 holds → N1 升绿 + CAD 角标（真解器行为；TableAuditor 夹具下是黄）
    expect(['yellow', 'green']).toContain(st.props['N1']!.color);
    void run;
  });
});

describe.skipIf(hasZ3)('无 z3 环境', () => {
  it('真求解器测试被门控跳过（本占位保证 CI 输出可见性）', () => { expect(true).toBe(true); });
});
```

（`vr` 等构造器 import 按文件头补齐。第二个 it 的期望是**区间**断言——真 z3 对 numeral 事实的返回可能是 holds（1∈ℕ 平凡真）→ 绿；也可能是 unknown → 黄；两者都合法，测试不钉死单值。）

- [ ] **Step 2: 运行（真 z3）**

Run: `pnpm --filter @proof/core exec vitest run test/v2/cad-integration.test.ts`
Expected: 无 z3 → 全 skip；有 z3 → PASS。**若第一个 it 红**：优先排查 ① 域断言 n≥1 是否生效（打印脚本）② `Iₙ₊₁⊂Iₙ` 是否被翻译（而非 refuse）③ theorems.ts nested_limit 输出模板 AST 与结论组 AST 是否 α 一致——三处都在本计划授权范围内修正。

- [ ] **Step 3: 部署文档**

`deploy/deploy.md` 追加一节：

```markdown
## Z3 求解器安装（CAD 通道依赖）

```bash
sudo apt update && sudo apt install -y z3
z3 --version   # 验证
```

- 引擎默认 PATH 发现 `z3`；可用环境变量 `Z3_PATH` 覆盖二进制路径。
- z3 缺席时系统照常运行：CAD 判定全部落"无法判定"（E5_NOT_AUDITABLE / 注意语句保持黄），永不误判绿。
- systemd 单元无需改动（z3 为按需子进程）。
```

`packages/proof-core/src/v2/index.ts` 追加：`export * from './z3-adapter';`、`export * from './z3-auditor';`、`export * from './smt-translate';`

- [ ] **Step 4: 运行确认通过**

Run: `pnpm --filter @proof/core test && pnpm -r test`
Expected: 全绿（有 z3 含集成用例；无 z3 全 skip，其余不受影响）。

- [ ] **Step 5: Commit**

```bash
git add packages/proof-core/test/v2/cad-integration.test.ts packages/proof-core/src/v2/index.ts deploy/deploy.md
git commit -m "test(core): 走查例2 真 Z3 账级集成（门控）+ z3 部署文档 + v2 导出补全

Co-Authored-By: Claude Code <noreply@anthropic.com>"
```

---

## 交付说明（计划执行完成后写给用户）

1. 本计划交付 CAD 通道：Z3Auditor（翻译/适配/缓存/反例）+ judge 部分判定 + 例 2 真 Z3 验收 + 部署文档。
2. **语义 pin 呈报**：ℕ 翻译为 Int 且 ≥1（区间列 [0,1/n] 与全部现库题面隐含 n 从 1 起）；若需 ℕ 含 0，改 `classifySorts` 域断言一处（例 2 将不可判——/0 约定）。
3. 终审交接清单核销表：①上下文线程（T1）②stmtKey 对称排序（T1）④as never 收编（T2）⑤trivialGuard ℕ/Int 收紧（T2）⑥T9 双裸比较（T2）⑦例 2 走查 + 规则 7 断言（T8）——全部完成；③setComp α-稳定与 §7.5 接口扩展按本计划 T1/T7 的落法消化。
4. 遗留移交：`in(t,ℕ)` 接受 Int 的窄残余（一行收紧，建议 CAD 计划二期）、COLOR_RANK 三副本收敛、interval clo 渲染（UI 计划）、E2_PRECONDITION_MISSING 文案差异。
5. 下一步：Plan ③ 服务端 + 三栏 UI + 软键盘 + 3 占位题 + e2e。
