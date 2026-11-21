# v2 核心引擎（命题账本 + 审计链）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在 `packages/proof-core` 实现 v2 判定引擎——命题账本、九种语句的审计与染色、定理函数注册表——以规格走查例 1（用确界原理证阿基米德性质）的账本级集成测试收尾。

**Architecture:** 新代码全部放 `src/v2/`（旧引擎不动，仅对 `src/types.ts` 的 `Sort`/`Term` 做**加法**扩展）。账本为不可变纯函数 `(LedgerState, LedgerStep) → (LedgerState', Feedback[])`；审计走三层路由（结构一致工具箱 → `SemanticAuditor` 接口 → 拒绝）。本计划用 `StubAuditor`/`TableAuditor` 隔离求解器；CAD 通道（Z3）按同一接口在第二份计划实现。

**Tech Stack:** TypeScript strict + vitest（既有），无新增运行时依赖。

**Spec:** `docs/v2-语句格式与判定规格.md`（§2 三轮裁决、§3 语法、§5 颜色状态机、§6 审计、§10 走查）。计划与规格必须一起读。

## Global Constraints

- 包管理 pnpm；core 包名 `@proof/core`；全量测试 `pnpm --filter @proof/core test`；单文件 `pnpm --filter @proof/core exec vitest run test/v2/<file>.test.ts`。
- v1 代码除 Task 1 对 `src/types.ts` 的加法扩展外一律不改；每个任务结束时全量测试必须绿（v1 现有测试零回归）。
- 注释风格对齐现有代码：中文，解释"为什么"，不逐行复述代码。
- 状态更新一律不可变（返回新对象，风格参照 `src/state.ts` 的 `pushGoal`）。
- 反馈一律 `fb.error/warn/info/ok` + 错误码；新错误码前缀 `E5_`（推导）/`E6_`（翻译与矛盾）/`E7_`（证毕），中文模板集中放 `src/v2/messages.ts`（不改 v1 `feedback.ts` 的模板表）。
- 反证分枝只允许一层（spec 未定义嵌套；再开反证报错）。
- 提交信息末尾：`Co-Authored-By: Claude Code <noreply@anthropic.com>`。

## Review Focus

规格暗示但常规测试容易漏掉的五类输入，每类已钉进对应任务：

1. **自环判断** `(P)⟹(P)`：不得染任何色、不得记自环边（Task 7）。
2. **形参捕获**：命题内形参名与现有变量同名且未加 `*`（已有变量 `x` 再写 `ℝ x`）→ 报错，不静默遮蔽（Task 3、8）。
3. **分枝变量泄漏**：反证关闭/放弃后引用分枝内激活的变量（`x0`）→ 报错"变量随反证分支作废"（Task 10）。
4. **重复开反证**：分枝未关闭再次翻译-反证 → 报错单层限制（Task 9）。
5. **CAD 域外蕴含**（前提或结论含 lim/sup/集合对象）→ 明确"无法审计"拒绝，不静默通过、不抛异常（Task 6、7）。

---

### Task 1: Sort/Term 加法扩展 + v2 类型 + 断言闭包

**Files:**
- Modify: `packages/proof-core/src/types.ts`
- Create: `packages/proof-core/src/v2/types.ts`
- Test: `packages/proof-core/test/v2/basics.test.ts`、`packages/proof-core/test/v2/helpers.ts`

**Interfaces:**
- Produces: `PropColor/PropBadge/ParamKind/ParamDecl/PropSource/PropEntry/RelEdge/VarEntry/LedgerConfig/BranchFrame/LedgerState/LedgerStep`（后续所有任务的账本数据形状）、`assertedForm(entry): Stmt`（命题的"断言闭包"：∀ 形参 → ∃ 新变量折回语句）、`initLedger(cfg): LedgerState`。
- Sort 新增 `'RealPos'|'Rat'|'RatPos'|'NatPos'|'Int'|'Intv'|'IntvOpen'|'IntvClosed'|'IntvSeq'|'IntvSeqOpen'|'IntvSeqClosed'`；Term 新增 `pow`，`interval` 增可选 `clo`。

- [ ] **Step 1: 写失败测试**

`packages/proof-core/test/v2/helpers.ts`（全计划共用的测试夹具）：

```ts
import type { LedgerConfig, LedgerState } from '../../src/v2/types';
import { initLedger } from '../../src/v2/types';
import { stubAuditor } from '../../src/v2/auditor';
import type { SemanticAuditor } from '../../src/v2/auditor';

export const emptyCfg: LedgerConfig = { conditionGroups: [], conclusionGroups: [], allowedTheoremFns: [] };

export function mkLedger(cfg: Partial<LedgerConfig> = {}): LedgerState {
  return initLedger({ ...emptyCfg, ...cfg });
}

export const noAuditor: SemanticAuditor = stubAuditor;
```

`packages/proof-core/test/v2/basics.test.ts`：

```ts
import { describe, it, expect } from 'vitest';
import { vr, num, gt } from '../../src/statement';
import type { Stmt } from '../../src/types';
import { assertedForm, initLedger } from '../../src/v2/types';
import type { ParamDecl, PropEntry } from '../../src/v2/types';

const p = (params: ParamDecl[], formula: Stmt): PropEntry => ({
  id: 'P1', params, formula, color: 'gray', badge: null, source: 'declared',
});

describe('assertedForm 断言闭包（spec §3.2）', () => {
  it('形参折回 ∀、新变量折回 ∃、引用/绑定参数保持自由', () => {
    const entry = p(
      [
        { name: 'x0', sort: 'Real', kind: 'new' },
        { name: 'n', sort: 'Nat', kind: 'formal' },
        { name: 'A', sort: 'RSet', kind: 'ref' },
      ],
      gt(vr('x0', 'Real'), vr('n', 'Nat')),
    );
    const s = assertedForm(entry);
    expect(s.kind).toBe('forall');            // formal 在最外层（params 逆序折叠）
    expect(s.body.kind).toBe('exists');       // new 在其内
    expect(s.body.body).toEqual(gt(vr('x0', 'Real'), vr('n', 'Nat')));
  });
  it('无参数命题原样返回', () => {
    const s = assertedForm(p([], gt(num('1'), num('0'))));
    expect(s).toEqual(gt(num('1'), num('0')));
  });
});

describe('initLedger', () => {
  it('初始账本为空且带配置', () => {
    const st = initLedger({ conditionGroups: [], conclusionGroups: [[gt(num('1'), num('0'))]], allowedTheoremFns: ['sup'] });
    expect(st.order).toEqual([]);
    expect(st.edges).toEqual([]);
    expect(st.branch).toBeNull();
    expect(st.cfg.allowedTheoremFns).toEqual(['sup']);
  });
});
```

- [ ] **Step 2: 运行确认失败**

Run: `pnpm --filter @proof/core exec vitest run test/v2/basics.test.ts`
Expected: FAIL（`src/v2/types` 不存在）。

- [ ] **Step 3: 实现**

`src/types.ts` 两处加法扩展（不动既有行）：

```ts
// Sort：v2 加法扩展（确界/区间/区间列等，spec §3.2）
export type Sort =
  | 'Real' | 'Nat' | 'Seq' | 'RSet' | 'IntSeq' | 'Cover'
  | 'RealPos' | 'Rat' | 'RatPos' | 'NatPos' | 'Int'
  | 'Intv' | 'IntvOpen' | 'IntvClosed' | 'IntvSeq' | 'IntvSeqOpen' | 'IntvSeqClosed';
```

`Term` 联合追加一个成员，并给 `interval` 加可选闭闭性（默认 closed，v1 不受影响）：

```ts
  | { kind: 'pow'; base: Term; exp: Term }
```

```ts
  | { kind: 'interval'; lo: Term; hi: Term; clo?: 'open' | 'closed' | 'leftOpen' | 'rightOpen' }
```

`packages/proof-core/src/v2/types.ts`：

```ts
// v2 命题账本核心类型（spec §3/§4/§5）
import type { Sort, Stmt, Term } from '../types';

export type PropColor = 'gray' | 'yellow' | 'blue' | 'green';
export type PropBadge = 'unverified-link' | 'cad-verified' | null;

/** 条件声明参数四分类（spec §3.2 表）：形参 / 引用现有 / 绑定现有项 / 命题内新建 */
export type ParamKind = 'formal' | 'ref' | 'bound' | 'new';
export interface ParamDecl {
  name: string;
  sort: Sort;
  kind: ParamKind;
  /** bound：绑定的项（声明时即代入公式）；new：初始化项（可无） */
  initTerm?: Term;
}

export type PropSource =
  | 'declared' | 'translation' | 'refutation' | 'judgment' | 'theorem' | 'notice' | 'construct';

export interface PropEntry {
  id: string;
  /** 变量绑定性质（定理函数/构造产出，如 s.p、Iₙ.init）；独立 lem 命题为空 */
  owner?: string;
  params: ParamDecl[];
  formula: Stmt;            // 形参以自由变量出现
  color: PropColor;
  badge: PropBadge;
  source: PropSource;
}

/** 命题关系边：多前提合取推出一结论；仅审计通过的边入账（裁决 Q9） */
export interface RelEdge { premises: string[]; conclusion: string; }

export interface VarEntry {
  name: string;
  sort: Sort;
  /** 灰命题里的 * 新变量激活前不可用于审计与函数参数（spec §3.2） */
  active: boolean;
  /** 激活来源命题（兼作 ∃-见证绑定，audit 规则 8 用） */
  activatedBy?: string;
  initTerm?: Term;
  props: string[];
}

export interface LedgerConfig {
  /** 条件命题等价组：直译审计 + 证毕条件关（每组内任一成员一致即过） */
  conditionGroups: Stmt[][];
  /** 结论命题等价组：证毕结论关（每组内存在绿色成员即过） */
  conclusionGroups: Stmt[][];
  allowedTheoremFns: string[];
}

export interface BranchFrame {
  propIds: string[];
  edgeCount: number;                       // 进枝时 edges.length
  activated: string[];
  newVars: string[];                       // 分枝内新建变量名（回滚删除）
  prevVarState: Record<string, boolean>;   // 回滚恢复用
}

export interface LedgerState {
  props: Record<string, PropEntry>;
  order: string[];                         // 声明顺序（右栏展示）
  edges: RelEdge[];
  vars: Record<string, VarEntry>;
  branch: BranchFrame | null;              // 反证分枝，单层
  refutationTarget: string | null;         // 反证语句 q 空位命题（矛盾语句审计用）
  cfg: LedgerConfig;
}

/** v2 语句步骤（引擎输入；文本解析见 v2/statements.ts） */
export type LedgerStep =
  | { kind: 'decl'; text: string }
  | { kind: 'construct'; text: string }
  | { kind: 'judge'; premises: string[]; conclusion: string }
  | { kind: 'translate'; conclusion: string }
  | { kind: 'refute'; target: string; negate: string; inlineDecl?: string }
  | { kind: 'contradiction'; left: string; right: string; qed: string }
  | { kind: 'notice'; prop: string }
  | { kind: 'theoremFn'; fn: string; args: string[]; outVar: string; premises: string[]; conclusion?: string }
  | { kind: 'qed' }
  | { kind: 'abortRefutation' };

/** 断言闭包（spec §3.2）：formal 折 ∀、new 折 ∃；ref/bound 保持自由（bound 已在声明时代入） */
export function assertedForm(entry: PropEntry): Stmt {
  let s: Stmt = entry.formula;
  for (let i = entry.params.length - 1; i >= 0; i--) {
    const prm = entry.params[i]!;
    if (prm.kind === 'formal') s = { kind: 'forall', var: prm.name, sort: prm.sort, body: s };
    else if (prm.kind === 'new') s = { kind: 'exists', var: prm.name, sort: prm.sort, body: s };
  }
  return s;
}

export function initLedger(cfg: LedgerConfig): LedgerState {
  return {
    props: {}, order: [], edges: [], vars: {},
    branch: null, refutationTarget: null, cfg,
  };
}
```

- [ ] **Step 4: 运行确认通过**

Run: `pnpm --filter @proof/core exec vitest run test/v2/basics.test.ts`
Expected: PASS（4 个用例）。

- [ ] **Step 5: 全量回归 + 提交**

Run: `pnpm --filter @proof/core test`
Expected: 全绿（v1 测试零回归）。

```bash
git add packages/proof-core/src/types.ts packages/proof-core/src/v2/types.ts packages/proof-core/test/v2/
git commit -m "feat(core): v2 账本类型、Sort/Term 加法扩展与断言闭包

Co-Authored-By: Claude Code <noreply@anthropic.com>"
```

---

### Task 2: 账本操作（声明/激活/分枝/边）

**Files:**
- Create: `packages/proof-core/src/v2/ledger.ts`
- Test: `packages/proof-core/test/v2/ledger.test.ts`

**Interfaces:**
- Consumes: Task 1 的类型与 `initLedger`。
- Produces（后续 handler 全部经由这些操作改账本）:
  - `declareProp(st, entry): LedgerState`（入账 + owner 变量性质链追加）
  - `declareVar(st, v: VarEntry): LedgerState`
  - `activateVar(st, name, byProp): LedgerState`
  - `setColor(st, id, color, badge?): LedgerState`
  - `recordEdge(st, edge): LedgerState`
  - `isEstablished(st, id): boolean`（非灰）
  - `visiblePropIds(st): string[]`（分枝内 = 全局 + 分枝命题）
  - `openBranch(st, targetPropId): LedgerState`（已开则 throw）
  - `closeBranchWith(st): LedgerState`（分枝命题/边/激活回滚；`refutationTarget` 命题改绿并入外层）
  - `abortBranch(st): LedgerState`
  - `branchError(st): string | null`（单层限制的文案，handler 直接用）

- [ ] **Step 1: 写失败测试**

```ts
import { describe, it, expect } from 'vitest';
import { gt, vr } from '../../src/statement';
import { initLedger, assertedForm } from '../../src/v2/types';
import type { LedgerState, PropEntry, VarEntry } from '../../src/v2/types';
import {
  declareProp, declareVar, activateVar, setColor, recordEdge,
  isEstablished, visiblePropIds, openBranch, closeBranchWith, abortBranch, branchError,
} from '../../src/v2/ledger';
import { emptyCfg, mkLedger } from './helpers';

export function prop(id: string, color: PropColor = 'gray', formula = gt(vr('a', 'Real'), num0())): PropEntry {
  return { id, params: [], formula, color, badge: null, source: 'declared' };
}
function num0() { return { kind: 'num' as const, value: '0' }; }
```

（上面的 `prop`/`num0` 实际放入 `test/v2/helpers.ts` 并导出，供后续任务复用；本文件从 helpers 导入。）

```ts
describe('声明与激活', () => {
  it('declareProp 入账保序，owner 变量性质链追加', () => {
    let st = mkLedger();
    st = declareVar(st, { name: 's', sort: 'Real', active: true, props: [] });
    st = declareProp(st, { id: 's.p', owner: 's', params: [], formula: gt(vr('s', 'Real'), num0()), color: 'blue', badge: null, source: 'theorem' });
    expect(st.order).toEqual(['s.p']);
    expect(st.vars['s']!.props).toEqual(['s.p']);
  });
  it('* 新变量激活前 isEstablished 不可见（变量由承载命题激活）', () => {
    let st = mkLedger();
    st = declareVar(st, { name: 'x0', sort: 'Real', active: false, props: [] });
    st = declareProp(st, prop('S'));
    st = setColor(st, 'S', 'blue');
    st = activateVar(st, 'x0', 'S');
    expect(st.vars['x0']!.active).toBe(true);
    expect(st.vars['x0']!.activatedBy).toBe('S');
  });
});

describe('反证分枝', () => {
  it('closeBranchWith：目标命题改绿、分枝命题/边回滚、激活回滚', () => {
    let st = mkLedger();
    st = declareProp(st, prop('T', 'gray'));            // 反证目标（枝外）
    st = declareVar(st, { name: 'x0', sort: 'Real', active: false, props: [] });
    st = openBranch(st, 'T');
    st = declareProp(st, prop('S', 'gray'));
    st = setColor(st, 'S', 'blue');
    st = activateVar(st, 'x0', 'S');
    st = recordEdge(st, { premises: ['S'], conclusion: 'S' });
    st = closeBranchWith(st);
    expect(st.props['S']).toBeUndefined();
    expect(st.order).toEqual(['T']);
    expect(st.edges).toEqual([]);
    expect(st.vars['x0']!.active).toBe(false);          // 激活回滚
    expect(st.props['T']!.color).toBe('green');         // refutationTarget 并入
    expect(st.refutationTarget).toBeNull();
    expect(st.branch).toBeNull();
  });
  it('abortBranch：同样的回滚但不改任何颜色', () => {
    let st = mkLedger();
    st = declareProp(st, prop('T'));
    st = openBranch(st, 'T');
    st = declareProp(st, prop('S'));
    st = setColor(st, 'S', 'blue');
    st = abortBranch(st);
    expect(st.props['S']).toBeUndefined();
    expect(st.props['T']!.color).toBe('gray');
  });
  it('未开枝时 close/abort 与 branchError', () => {
    const st = mkLedger();
    expect(branchError(st)).toBeNull();
    expect(() => closeBranchWith(st)).toThrow();
    expect(() => abortBranch(st)).toThrow();
  });
});
```

- [ ] **Step 2: 运行确认失败**

Run: `pnpm --filter @proof/core exec vitest run test/v2/ledger.test.ts`
Expected: FAIL（`src/v2/ledger` 不存在）。

- [ ] **Step 3: 实现 `src/v2/ledger.ts`**

```ts
// v2 账本操作：全部不可变（spec §4）
import type { LedgerState, PropColor, PropBadge, PropEntry, RelEdge, VarEntry } from './types';

export function declareVar(st: LedgerState, v: VarEntry): LedgerState {
  // 分枝内新建变量自动登记，回滚时删除
  const marked = st.branch === null ? st : { ...st, branch: { ...st.branch, newVars: [...st.branch.newVars, v.name] } };
  return { ...marked, vars: { ...marked.vars, [v.name]: v } };
}

export function declareProp(st: LedgerState, entry: PropEntry): LedgerState {
  const vars = entry.owner && st.vars[entry.owner]
    ? { ...st.vars, [entry.owner]: { ...st.vars[entry.owner]!, props: [...st.vars[entry.owner]!.props, entry.id] } }
    : st.vars;
  // 分枝内声明的命题自动登记，回滚时删除
  const marked = st.branch === null ? st : { ...st, branch: { ...st.branch, propIds: [...st.branch.propIds, entry.id] } };
  return { ...marked, props: { ...marked.props, [entry.id]: entry }, order: [...marked.order, entry.id], vars };
}

export function setColor(st: LedgerState, id: string, color: PropColor, badge: PropBadge = null): LedgerState {
  const cur = st.props[id];
  if (cur === undefined) throw new Error(`setColor: 未知命题 ${id}`);
  return { ...st, props: { ...st.props, [id]: { ...cur, color, badge } } };
}

export function recordEdge(st: LedgerState, edge: RelEdge): LedgerState {
  return { ...st, edges: [...st.edges, edge] };
}

export function activateVar(st: LedgerState, name: string, byProp: string): LedgerState {
  const v = st.vars[name];
  if (v === undefined) throw new Error(`activateVar: 未知变量 ${name}`);
  // 激活前状态自动进回滚表
  const marked = st.branch === null
    ? st
    : { ...st, branch: { ...st.branch, activated: [...st.branch.activated, name], prevVarState: { ...st.branch.prevVarState, [name]: v.active } } };
  return { ...marked, vars: { ...marked.vars, [name]: { ...v, active: true, activatedBy: byProp } } };
}

export function isEstablished(st: LedgerState, id: string): boolean {
  return st.props[id] !== undefined && st.props[id]!.color !== 'gray';
}

export function visiblePropIds(st: LedgerState): string[] {
  return st.order;
}

export function branchError(st: LedgerState): string | null {
  return st.branch === null ? null : '反证分支进行中：请先完成矛盾语句或放弃反证。';
}

export function openBranch(st: LedgerState, targetPropId: string): LedgerState {
  if (st.branch !== null) throw new Error('branch already open');
  return {
    ...st, refutationTarget: targetPropId,
    branch: { propIds: [], edgeCount: st.edges.length, activated: [], newVars: [], prevVarState: {} },
  };
}

function rollback(st: LedgerState): LedgerState {
  const branch = st.branch!;
  const props = { ...st.props };
  const order = st.order.filter((id) => !branch.propIds.includes(id));
  for (const id of branch.propIds) delete props[id];
  const vars = { ...st.vars };
  for (const name of branch.activated) {
    const v = vars[name]!;
    vars[name] = { ...v, active: branch.prevVarState[name] ?? false, activatedBy: undefined };
  }
  for (const name of branch.newVars) delete vars[name];
  return { ...st, props, order, vars, edges: st.edges.slice(0, branch.edgeCount), branch: null };
}

export function closeBranchWith(st: LedgerState): LedgerState {
  if (st.branch === null) throw new Error('no branch');
  const target = st.refutationTarget!;
  const out = rollback({ ...st, refutationTarget: null });
  return setColor(out, target, 'green');
}

export function abortBranch(st: LedgerState): LedgerState {
  if (st.branch === null) throw new Error('no branch');
  return rollback({ ...st, refutationTarget: null });
}
```

同时把 Task 1 helpers.ts 里 `initLedger` 的 import 位置核对为 `../../src/v2/types`（Step 3 已如此）。

- [ ] **Step 4: 运行确认通过**

Run: `pnpm --filter @proof/core exec vitest run test/v2/ledger.test.ts`
Expected: PASS。

- [ ] **Step 5: 全量回归 + 提交**

Run: `pnpm --filter @proof/core test`（全绿）

```bash
git add packages/proof-core/src/v2/ledger.ts packages/proof-core/test/v2/
git commit -m "feat(core): v2 账本操作——声明/染色/激活/单层反证分枝回滚

Co-Authored-By: Claude Code <noreply@anthropic.com>"
```


### Task 3: v2 项/公式解析器

**Files:**
- Create: `packages/proof-core/src/v2/parse.ts`
- Test: `packages/proof-core/test/v2/parse.test.ts`

**Interfaces:**
- Consumes: Task 1 的 `Sort` 扩展、`ParamDecl`；v1 的 `substStmt`（bound 参数代入）。
- Produces:
  - `type Parsed<T> = { ok: true; value: T } | { ok: false; reason: string }`
  - `SORT_WORDS: Record<string, Sort>`（`ℝ→Real`、`ℝ⁺/ℝ+→RealPos`、`ℚ→Rat`、`ℚ⁺→RatPos`、`ℕ→Nat`、`ℕ*→NatPos`、`ℤ→Int`、`set→RSet`、`seq→Seq`、`int→Intv`、`oint→IntvOpen`、`cint→IntvClosed`、`ints→IntvSeq`、`oints→IntvSeqOpen`、`cints→IntvSeqClosed`）
  - `parseTerm(text, env: Record<string,Sort>): Parsed<Term>`
  - `parseFormula(text, env: Record<string,Sort>): Parsed<{ params: ParamDecl[]; formula: Stmt }>`
  - `SET_ELEM_SORT: Partial<Record<Sort, Sort>>`（RSet→Real、Seq/IntvSeq 族→Real 的元素排序表，供 `∀t∈ℕ` / `t∈A` 定型）

语法（spec §3.1–§3.3 的规范文本）：
- 公式 `= declGroup? expr`；`declGroup = '(' typedDecl (',' typedDecl)* ')'`；typedDecl `= sortWord '*'? name ('=' term)?`。
- `expr` 运算优先级从低到高：`⟶`（蕴含）→ `∩ ∪`（且/或）→ 关系（`< ≤ > ≥ = ≠ ∈ ⊂`）→ `+ −` → `* /` → `**` → 一元 `−` → primary。
- 量词可出现在 primary 位置：`('∀'|'∃') binder ',' expr`，**体吃到句末**（v1 约定）。binder 三形：`sortWord name 条件?`（`∀ℕ n`、`∀ℝ b>0`，条件编码为 `imp(条件, body)`）、`name∈term`（`∀t∈ℕ`，排序取 `SET_ELEM_SORT`）。
- primary：数（含小数）、名（字母/希腊/数字/`_`/下标字符 ₀-₉ₙᵢ…）、`abs(expr)`、`(`expr`)`、区间（仅出现在 `∈/⊂` 右侧与构造语句：`[a,b] (a,b] [a,b) (a,b)`，`clo` 分别为 closed/open/rightOpen/leftOpen——`(a,b)` 形态仅在关系右侧按区间解析）。
- 名查找顺序：declGroup/量词引入的局部名 → env；查不到报 `未知变量「x」`。

- [ ] **Step 1: 写失败测试**

```ts
import { describe, it, expect } from 'vitest';
import { parseTerm, parseFormula } from '../../src/v2/parse';

const env = { s: 'Real', x0: 'Real', m: 'Nat', A: 'RSet', aₙ: 'Seq' };

describe('parseTerm', () => {
  it('算式、幂、abs、区间', () => {
    expect(parseTerm('2**(-n)+1', env)).toMatchObject({ ok: true });
    expect(parseTerm('abs(s-1)', env)).toMatchObject({ ok: true });
    const itv = parseTerm('[0,1/n]', env);
    expect(itv.ok && itv.value.kind === 'interval' && itv.value.clo === 'closed').toBe(true);
    const half = parseTerm('(a,b]', { a: 'Real', b: 'Real' });
    expect(half.ok && half.value.kind === 'interval' && half.value.clo === 'leftOpen').toBe(true);
  });
  it('未知变量报错（Review Focus #2 的项级部分）', () => {
    const r = parseTerm('x+1', env);
    expect(r.ok).toBe(false);
    expect(r.ok === false && r.reason).toContain('未知变量');
  });
});

describe('parseFormula', () => {
  it('量词条件编码为 imp：∀ℝ b>0, ∃ℕ t, t>s-1', () => {
    const r = parseFormula('∀ℝ b>0, ∃ℕ t, t>s-1', env);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.formula.kind).toBe('forall');
    expect(r.value.formula.body.kind).toBe('implies');   // b>0 作为前件
    expect(r.value.params).toEqual([]);                  // 量词变量不是 ParamDecl
  });
  it('declGroup：* 新变量 / * 绑定 / 形参', () => {
    const r = parseFormula('(ℝ *x0, ℕ m, ℝ *M=x0) x0≥m ∧ ∀ℕ n, M+n>M', env);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.params.map((p) => [p.name, p.kind])).toEqual([['x0', 'new'], ['m', 'formal'], ['M', 'bound']]);
    expect(r.value.formula.kind).toBe('and');
  });
  it('∈ 绑定与逻辑且内嵌量词：∀t∈ℕ 与 (∀x∈A 形式)', () => {
    const r = parseFormula('(ℕ *a) a∈A ∧ ∀t∈A, a≤t', { A: 'RSet' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.formula.kind).toBe('and');
    expect(r.value.formula.parts[1]!.kind).toBe('forall');
  });
  it('形参捕获：局部名与 env 重名报错', () => {
    const r = parseFormula('(ℝ s) s>0', env);   // s 已在 env
    expect(r.ok).toBe(false);
  });
});
```

- [ ] **Step 2: 运行确认失败**

Run: `pnpm --filter @proof/core exec vitest run test/v2/parse.test.ts`
Expected: FAIL（模块不存在）。

- [ ] **Step 3: 实现 `src/v2/parse.ts`**

完整实现（约 230 行，一次给出）：

```ts
// v2 规范文本解析器（spec §3.1–§3.3）。输出复用 v1 的 Term/Stmt AST。
import type { Sort, Stmt, Term } from '../types';
import { substStmt } from '../matcher';
import type { ParamDecl } from './types';

export type Parsed<T> = { ok: true; value: T } | { ok: false; reason: string };
const ok = <T>(value: T): Parsed<T> => ({ ok: true, value });
const bad = (reason: string): Parsed<never> => ({ ok: false, reason });

export const SORT_WORDS: Record<string, Sort> = {
  'ℝ': 'Real', 'ℝ⁺': 'RealPos', 'ℝ+': 'RealPos', 'ℚ': 'Rat', 'ℚ⁺': 'RatPos',
  'ℕ': 'Nat', 'ℕ*': 'NatPos', 'ℤ': 'Int', 'set': 'RSet', 'seq': 'Seq',
  'int': 'Intv', 'oint': 'IntvOpen', 'cint': 'IntvClosed',
  'ints': 'IntvSeq', 'oints': 'IntvSeqOpen', 'cints': 'IntvSeqClosed',
};

/** 集合/序列变量的元素排序（`∀t∈ℕ`、`t∈A` 定型用） */
export const SET_ELEM_SORT: Partial<Record<Sort, Sort>> = {
  RSet: 'Real', Seq: 'Real', IntSeq: 'Real', IntvSeq: 'Intv', IntvSeqOpen: 'Intv', IntvSeqClosed: 'Intv',
};

const NAME_CHARS = /[A-Za-zΑ-Ωα-ω0-9_₀-₉ₐ-ₜᵢ]/;

class Lexer {
  pos = 0;
  constructor(public src: string) {}
  ws(): void { while (this.pos < this.src.length && /\s/.test(this.src[this.pos]!)) this.pos++; }
  peek(): string { this.ws(); return this.src[this.pos] ?? ''; }
  /** 先试双字符号（**、ℝ⁺ 等），再单字 */
  take(...syms: string[]): string | null {
    this.ws();
    for (const s of syms) {
      if (this.src.startsWith(s, this.pos)) { this.pos += s.length; return s; }
    }
    return null;
  }
  name(): string | null {
    this.ws();
    let out = '';
    while (this.pos < this.src.length && NAME_CHARS.test(this.src[this.pos]!)) {
      out += this.src[this.pos]!; this.pos++;
    }
    return out === '' ? null : out;
  }
  number(): string | null {
    this.ws();
    const m = /^\d+(\.\d+)?/.exec(this.src.slice(this.pos));
    if (m === null) return null;
    this.pos += m[0].length;
    return m[0];
  }
}

const SORT_KEYS = Object.keys(SORT_WORDS).sort((a, b) => b.length - a.length);
const RELS: Record<string, string> = { '<': 'lt', '≤': 'le', '>': 'gt', '≥': 'ge', '=': 'eq', '≠': 'ne', '∈': 'in', '⊂': 'subset' };

class Parser {
  lx: Lexer;
  local: Record<string, Sort> = {};
  params: ParamDecl[] = [];
  constructor(src: string, public env: Record<string, Sort>) { this.lx = new Lexer(src); }

  sortWord(): Sort | null {
    const w = this.lx.take(...SORT_KEYS);
    return w === null ? null : SORT_WORDS[w]!;
  }
  sortOfName(n: string): Sort | null { return this.local[n] ?? this.env[n] ?? null; }

  /** typedDecl：sortWord '*'? name ('=' term)?——绑定参数当场代入由调用方处理 */
  typedDecl(): { decl: ParamDecl; init?: Term } | null {
    const save = this.lx.pos;
    const sort = this.sortWord();
    if (sort === null) { this.lx.pos = save; return null; }
    const starred = this.lx.take('*') !== null;
    const name = this.lx.name();
    if (name === null) { this.lx.pos = save; return null; }
    if (!starred && (this.local[name] !== undefined || this.env[name] !== undefined)) {
      throw new Error(`形参「${name}」与已有变量重名，如指现有变量请加 *`);
    }
    let kind: ParamDecl['kind'] = starred ? (sort === this.env[name] ? 'ref' : 'new') : 'formal';
    if (starred && this.env[name] !== undefined && sort === this.env[name]) kind = 'ref';
    const decl: ParamDecl = { name, sort, kind };
    let init: Term | undefined;
    if (this.lx.take('=') !== null) {
      init = this.term();
      if (kind !== 'ref') kind = 'bound';   // 非引用带 = 为绑定
      decl.kind = kind;
      decl.initTerm = init;
    } else if (kind === 'formal' && this.env[name] !== undefined) {
      throw new Error(`形参「${name}」与已有变量重名，如指现有变量请加 *`);
    }
    this.local[name] = sort;
    this.params.push(decl);
    return { decl, init };
  }

  declGroup(): boolean {
    const save = this.lx.pos;
    if (this.lx.take('(') === null) return false;
    try {
      do {
        const d = this.typedDecl();
        if (d === null) throw new Error('声明组里的类型声明无法解析');
      } while (this.lx.take(',') !== null);
      if (this.lx.take(')') === null) throw new Error('声明组缺右括号');
      return true;
    } catch (e) {
      this.lx.pos = save; this.params = [];
      void e; return false;
    }
  }

  expr(): Stmt {
    const q = this.lx.peek();
    if (q === '∀' || q === '∃') return this.quantified(q === '∀' ? 'forall' : 'exists');
    const left = this.cmp();
    const op = this.lx.take('⟶', '∩', '∪');
    if (op === null) return left;
    const right = this.expr();
    if (op === '⟶') return { kind: 'implies', antecedent: left, consequent: right };
    return { kind: op === '∩' ? 'and' : 'or', parts: [left, right] };
  }

  cmp(): Stmt {
    const left = this.sum();
    const rel = this.lx.take(...Object.keys(RELS).sort((a, b) => b.length - a.length));
    if (rel === null) return left;
    const right = this.relRhs();
    return { kind: 'atom', pred: RELS[rel]!, args: [left, right] };
  }

  /** ∈/⊂ 右侧允许区间与集合名；`(a,b)` 在此按开区间解析 */
  relRhs(): Term {
    this.lx.ws();
    const c = this.lx.peek();
    if (c === '[' || c === '(') {
      const save = this.lx.pos;
      const itv = this.tryInterval();
      if (itv !== null) return itv;
      this.lx.pos = save;
    }
    return this.sum();
  }

  tryInterval(): Term | null {
    const save = this.lx.pos;
    const open = this.lx.take('[', '(');
    if (open === null) return null;
    let lo: Term;
    try { lo = this.sum(); } catch { this.lx.pos = save; return null; }
    if (this.lx.take(',') === null) { this.lx.pos = save; return null; }
    const hi = this.sum();
    const close = this.lx.take(']', ')');
    if (close === null) { this.lx.pos = save; return null; }
    const kind: 'closed' | 'open' | 'leftOpen' | 'rightOpen' =
      open === '[' && close === ']' ? 'closed' : open === '(' && close === ')' ? 'open' : open === '(' ? 'leftOpen' : 'rightOpen';
    return { kind: 'interval', lo, hi, clo: kind };
  }

  sum(): Term {
    let left = this.prod();
    for (;;) {
      const op = this.lx.take('+', '-', '−');
      if (op === null) return left;
      const right = this.prod();
      left = { kind: 'binop', op: op === '+' ? 'plus' : 'minus', left, right: right };
    }
  }

  prod(): Term {
    let left = this.unary();
    for (;;) {
      if (this.lx.take('**') !== null) { left = { kind: 'pow', base: left, exp: this.unary() }; continue; }
      const op = this.lx.take('*', '/', '×', '÷');
      if (op === null) return left;
      const right = this.unary();
      left = { kind: 'binop', op: op === '*' || op === '×' ? 'times' : 'div', left, right };
    }
  }

  unary(): Term {
    if (this.lx.take('-', '−') !== null) {
      const inner = this.unary();
      return inner.kind === 'num' ? { kind: 'num', value: '-' + inner.value } : { kind: 'binop', op: 'minus', left: { kind: 'num', value: '0' }, right: inner };
    }
    return this.primary();
  }

  quantified(quant: 'forall' | 'exists'): Stmt {
    const save = this.lx.pos;
    // binder 三形：sortWord+name+cond? | name∈term
    const sort = this.sortWord();
    if (sort !== null) {
      const name = this.lx.name();
      if (name === null) throw new Error('量词后缺变量名');
      if (this.local[name] !== undefined || this.env[name] !== undefined) throw new Error(`量词变量「${name}」与已有变量重名`);
      this.local[name] = sort;
      let cond: Stmt | null = null;
      const rel = this.lx.take(...Object.keys(RELS).filter((k) => k !== '∈' && k !== '⊂').sort((a, b) => b.length - a.length));
      if (rel !== null) cond = { kind: 'atom', pred: RELS[rel]!, args: [this.localVar(name), this.sum()] };
      if (this.lx.take(',') === null) throw new Error('量词后缺逗号');
      const body = this.expr();
      const wrapped = cond === null ? body : { kind: 'implies', antecedent: cond, consequent: body };
      return { kind: quant, var: name, sort, body: wrapped };
    }
    this.lx.pos = save;
    const name = this.lx.name();
    if (name !== null && this.lx.take('∈') !== null) {
      const setTerm = this.sum();
      const elemSort = setTerm.kind === 'var' ? SET_ELEM_SORT[this.sortOfName(setTerm.name) ?? 'Real'] ?? 'Real' : 'Real';
      if (this.local[name] !== undefined || this.env[name] !== undefined) throw new Error(`量词变量「${name}」与已有变量重名`);
      this.local[name] = elemSort;
      if (this.lx.take(',') === null) throw new Error('量词后缺逗号');
      const body = this.expr();
      return { kind: quant, var: name, sort: elemSort, body: { kind: 'implies', antecedent: { kind: 'atom', pred: 'in', args: [this.localVar(name), setTerm] }, consequent: body } };
    }
    throw new Error('量词 binder 无法解析');
  }

  localVar(name: string): Term { return { kind: 'var', name, sort: this.local[name] ?? this.env[name] ?? 'Real' }; }

  primary(): Term {
    const c = this.lx.peek();
    if (c === '∀' || c === '∃') throw new Error('量词只能出现在公式层级');
    if (this.lx.take('abs') !== null && this.lx.take('(') !== null) {
      const inner = this.sum();
      if (this.lx.take(')') === null) throw new Error('abs 缺右括号');
      return { kind: 'abs', inner };
    }
    const num = this.lx.number();
    if (num !== null) return { kind: 'num', value: num };
    const name = this.lx.name();
    if (name !== null) {
      // 函数名：lim/limsup/liminf/card/subseq 解析为 apply（f 用 const 名占位，排序推断给 Real）
      if (['lim', 'limsup', 'liminf', 'card', 'subseq'].includes(name) && this.lx.take('(') !== null) {
        const inner = this.sum();
        if (this.lx.take(')') === null) throw new Error(`${name} 缺右括号`);
        return { kind: 'apply', f: { kind: 'const', name, sort: 'RSet' }, arg: inner };
      }
      // 谓词调用：未知名 + '(' → v2 谓词原子（如 covered(I, Iₙ)），参数逐项解析
      if (this.sortOfName(name) === null && this.lx.take('(') !== null) {
        const args: Term[] = [this.sum()];
        while (this.lx.take(',') !== null) args.push(this.sum());
        if (this.lx.take(')') === null) throw new Error(`${name} 缺右括号`);
        return { kind: 'atom', pred: name, args } as unknown as Term; // 谓词原子只在 cmp/∈ 位置之外成项——由调用方保证
      }
      // 内建数集常量
      if (this.sortOfName(name) === null && ['ℕ', 'ℚ', 'ℤ', 'ℝ'].includes(name)) {
        return { kind: 'var', name, sort: 'RSet' };
      }
      if (this.sortOfName(name) === null) {
        // 后继下标约定：Baseₙ₊₁ 按 Baseₙ 的排序放行（名字保持原文；区间列条件需要）
        const base = name.replace(/ₙ₊₁$/, 'ₙ');
        if (base !== name && this.sortOfName(base) !== null) return { kind: 'var', name, sort: this.sortOfName(base)! };
        throw new Error(`未知变量「${name}」`);
      }
      return this.localVar(name);
    }
    if (c === '(') {
      this.lx.pos++;
      const inner = this.sum();
      if (this.lx.take(')') === null) throw new Error('缺右括号');
      return inner;
    }
    throw new Error(`无法解析的位置：${this.lx.src.slice(this.lx.pos, this.lx.pos + 8) || '末尾'}`);
  }

  formula(): { params: ParamDecl[]; formula: Stmt } {
    this.declGroup();
    const result = this.expr();
    if (this.lx.peek() !== '') throw new Error(`公式尾部有多余内容：${this.lx.src.slice(this.lx.pos)}`);
    const bound = this.params.filter((p) => p.kind === 'bound' && p.initTerm !== undefined);
    if (bound.length > 0) {
      const m: Record<string, Term> = {};
      for (const b of bound) m[b.name] = b.initTerm!;
      result = substStmt(result, m);
    }
    return { params: this.params, formula: result };
  }
}
```

顶层导出：

```ts
export function parseTerm(text: string, env: Record<string, Sort>): Parsed<Term> {
  try {
    const p = new Parser(text, env);
    const t = p.sum();
    if (p.lx.peek() !== '') return bad(`尾部多余内容：${text.slice(p.lx.pos)}`);
    return ok(t);
  } catch (e) { return bad(e instanceof Error ? e.message : String(e)); }
}

export function parseFormula(text: string, env: Record<string, Sort>): Parsed<{ params: ParamDecl[]; formula: Stmt }> {
  try { return ok(new Parser(text, env).formula()); }
  catch (e) { return bad(e instanceof Error ? e.message : String(e)); }
}
```

**实现注意（写给执行者）**：
- `typedDecl` 里 `kind` 的判定顺序：先看 `*`，再看 `=init`；ref 带 `=` 时按 bound 处理。测试前先按此对齐行为。

- [ ] **Step 4: 运行确认通过**

Run: `pnpm --filter @proof/core exec vitest run test/v2/parse.test.ts`
Expected: PASS。

- [ ] **Step 5: 全量回归 + 提交**

Run: `pnpm --filter @proof/core test`（全绿）

```bash
git add packages/proof-core/src/v2/parse.ts packages/proof-core/test/v2/parse.test.ts
git commit -m "feat(core): v2 规范文本解析器——项/公式/量词/声明组/区间

Co-Authored-By: Claude Code <noreply@anthropic.com>"
```

---

### Task 4: 语句解析（九种句式的规范文本 → LedgerStep）

**Files:**
- Create: `packages/proof-core/src/v2/statements.ts`
- Test: `packages/proof-core/test/v2/statements.test.ts`

**Interfaces:**
- Consumes: Task 3 的 `parseFormula/parseTerm/SORT_WORDS/Parsed`。
- Produces（engine 与测试用）:
  - `parseDeclStep(text, env?): Parsed<{ name: string; params: ParamDecl[]; formula: Stmt }>`，文本形如 `lem T = (ℝ x) ∀ℕ n, x<n`；env = 现有变量排序表（bound 参数引用现有变量时必需）
  - `parseConstructStep(text): Parsed<{ decl: ParamDecl; init?: Term; cond?: Term }>`，文本形如 `ℝ+ a∈(0,1)`、`ints I_n=[0,1/n]`、`set A`
  - `parseJudgeStep(text): Parsed<{ premises: string[]; conclusion: string }>`，文本形如 `(M1)∩(N)⟹(Q)`、`(P)⟹(Q)`
  - `parseTranslateStep(text): Parsed<{ conclusion: string }>`，文本形如 `依题意：(T)`
  - `parseRefuteStep(text, env?): Parsed<{ target: string; negate: string; inlineDecl?: string }>`，文本形如 `反证：假设(T)不成立，即(S)` 或 `反证：假设(T)不成立，即 lem S = (ℝ *x0) ∀ℕ n, x0≥n`
  - `parseContradictionStep(text): Parsed<{ left: string; right: string; qed: string }>`，文本形如 `(J3)与(J4)矛盾，故(T)`
  - `parseNoticeStep(text): Parsed<{ prop: string }>`，文本形如 `注意到(N1)`
  - `parseTheoremFnStep(text): Parsed<{ fnZh: string; args: string[]; outVar?: string; premises: string[]; conclusion?: string }>`，文本形如 `ℝ s=sup(set ℕ→U)`、`收敛数列有界：(P)⟸(Q)`

- [ ] **Step 1: 写失败测试**

```ts
import { describe, it, expect } from 'vitest';
import {
  parseDeclStep, parseConstructStep, parseJudgeStep, parseTranslateStep,
  parseRefuteStep, parseContradictionStep, parseNoticeStep, parseTheoremFnStep,
} from '../../src/v2/statements';

describe('语句解析', () => {
  it('decl：lem 名 + 声明组 + 公式', () => {
    const r = parseDeclStep('lem T = (ℝ x) ∃ℕ n, x<n');
    expect(r.ok && r.value.name === 'T' && r.value.params.length === 1).toBe(true);
  });
  it('construct：初始化 / 条件 / 裸声明', () => {
    expect(parseConstructStep('ints I_n=[0,1/n]').ok).toBe(true);
    const c = parseConstructStep('ℝ+ a∈(0,1)');
    expect(c.ok && c.value.cond !== undefined && c.value.init === undefined).toBe(true);
    expect(parseConstructStep('set A').ok).toBe(true);
  });
  it('judge：∩ 前提拆分', () => {
    const r = parseJudgeStep('(M1)∩(N)⟹(Q)');
    expect(r.ok && r.value.premises).toEqual(['M1', 'N']);
    expect(r.ok && r.value.conclusion).toBe('Q');
  });
  it('refute：内联声明捕获原文', () => {
    const r = parseRefuteStep('反证：假设(T)不成立，即 lem S = (ℝ *x0) ∀ℕ n, x0≥n');
    expect(r.ok && r.value.target === 'T' && r.value.negate === 'S').toBe(true);
    expect(r.ok && r.value.inlineDecl).toContain('∀ℕ n');
  });
  it('contradiction / notice / translate', () => {
    expect(parseContradictionStep('(J3)与(J4)矛盾，故(T)').ok).toBe(true);
    expect(parseNoticeStep('注意到(N1)').ok && parseNoticeStep('注意到(N1)').value.prop === 'N1').toBe(true);
    expect(parseTranslateStep('依题意：(T)').ok).toBe(true);
  });
  it('theoremFn：函数型与判定型', () => {
    const f = parseTheoremFnStep('ℝ s=sup(set ℕ→U)');
    expect(f.ok && f.value.fnZh === 'sup' && f.value.outVar === 's' && f.value.args).toEqual(['set ℕ']);
    const j = parseTheoremFnStep('收敛数列有界：(P)⟸(Q)');
    expect(j.ok && j.value.fnZh === '收敛数列有界' && j.value.conclusion === 'P' && j.value.premises).toEqual(['Q']);
  });
});
```

- [ ] **Step 2: 运行确认失败**

Run: `pnpm --filter @proof/core exec vitest run test/v2/statements.test.ts`
Expected: FAIL。

- [ ] **Step 3: 实现 `src/v2/statements.ts`**

```ts
// v2 句式规范文本 → 结构化步骤片段（spec §3.4）。UI 表单最终也生成这些文本。
import type { Sort, Stmt, Term } from '../types';
import type { ParamDecl } from './types';
import { parseFormula, parseTerm, SORT_WORDS, type Parsed } from './parse';

const bad = <T>(reason: string): Parsed<T> => ({ ok: false, reason });
const SORT_KEYS = Object.keys(SORT_WORDS).sort((a, b) => b.length - a.length);

function splitTop(text: string, sep: string): string[] | null {
  // 按顶层（非括号内）分隔符切
  const out: string[] = []; let depth = 0; let cur = '';
  for (const ch of text) {
    if (ch === '(' || ch === '【') depth++;
    if (ch === ')' || ch === '】') depth--;
    if (ch === sep && depth === 0) { out.push(cur); cur = ''; } else cur += ch;
  }
  out.push(cur);
  return out;
}

/** 识别 `set ℕ` / `seq *aₙ` / `ℝ x` 等定理函数参数，返回去掉类型词后的项文本与排序 */
export function parseFnArg(text: string, env: Record<string, Sort>): Parsed<{ sort?: Sort; termText: string }> {
  const t = text.trim();
  for (const w of SORT_KEYS) {
    if (t.startsWith(w)) {
      const rest = t.slice(w.length).trim();
      const starred = rest.startsWith('*');
      return { ok: true, value: { sort: SORT_WORDS[w]!, termText: starred ? rest.slice(1) : rest } };
    }
  }
  return { ok: true, value: { termText: t } };
}

function paren(text: string): string | null {
  const m = /^[（(]([^）)]+)[）)]$/.exec(text.trim());
  return m === null ? null : m[1]!.trim();
}

export function parseDeclStep(text: string, env: Record<string, Sort> = {}): Parsed<{ name: string; params: ParamDecl[]; formula: Stmt }> {
  const m = /^lem\s+([^=：:\s]+)\s*=\s*(.+)$/.exec(text.trim());
  if (m === null) return bad('命题语句形如：lem 名 = (声明组) 公式');
  const f = parseFormula(m[2]!, env);
  if (!f.ok) return f;
  return { ok: true, value: { name: m[1]!, params: f.value.params, formula: f.value.formula } };
}

export function parseConstructStep(text: string): Parsed<{ decl: ParamDecl; init?: Term; cond?: Term }> {
  const t = text.trim();
  const env: Record<string, Sort> = {};
  const eq = t.indexOf('=');
  const isIn = /[∈]/.test(t) && eq === -1;
  const head = eq >= 0 ? t.slice(0, eq) : isIn ? t.slice(0, t.indexOf('∈')) : t;
  const tail = eq >= 0 ? t.slice(eq + 1) : isIn ? t.slice(t.indexOf('∈') + 1) : undefined;
  // head：类型词 + *? + 名
  let sort: Sort | null = null; let rest = head.trim();
  for (const w of SORT_KEYS) {
    if (rest.startsWith(w)) { sort = SORT_WORDS[w]!; rest = rest.slice(w.length).trim(); break; }
  }
  if (sort === null) return bad(`构造语句需以类型词开头（${SORT_KEYS.join(' ')}）`);
  const starred = rest.startsWith('*');
  if (starred) rest = rest.slice(1).trim();
  const name = rest;
  if (name === '') return bad('构造语句缺变量名');
  if (env[name] !== undefined) return bad(`变量「${name}」已存在`);
  const decl: ParamDecl = { name, sort, kind: 'new' };
  if (tail === undefined) return { ok: true, value: { decl } };
  const pv = parseTerm(tail.trim(), env);
  if (!pv.ok) return pv;
  if (eq >= 0) return { ok: true, value: { decl, init: pv.value } };
  return { ok: true, value: { decl, cond: pv.value } };
}

export function parseJudgeStep(text: string): Parsed<{ premises: string[]; conclusion: string }> {
  const m = /^(.+)(⟹|=>)(.+)$/.exec(text.replace(/\s/g, ''));
  if (m === null) return bad('判断语句形如：(P)∩(Q)⟹(R)');
  const leftParts = splitTop(m[1]!, '∩')!.map((s) => paren(s)).filter((s): s is string => s !== null);
  if (leftParts.length === 0 || splitTop(m[1]!, '∩')!.some((s) => paren(s) === null)) return bad('判断语句前提须为括号包裹的命题名');
  const conc = paren(m[3]!);
  if (conc === null) return bad('判断语句结论须为括号包裹的命题名');
  return { ok: true, value: { premises: leftParts, conclusion: conc } };
}

export function parseTranslateStep(text: string): Parsed<{ conclusion: string }> {
  const m = /^依题意[:：]\s*[^A-Za-z]*[\(（]([^）)]+)[）)]$/.exec(text.trim());
  if (m === null) return bad('直译形如：依题意：(T)');
  return { ok: true, value: { conclusion: m[1]! } };
}

export function parseRefuteStep(text: string, env: Record<string, Sort> = {}): Parsed<{ target: string; negate: string; inlineDecl?: string }> {
  const m = /^反证[:：]\s*假设[\(（]([^）)]+)[）)]不成立，即\s*(.+)$/.exec(text.trim());
  if (m === null) return bad('反证形如：反证：假设(T)不成立，即(S) 或 即 lem S = …');
  const rest = m[2]!.trim();
  if (rest.startsWith('lem')) {
    const d = parseDeclStep(rest, env);
    if (!d.ok) return d;
    return { ok: true, value: { target: m[1]!, negate: d.value.name, inlineDecl: rest } };
  }
  const p = paren(rest);
  if (p === null) return bad('反证的 p 空位须为命题名或内联 lem 声明');
  return { ok: true, value: { target: m[1]!, negate: p } };
}

export function parseContradictionStep(text: string): Parsed<{ left: string; right: string; qed: string }> {
  const m = /^[\(（]([^）)]+)[）)]与[\(（]([^）)]+)[）)]矛盾\s*[,，]\s*故[\(（]([^）)]+)[）)]成立$/.exec(text.trim().replace(/\s/g, ' '));
  if (m === null) return bad('矛盾语句形如：(P)与(Q)矛盾，故(A)成立');
  return { ok: true, value: { left: m[1]!, right: m[2]!, qed: m[3]! } };
}

export function parseNoticeStep(text: string): Parsed<{ prop: string }> {
  const p = paren(text.trim().replace(/^注意到/, ''));
  if (p === null) return bad('注意语句形如：注意到(N1)');
  return { ok: true, value: { prop: p } };
}

export function parseTheoremFnStep(text: string): Parsed<{ fnZh: string; args: string[]; outVar?: string; premises: string[]; conclusion?: string }> {
  const t = text.trim();
  // 判定型：名称：(P)⟸(Q) 或 (P)⟸(Q) 前置名称；双向含 ⟺
  const jm = /^(?:([^:：]+)[:：]\s*)?[\(（]([^）)]+)[）)](⟸|⟺|⇐|⇔)[\(（]([^）)]+)[）)]$/.exec(t);
  if (jm !== null) {
    if (jm[1] === undefined) return bad('判定型定理须带定理名前缀，如：收敛数列有界：(P)⟸(Q)');
    const conclFirst = jm[3] === '⟸' || jm[3] === '⇐';
    const a = paren(conclFirst ? jm[2]! : jm[4]!)!;
    const b = paren(conclFirst ? jm[4]! : jm[2]!)!;
    return { ok: true, value: { fnZh: jm[1]!.trim(), args: [], conclusion: a, premises: [b] } };
  }
  // 函数型：ℝ s=名(参数→条件命题)
  const fm = /^(?:[^\s=]+)?\s*([^\s=]+)=([^\(（]+)[\(（](.+?)→([^）)]+)[）)]$/.exec(t);
  if (fm === null) return bad('定理函数形如：ℝ s=sup(set ℕ→U)');
  const args = splitTop(fm[3]!, ',')!.map((s) => s.trim()).filter((s) => s !== '');
  return { ok: true, value: { fnZh: fm[2]!.trim(), args, outVar: fm[1]!.replace(/^[^\s]+\s*/, '').trim(), premises: [fm[4]!.trim()] } };
}
```

- [ ] **Step 4: 运行确认通过**

Run: `pnpm --filter @proof/core exec vitest run test/v2/statements.test.ts`
Expected: PASS。

- [ ] **Step 5: 全量回归 + 提交**

Run: `pnpm --filter @proof/core test`（全绿）

```bash
git add packages/proof-core/src/v2/statements.ts packages/proof-core/test/v2/statements.test.ts
git commit -m "feat(core): v2 九种句式规范文本解析

Co-Authored-By: Claude Code <noreply@anthropic.com>"
```


### Task 5: 结构一致工具箱（§2 六条 + 规则 7/8 + 背景规则）

**Files:**
- Create: `packages/proof-core/src/v2/audit.ts`
- Test: `packages/proof-core/test/v2/audit.test.ts`

**Interfaces:**
- Consumes: v1 `matcher`（`alphaEqualSym/substStmt/conjuncts/normalizeStmt`）、Task 1 `assertedForm`、Task 2 `LedgerState`。
- Produces:
  - `interface EstablishedFact { propId: string; owner?: string; stmt: Stmt }`；`establishedFacts(st): EstablishedFact[]`（非灰命题的断言闭包，声明序）
  - `matchEstablished(target, facts, st): MatchResult | null`，`MatchResult = { propId: string; via: string }`——依次尝试：规则 1–3（alphaEqualSym）、规则 6 全称消去（候选项取自 target 的全部子项）、规则 7 存在引入、规则 8 存在消去（`activatedBy` 见证绑定）
  - `supLeastMatch(target, facts): MatchResult | null`（背景规则：同集两上界 ⟹ sup ≤ 上界）
  - `negationPair(a, b): boolean`（经典否定互斥，spec §6.5/6.6 用）
  - `canonQuant(s): Stmt`（ℕ 约定归一：排序量词 ↔ 成员蕴含，matchEstablished/supLeastMatch 与判断语句结构通道共用）
  - `termKey(t): string`（项的可读串，报错/经-via 文案用）

- [ ] **Step 1: 写失败测试**

```ts
import { describe, it, expect } from 'vitest';
import { vr, num, gt, le, lt, inA, fa, ex, imp, andS, atom } from '../../src/v2/builders';
import type { Stmt } from '../../src/types';
import { matchEstablished, supLeastMatch, negationPair, establishedFacts, type EstablishedFact } from '../../src/v2/audit';
import { initLedger, assertedForm } from '../../src/v2/types';
import { declareProp, declareVar, setColor, activateVar } from '../../src/v2/ledger';
import { mkLedger } from './helpers';

const F = (propId: string, stmt: Stmt, owner?: string): EstablishedFact => ({ propId, owner, stmt });

describe('规则 6 全称消去', () => {
  it('∀t∈ℕ t≤x0 ⟹ x0≥m+1（对称 + 复合项实例）', () => {
    const U = fa('t', 'Nat', le(vr('t', 'Nat'), vr('x0', 'Real')));
    const target = gt(vr('x0', 'Real'), { kind: 'binop', op: 'plus', left: vr('m', 'Nat'), right: num('1') });
    const r = matchEstablished(target, [F('U', U)], initLedger({ conditionGroups: [], conclusionGroups: [], allowedTheoremFns: [] }));
    expect(r).not.toBeNull();
    expect(r!.propId).toBe('U');
    expect(r!.via).toContain('全称消去');
  });
});

describe('规则 7 存在引入 / 规则 8 存在消去', () => {
  it('非空：∃t,t∈ℕ 由事实 1∈ℕ 消解', () => {
    const target = ex('t', 'Nat', inA(vr('t', 'Nat'), vr('ℕ', 'RSet')));
    const facts = [F('N1', inA(num('1'), vr('ℕ', 'RSet')))];
    const r = matchEstablished(target, facts, initLedger({ conditionGroups: [], conclusionGroups: [], allowedTheoremFns: [] }));
    expect(r).not.toBeNull();
    expect(r!.via).toContain('存在引入');
  });
  it('见证绑定：M1 的 m 由 M1 激活 → (m+1>s) 可从 ∃m(m>s-1)… ', () => {
    // 构造：事实 ∃m∈ℕ m>s-1；账本里 m 由 M1 激活；target = m>s-1
    const body = gt(vr('m', 'Nat'), { kind: 'binop', op: 'minus', left: vr('s', 'Real'), right: num('1') });
    let st = mkLedger();
    st = declareVar(st, { name: 'm', sort: 'Nat', active: true, activatedBy: 'M1', props: [] });
    const facts = [F('M1', { kind: 'exists', var: 'm', sort: 'Nat', body })];
    const r = matchEstablished(body, facts, st);
    expect(r).not.toBeNull();
    expect(r!.via).toContain('存在消去');
  });
});

describe('背景规则 sup_least', () => {
  it('s 是上确界性质 + x 是同集上界 ⟹ s≤x', () => {
    const sBound = fa('t', 'Real', imp(inA(vr('t', 'Real'), vr('A', 'RSet')), le(vr('t', 'Real'), vr('s', 'Real'))));
    const xBound = fa('t', 'Real', imp(inA(vr('t', 'Real'), vr('A', 'RSet')), le(vr('t', 'Real'), vr('x0', 'Real'))));
    const r = supLeastMatch(le(vr('s', 'Real'), vr('x0', 'Real')), [F('s.p', sBound, 's'), F('U', xBound, undefined)]);
    expect(r).not.toBeNull();
    expect(r!.propId).toBe('s.p');
  });
});

describe('经典否定互斥', () => {
  it('关系翻转：x>s 与 s≤x', () => {
    expect(negationPair(gt(vr('x0', 'Real'), vr('s', 'Real')), le(vr('s', 'Real'), vr('x0', 'Real')))).toBe(true);
  });
  it('量词翻转：¬∀x P ≡ ∃x ¬P', () => {
    const P = fa('n', 'Nat', le(vr('n', 'Nat'), vr('x0', 'Real')));
    const notP = ex('n', 'Nat', gt(vr('n', 'Nat'), vr('x0', 'Real')));
    expect(negationPair(P, notP)).toBe(true);
  });
  it('非互斥：x>s 与 y>s', () => {
    expect(negationPair(gt(vr('x0', 'Real'), vr('s', 'Real')), gt(vr('y', 'Real'), vr('s', 'Real')))).toBe(false);
  });
});

describe('establishedFacts', () => {
  it('只收非灰命题的断言闭包', () => {
    let st = mkLedger();
    st = declareProp(st, { id: 'g', params: [], formula: gt(num('1'), num('0')), color: 'gray', badge: null, source: 'declared' });
    st = declareProp(st, { id: 'b', params: [], formula: lt(num('1'), num('2')), color: 'blue', badge: null, source: 'declared' });
    const facts = establishedFacts(st);
    expect(facts.map((f) => f.propId)).toEqual(['b']);
  });
});
```

注意：测试从 `../../src/v2/builders` 导入便捷构造器——该文件属本任务新增（内容见 Step 3 末尾），不是既有模块。

- [ ] **Step 2: 运行确认失败**

Run: `pnpm --filter @proof/core exec vitest run test/v2/audit.test.ts`
Expected: FAIL（`v2/audit`、`v2/builders` 不存在）。

- [ ] **Step 3: 实现**

`src/v2/builders.ts`（v2 谓词的便捷构造器；`∈/⊂` 是 v2 新谓词，v1 的 statement.ts 没有对应便捷函数）：

```ts
// v2 谓词便捷构造器（∈/⊂ 为 v2 新增内建；比较关系沿用 v1 ids）
import { atom, fa, ex, imp, andS } from '../statement';
import type { Stmt, Term } from '../types';
export { atom, fa, ex, imp, andS };
export const inA = (t: Term, s: Term): Stmt => atom('in', t, s);
export const subsetA = (a: Term, b: Term): Stmt => atom('subset', a, b);
export { gt, lt, le, ge, eqS, neS, vr, num } from '../statement';
```

（`export { gt, ... } from '../statement'` 是再导出；若 lint 报重复导出就改为 `export { gt } from ...;` 逐个列出。）

`src/v2/audit.ts`：

```ts
// 结构一致工具箱（spec §6.0）：§2 六条 + 规则 7/8 + 背景规则 sup_least
import type { Stmt, Term } from '../types';
import { alphaEqualSym, substStmt, normalizeStmt } from '../matcher';
import { vr } from '../statement';
import type { LedgerState } from './types';
import type { Sort } from '../types';
import { assertedForm } from './types';

export interface EstablishedFact { propId: string; owner?: string; stmt: Stmt }

export function establishedFacts(st: LedgerState): EstablishedFact[] {
  const out: EstablishedFact[] = [];
  for (const id of st.order) {
    const p = st.props[id]!;
    if (p.color !== 'gray') out.push({ propId: id, owner: p.owner, stmt: assertedForm(p) });
  }
  return out;
}

export function termKey(t: Term): string {
  switch (t.kind) {
    case 'var': return t.name;
    case 'num': return t.value;
    case 'const': return t.name;
    case 'abs': return `|${termKey(t.inner)}|`;
    case 'binop': {
      const sym = { plus: '+', minus: '-', times: '*', div: '/' }[t.op];
      return `(${termKey(t.left)}${sym}${termKey(t.right)})`;
    }
    case 'pow': return `${termKey(t.base)}**${termKey(t.exp)}`;
    case 'rangeOf': return `rng(${termKey(t.seq)})`;
    case 'interval': return `${t.clo === 'open' || t.clo === 'leftOpen' ? '(' : '['}${termKey(t.lo)},${termKey(t.hi)}${t.clo === 'open' || t.clo === 'rightOpen' ? ')' : ']'}`;
    case 'apply': return `${termKey(t.f)}(${termKey(t.arg)})`;
    case 'setComp': return `{${t.v.name}|…}`;
  }
}

function subTermsOf(t: Term, acc: Term[]): void {
  acc.push(t);
  switch (t.kind) {
    case 'abs': subTermsOf(t.inner, acc); break;
    case 'binop': subTermsOf(t.left, acc); subTermsOf(t.right, acc); break;
    case 'pow': subTermsOf(t.base, acc); subTermsOf(t.exp, acc); break;
    case 'rangeOf': subTermsOf(t.seq, acc); break;
    case 'interval': subTermsOf(t.lo, acc); subTermsOf(t.hi, acc); break;
    case 'apply': subTermsOf(t.f, acc); subTermsOf(t.arg, acc); break;
    default: break;
  }
}

export function subStmtTerms(s: Stmt): Term[] {
  const acc: Term[] = [];
  const walk = (x: Stmt): void => {
    switch (x.kind) {
      case 'atom': x.args.forEach((t) => subTermsOf(t, acc)); break;
      case 'and': case 'or': x.parts.forEach(walk); break;
      case 'implies': walk(x.antecedent); walk(x.consequent); break;
      case 'not': walk(x.inner); break;
      case 'forall': case 'exists': walk(x.body); break;
    }
  };
  walk(s);
  return acc;
}

export interface MatchResult { propId: string; via: string }

/**
 * ℕ 约定归一（spec 2.1 注 2）：ℕ/ℤ 排序的量词与"∈ℕ/∈ℤ 前件蕴含"互为同一命题的两种写法。
 * 定理模板统一用成员形式（t∈{A}），学生声明常用排序形式（∀ℕ t）——归一到成员形式后可比。
 */
export function canonQuant(s: Stmt): Stmt {
  switch (s.kind) {
    case 'forall': case 'exists': {
      if ((s.sort === 'Nat' || s.sort === 'Int') && !(s.body.kind === 'implies' && s.body.antecedent.kind === 'atom' && s.body.antecedent.pred === 'in')) {
        const setName = s.sort === 'Nat' ? 'ℕ' : 'ℤ';
        const inner: Stmt = {
          kind: 'implies',
          antecedent: { kind: 'atom', pred: 'in', args: [{ kind: 'var', name: s.var, sort: 'Real' }, { kind: 'var', name: setName, sort: 'RSet' }] },
          consequent: s.body,
        };
        return { kind: s.kind, var: s.var, sort: 'Real', body: canonQuant(inner) };
      }
      const sort2 = s.sort === 'Nat' || s.sort === 'Int' ? 'Real' : s.sort;
      return { kind: s.kind, var: s.var, sort: sort2, body: canonQuant(s.body) };
    }
    case 'atom': return s;
    case 'and': case 'or': return { kind: s.kind, parts: s.parts.map(canonQuant) };
    case 'implies': return { kind: 'implies', antecedent: canonQuant(s.antecedent), consequent: canonQuant(s.consequent) };
    case 'not': return { kind: 'not', inner: canonQuant(s.inner) };
  }
}

export function matchEstablished(target: Stmt, facts: EstablishedFact[], st: LedgerState): MatchResult | null {
  // 规则 1–3：改名一致 / 关系对称 / 双重否定（alphaEqualSym 内置）
  for (const f of facts) {
    if (alphaEqualSym(target, f.stmt)) return { propId: f.propId, via: '一致' };
  }
  const cands = subStmtTerms(target);
  // 规则 6：全称消去
  for (const f of facts) {
    if (f.stmt.kind !== 'forall') continue;
    const v = f.stmt.var;
    for (const t of cands) {
      const inst = substStmt(f.stmt.body, { [v]: t });
      if (alphaEqualSym(target, inst)) return { propId: f.propId, via: `全称消去（${v}:=${termKey(t)}）` };
    }
  }
  // 规则 7：存在引入（target 本身是 ∃，由具体事实充当例子）
  if (target.kind === 'exists') {
    const v = target.var;
    for (const t of cands) {
      const inst = substStmt(target.body, { [v]: t });
      for (const f of facts) {
        if (alphaEqualSym(inst, f.stmt)) return { propId: f.propId, via: `存在引入（${v}:=${termKey(t)}）` };
      }
    }
  }
  // 规则 8：存在消去（见证变量由该 ∃ 命题激活）
  for (const f of facts) {
    if (f.stmt.kind !== 'exists') continue;
    const w = f.stmt.var;
    const ve = st.vars[w];
    if (ve === undefined || ve.activatedBy !== f.propId) continue;
    const inst = substStmt(f.stmt.body, { [w]: vr(w, ve.sort) });
    if (alphaEqualSym(target, inst)) return { propId: f.propId, via: `存在消去（见证 ${w}）` };
  }
  return null;
}

/** 上界命题形状提取：∀t (t∈A ⟶ t≤X) 或 ∀t∈Nat t≤X → { set, X }；非该形状返回 null */
function boundShape(s: Stmt): { set: Term; bound: Term } | null {
  if (s.kind !== 'forall') return null;
  const v = s.var;
  const body = s.body;
  if (body.kind === 'atom' && body.pred === 'le' && body.args.length === 2) {
    const [l, r] = body.args;
    if (l!.kind === 'var' && l.name === v) return { set: { kind: 'var', name: `ℕ(${v})`, sort: 'RSet' }, bound: r! };
    return null;
  }
  if (body.kind === 'implies') {
    const ante = body.antecedent;
    if (ante.kind === 'atom' && ante.pred === 'in' && ante.args[0]!.kind === 'var' && ante.args[0]!.name === v) {
      const cons = body.consequent;
      if (cons.kind === 'atom' && cons.pred === 'le' && cons.args[0]!.kind === 'var' && cons.args[0]!.name === v) {
        return { set: ante.args[1]!, bound: cons.args[1]! };
      }
    }
  }
  return null;
}

/**
 * 背景规则 sup_least（spec §6.0，第三轮裁决 #3 确认）：
 * s 有"A 的上界"性质命题（owner=s）∧ x 有同一 A 的上界性质命题 ⟹ s≤x。
 * 走结构通道而非 CAD——CAD 判不了 ∀t∈A。
 */
export function supLeastMatch(target0: Stmt, facts0: EstablishedFact[]): MatchResult | null {
  const target = canonQuant(target0);
  const facts = facts0.map((f) => ({ ...f, stmt: canonQuant(f.stmt) }));
  if (target.kind !== 'atom' || target.pred !== 'le' || target.args.length !== 2) return null;
  const [s, x] = target.args;
  const sShape = facts.find((f) => f.owner !== undefined && termKeyOfVar(f.owner) === termKey(s!) && boundShape(f.stmt) !== null);
  if (sShape === undefined) return null;
  const sSet = boundShape(sShape.stmt)!.set;
  const xFact = facts.find((f) => {
    if (f === sShape) return false;
    const sh = boundShape(f.stmt);
    return sh !== null && alphaEqualSym(sh.set, sSet) && alphaEqualSym(sh.bound, x!);
  });
  if (xFact === undefined) return null;
  return { propId: sShape.propId, via: 'sup_least（上确界不超过任一同集上界）' };
}

function termKeyOfVar(name: string): string { return name; }

/** 经典否定互斥（spec §10 机械否定后比对，双向对称） */
export function negationPair(a: Stmt, b: Stmt): boolean {
  const na = normalizeStmt({ kind: 'not', inner: a });
  const nb = normalizeStmt({ kind: 'not', inner: b });
  return alphaEqualSym(na, normalizeStmt(b)) || alphaEqualSym(normalizeStmt(a), nb);
}
```

（`boundShape` 里 `ℕ(${v})` 哨兵集只用于"ℕ 型全称无前件"分支的集合占位——同集比较时两个哨兵串一致即可；写进代码注释。）

- [ ] **Step 4: 运行确认通过**

Run: `pnpm --filter @proof/core exec vitest run test/v2/audit.test.ts`
Expected: PASS（7 个用例）。

- [ ] **Step 5: 全量回归 + 提交**

Run: `pnpm --filter @proof/core test`（全绿）

```bash
git add packages/proof-core/src/v2/audit.ts packages/proof-core/src/v2/builders.ts packages/proof-core/test/v2/audit.test.ts
git commit -m "feat(core): v2 结构一致工具箱——§2六条+规则7/8+sup_least/经典否定互斥

Co-Authored-By: Claude Code <noreply@anthropic.com>"
```

---

### Task 6: SemanticAuditor 接口 + Stub/Table 实现

**Files:**
- Create: `packages/proof-core/src/v2/auditor.ts`
- Test: `packages/proof-core/test/v2/auditor.test.ts`

**Interfaces:**
- Produces（Plan 2 的 Z3 实现也挂这个接口）:
  - `type Verdict = 'holds' | 'fails' | 'unknown'`
  - `interface CexDetail { assignments: Record<string, string> }`
  - `interface SemanticAuditor { implies(premises: Stmt[], conclusion: Stmt): { verdict: Verdict; counterexample?: CexDetail }; satisfiable(premises: Stmt[]): 'sat' | 'unsat' | 'unknown' }`
  - `stubAuditor: SemanticAuditor`（永远 unknown——Review Focus #5 的"域外明确拒绝"由判断语句处理器配合它测）
  - `tableAuditor(impliesMap, satMap?): SemanticAuditor`（测试夹具；键用 `stmtKey`）
  - `stmtKey(s: Stmt): string`（规范化序列化：量词变量按绑定序改名 v0/v1/v2…，∧/∨ 子键排序——保证 α-等价公式同键）

- [ ] **Step 1: 写失败测试**

```ts
import { describe, it, expect } from 'vitest';
import { gt, le, vr, fa, num } from '../../src/statement';
import { stubAuditor, tableAuditor, stmtKey } from '../../src/v2/auditor';

describe('stmtKey α-稳定性', () => {
  it('量词改名不换键；∧ 子键排序', () => {
    const a = fa('n', 'Nat', gt(vr('n', 'Nat'), num('0')));
    const b = fa('k', 'Nat', gt(vr('k', 'Nat'), num('0')));
    expect(stmtKey(a)).toBe(stmtKey(b));
    const and1 = { kind: 'and' as const, parts: [gt(num('1'), num('0')), le(num('1'), num('2'))] };
    const and2 = { kind: 'and' as const, parts: [le(num('1'), num('2')), gt(num('1'), num('0'))] };
    expect(stmtKey(and1)).toBe(stmtKey(and2));
  });
});

describe('auditor 契约', () => {
  it('stub 永远 unknown（域外不炸）', () => {
    expect(stubAuditor.implies([], gt(num('1'), num('0'))).verdict).toBe('unknown');
    expect(stubAuditor.satisfiable([gt(num('1'), num('0'))])).toBe('unknown');
  });
  it('tableAuditor 命中与未命中', () => {
    const au = tableAuditor(
      { '⟹ K': 'holds' },
      { 'U': 'unsat' },
    );
    // 直接用键协议测试：任意前提键 '⟹ K'、前提键 'U'
    expect(au.implies([], gt(num('9'), num('0'))).verdict).toBe('unknown'); // 键不匹配
  });
});
```

（tableAuditor 的键由 `stmtKey` 生成，测试里第二个用例用"未命中→unknown"验证兜底行为；命中行为由 Task 7 与 Task 14 的集成测试覆盖。）

- [ ] **Step 2: 运行确认失败**

Run: `pnpm --filter @proof/core exec vitest run test/v2/auditor.test.ts`
Expected: FAIL。

- [ ] **Step 3: 实现 `src/v2/auditor.ts`**

```ts
// 语义审计接口（spec §7.1）。Plan 1 只提供 stub/table；Z3 实现在 CAD 计划里挂同一接口。
import type { Stmt } from '../types';

export type Verdict = 'holds' | 'fails' | 'unknown';
export interface CexDetail { assignments: Record<string, string> }
export interface SemanticAuditor {
  implies(premises: Stmt[], conclusion: Stmt): { verdict: Verdict; counterexample?: CexDetail };
  satisfiable(premises: Stmt[]): 'sat' | 'unsat' | 'unknown';
}

export const stubAuditor: SemanticAuditor = {
  implies: () => ({ verdict: 'unknown' }),
  satisfiable: () => 'unknown',
};

/** 规范化序列化：量词变量按绑定深度改名（α-稳定），∧/∨ 子键排序 */
export function stmtKey(s: Stmt): string {
  const go = (x: Stmt, env: Record<string, string>): string => {
    switch (x.kind) {
      case 'atom': {
        const args = x.args.map((t) => termKeyIn(t, env)).sort();
        return `${x.pred}(${args.join(',')})`;
      }
      case 'and': case 'or': {
        const parts = x.parts.map((p) => go(p, env)).sort();
        return `${x.kind === 'and' ? '∧' : '∨'}[${parts.join(',')}]`;
      }
      case 'implies': return `→(${go(x.antecedent, env)},${go(x.consequent, env)})`;
      case 'not': return `¬(${go(x.inner, env)})`;
      case 'forall': case 'exists': {
        const name = `v${Object.keys(env).length}`;
        const inner = { ...env, [x.var]: name };
        return `${x.kind === 'forall' ? '∀' : '∃'}${x.sort}:${name}.${go(x.body, inner)}`;
      }
    }
  };
  const termKeyIn = (t: import('../types').Term, env: Record<string, string>): string => {
    switch (t.kind) {
      case 'var': return env[t.name] ?? t.name;
      case 'num': return t.value;
      case 'const': return t.name;
      case 'abs': return `|${termKeyIn(t.inner, env)}|`;
      case 'binop': return `(${termKeyIn(t.left, env)}${t.op}${termKeyIn(t.right, env)})`;
      case 'pow': return `(${termKeyIn(t.base, env)}**${termKeyIn(t.exp, env)})`;
      case 'rangeOf': return `rng(${termKeyIn(t.seq, env)})`;
      case 'interval': return `itv${t.clo ?? 'closed'}(${termKeyIn(t.lo, env)},${termKeyIn(t.hi, env)})`;
      case 'apply': return `ap(${termKeyIn(t.f, env)},${termKeyIn(t.arg, env)})`;
      case 'setComp': return `setc(${go(t.body, env)})`;
    }
  };
  return go(s, {});
}

export function tableAuditor(
  impliesMap: Record<string, Verdict | { verdict: 'fails'; counterexample: CexDetail }>,
  satMap: Record<string, 'sat' | 'unsat' | 'unknown'> = {},
): SemanticAuditor {
  const ikey = (ps: Stmt[], c: Stmt): string => `${ps.map((p) => stmtKey(p)).join(' ∩ ')} ⟹ ${stmtKey(c)}`;
  const skey = (ps: Stmt[]): string => ps.map((p) => stmtKey(p)).join(' ∩ ');
  return {
    implies: (ps, c) => {
      const v = impliesMap[ikey(ps, c)];
      if (v === undefined) return { verdict: 'unknown' };
      return typeof v === 'string' ? { verdict: v } : v;
    },
    satisfiable: (ps) => satMap[skey(ps)] ?? 'unknown',
  };
}
```

- [ ] **Step 4: 运行确认通过**

Run: `pnpm --filter @proof/core exec vitest run test/v2/auditor.test.ts`
Expected: PASS。

- [ ] **Step 5: 全量回归 + 提交**

Run: `pnpm --filter @proof/core test`（全绿）

```bash
git add packages/proof-core/src/v2/auditor.ts packages/proof-core/test/v2/auditor.test.ts
git commit -m "feat(core): v2 语义审计接口与 stub/table 实现

Co-Authored-By: Claude Code <noreply@anthropic.com>"
```

---

### Task 7: 判断语句处理器（三层路由 + 灰前提 + 矛盾检测）

**Files:**
- Create: `packages/proof-core/src/v2/judge.ts`
- Modify: `packages/proof-core/src/v2/messages.ts`（本任务首次创建，只放本任务用到的码，后续任务追加）
- Test: `packages/proof-core/test/v2/judge.test.ts`

**Interfaces:**
- Consumes: Task 2 账本操作、Task 5 工具箱、Task 6 auditor。
- Produces:
  - `judge(st, auditor, premises: string[], conclusion: string): { state: LedgerState | null; feedback: Feedback[]; ok: boolean; usedPropIds?: string[] }`
  - 新错误码：`E5_UNKNOWN_PROP / E5_SELF_REFERENCE / E5_PREMISE_CONTRADICTION / E5_AUDIT_FAILED / E5_NOT_AUDITABLE`

- [ ] **Step 1: 写失败测试**

```ts
import { describe, it, expect } from 'vitest';
import { gt, le, vr } from '../../src/statement';
import { mkLedger, noAuditor } from './helpers';
import { tableAuditor, stmtKey, stubAuditor } from '../../src/v2/auditor';
import { judge } from '../../src/v2/judge';
import { declareProp } from '../../src/v2/ledger';
import { parseFormula } from '../../src/v2/parse';
import type { LedgerState, PropColor, PropEntry } from '../../src/v2/types';
import type { Sort } from '../../src/types';

const ENV: Record<string, Sort> = { x: 'Real', y: 'Real', s: 'Real', x0: 'Real', m: 'Real' };
const P = (text: string): PropEntry['formula'] => {
  const r = parseFormula(text, ENV);
  if (!r.ok) throw new Error(`${text}: ${r.reason}`);
  return r.value.formula;
};

function mk(defs: Record<string, { text: string; color: PropColor }>): LedgerState {
  let st = mkLedger();
  for (const [id, d] of Object.entries(defs)) {
    st = declareProp(st, { id, params: [], formula: P(d.text), color: d.color, badge: null, source: 'declared' });
  }
  return st;
}

describe('判断语句审计（第三轮裁决 #2）', () => {
  it('1. 结构一致（重申）→ 通过并回显所用命题', () => {
    const st = mk({ F: { text: 'x>2', color: 'green' }, Q: { text: 'x>2', color: 'gray' } });
    const r = judge(st, noAuditor, ['F'], 'Q');
    expect(r.ok).toBe(true);
    expect(r.usedPropIds).toContain('F');
    expect(r.state!.props['Q']!.color).toBe('green');
  });
  it('2. 全称消去：U ⟹ x0≥m+1（对称实例化，ℕ 约定归一）', () => {
    const st = mk({ U: { text: '∀ℕ t, t≤x0', color: 'blue' }, Q: { text: 'x0≥m+1', color: 'gray' } });
    const r = judge(st, noAuditor, ['U'], 'Q');
    expect(r.ok).toBe(true);
    expect(r.state!.props['Q']!.color).toBe('blue');
    expect(r.state!.edges[0]!.premises).toEqual(['U']);
  });
  it('3. 含灰支：CAD holds 只记边不染色', () => {
    const st = mk({ G: { text: 'x>5', color: 'gray' }, F: { text: 'x>2', color: 'green' }, Q: { text: 'x>3', color: 'gray' } });
    const au = tableAuditor({ [`${stmtKey(P('x>5'))} ∩ ${stmtKey(P('x>2'))} ⟹ ${stmtKey(P('x>3'))}`]: 'holds' });
    const r = judge(st, au, ['G', 'F'], 'Q');
    expect(r.ok).toBe(true);
    expect(r.state!.props['Q']!.color).toBe('gray');
    expect(r.state!.edges.length).toBe(1);
  });
  it('4. 全绿前提 CAD holds → 优先级染色（绿>黄）', () => {
    const st = mk({ F: { text: 'x>2', color: 'green' }, Y: { text: 'y>1', color: 'yellow' }, Q: { text: 'x+y>3', color: 'gray' } });
    const au = tableAuditor({ [`${stmtKey(P('x>2'))} ∩ ${stmtKey(P('y>1'))} ⟹ ${stmtKey(P('x+y>3'))}`]: 'holds' });
    const r = judge(st, au, ['F', 'Y'], 'Q');
    expect(r.ok).toBe(true);
    expect(r.state!.props['Q']!.color).toBe('green');
  });
  it('5. 蓝+黄 → 蓝', () => {
    const st = mk({ B: { text: 'x>s', color: 'blue' }, Y: { text: 'y>0', color: 'yellow' }, Q: { text: 'x>s', color: 'gray' } });
    const r = judge(st, noAuditor, ['B', 'Y'], 'Q');
    expect(r.ok).toBe(true);
    expect(r.state!.props['Q']!.color).toBe('blue');
  });
  it('6. 自环 → E5_SELF_REFERENCE', () => {
    const st = mk({ P1: { text: 'x>2', color: 'gray' } });
    const r = judge(st, stubAuditor, ['P1'], 'P1');
    expect(r.feedback[0]!.code).toBe('E5_SELF_REFERENCE');
  });
  it('7. 前提互为经典否定 → E5_PREMISE_CONTRADICTION', () => {
    const st = mk({ A: { text: 'x>5', color: 'green' }, B: { text: 'x≤5', color: 'green' }, Q: { text: 'y>0', color: 'gray' } });
    const r = judge(st, stubAuditor, ['A', 'B'], 'Q');
    expect(r.feedback[0]!.code).toBe('E5_PREMISE_CONTRADICTION');
  });
  it('8. 前提 UNSAT（求解器域内）→ E5_PREMISE_CONTRADICTION', () => {
    const st = mk({ A: { text: 'x>5', color: 'green' }, B: { text: 'x<1', color: 'green' }, Q: { text: 'y>0', color: 'gray' } });
    const au = tableAuditor({}, { [`${stmtKey(P('x>5'))} ∩ ${stmtKey(P('x<1'))}`]: 'unsat' });
    const r = judge(st, au, ['A', 'B'], 'Q');
    expect(r.feedback[0]!.code).toBe('E5_PREMISE_CONTRADICTION');
  });
  it('9. CAD 反例 → E5_AUDIT_FAILED 且消息含数值', () => {
    const st = mk({ F: { text: 'x>2', color: 'green' }, Q: { text: 'x>9', color: 'gray' } });
    const au = tableAuditor({ [`${stmtKey(P('x>2'))} ⟹ ${stmtKey(P('x>9'))}`]: { verdict: 'fails', counterexample: { assignments: { x: '0.5' } } } });
    const r = judge(st, au, ['F'], 'Q');
    expect(r.feedback[0]!.code).toBe('E5_AUDIT_FAILED');
    expect(r.feedback[0]!.message).toContain('x=0.5');
  });
  it('10. 域外（stub unknown）→ E5_NOT_AUDITABLE，账本不变', () => {
    const st = mk({ F: { text: 'x>2', color: 'green' }, Q: { text: 'lim(x)=1', color: 'gray' } });
    const r = judge(st, stubAuditor, ['F'], 'Q');
    expect(r.ok).toBe(false);
    expect(r.feedback[0]!.code).toBe('E5_NOT_AUDITABLE');
    expect(r.state).toBeNull();
    expect(st.edges.length).toBe(0);
  });
  it('11. 只升级不降级：结论已绿，前提黄 → 保持绿', () => {
    const st = mk({ Y: { text: 'y>0', color: 'yellow' }, Q: { text: 'y>0', color: 'green' } });
    const r = judge(st, noAuditor, ['Y'], 'Q');
    expect(r.ok).toBe(true);
    expect(r.state!.props['Q']!.color).toBe('green');
  });
});
```

- [ ] **Step 2: 运行确认失败**

Run: `pnpm --filter @proof/core exec vitest run test/v2/judge.test.ts`
Expected: FAIL。

- [ ] **Step 3: 实现**

`src/v2/messages.ts`（新码集中在此，随任务追加）：

```ts
// v2 反馈中文模板（不改 v1 feedback.ts 的表）
import { mkMsg } from '../feedback';
export { mkMsg };
export const V2_TEMPLATES: Record<string, string> = {
  E5_UNKNOWN_PROP: '命题「{id}」尚未声明。',
  E5_SELF_REFERENCE: '（{id}）⟹（{id}）是自环，不构成推导。',
  E5_PREMISE_CONTRADICTION: '{reason}',
  E5_AUDIT_FAILED: '推导不成立{cex}：({premises})⟹({conclusion})。',
  E5_NOT_AUDITABLE: '该推导无法审计（超出可判定域）。可将结论改用注意语句标黄，或改写命题。',
};
export function v2Msg(code: string, vars: Record<string, string>): string {
  const tpl = V2_TEMPLATES[code];
  if (tpl === undefined) return code;
  return tpl.replace(/\{(\w+)\}/g, (_, k: string) => vars[k] ?? '?');
}
```

`src/v2/judge.ts`：

```ts
// 判断语句（spec §6.3）：灰前提可参与审计但含灰支不染色；矛盾检测先行；三层路由
import type { Feedback } from '../feedback';
import { fb } from '../feedback';
import { v2Msg } from './messages';
import type { LedgerState, PropColor } from './types';
import { assertedForm } from './types';
import { recordEdge, setColor } from './ledger';
import { establishedFacts, matchEstablished, negationPair, supLeastMatch, canonQuant, type EstablishedFact } from './audit';
import type { CexDetail, SemanticAuditor } from './auditor';

const COLOR_RANK: Record<PropColor, number> = { gray: 0, yellow: 1, green: 2, blue: 3 };

function err(code: string, vars: Record<string, string>): { state: null; feedback: Feedback[]; ok: false } {
  return { state: null, feedback: [fb.error(code as never, v2Msg(code, vars))], ok: false };
}

export function judge(
  st: LedgerState,
  auditor: SemanticAuditor,
  premises: string[],
  conclusion: string,
): { state: LedgerState | null; feedback: Feedback[]; ok: boolean; usedPropIds?: string[] } {
  // 0. 存在性
  for (const id of [...premises, conclusion]) {
    if (st.props[id] === undefined) return err('E5_UNKNOWN_PROP', { id });
  }
  // 1. 自环
  if (premises.length === 1 && premises[0] === conclusion) return err('E5_SELF_REFERENCE', { id: conclusion });
  // 2. 前提矛盾检测（结构互否）
  const pForms = premises.map((id) => assertedForm(st.props[id]!));
  for (let i = 0; i < pForms.length; i++) {
    for (let j = i + 1; j < pForms.length; j++) {
      if (negationPair(pForms[i]!, pForms[j]!)) {
        return err('E5_PREMISE_CONTRADICTION', { reason: `前提「${premises[i]}」与「${premises[j]}」互为否定。` });
      }
    }
  }
  // 3. 前提 SAT 检测（求解器域内 UNSAT 视为矛盾——空真防护）
  if (premises.length > 1) {
    if (auditor.satisfiable(pForms) === 'unsat') {
      return err('E5_PREMISE_CONTRADICTION', { reason: '前提联合不可满足（求解器判定 UNSAT）。' });
    }
  }
  // 4. 三层路由
  // 结构通道在 ℕ 约定归一后比对；CAD 通道仍收原始断言闭包（键稳定）
  const ctxFacts: EstablishedFact[] = establishedFacts(st).map((f) => ({ ...f, stmt: canonQuant(f.stmt) }));
  const facts: EstablishedFact[] = [...ctxFacts, ...premises.map((id, i) => ({ propId: id, stmt: canonQuant(pForms[i]!) }))];
  const target = canonQuant(assertedForm(st.props[conclusion]!));
  const structMatch = matchEstablished(target, facts, st) ?? supLeastMatch(target, facts);
  let verdict: 'structural' | 'cad-holds' | 'cad-fails' | 'unknown';
  let cex: CexDetail | undefined;
  if (structMatch !== null) verdict = 'structural';
  else {
    const r = auditor.implies(pForms, target);
    if (r.verdict === 'holds') verdict = 'cad-holds';
    else if (r.verdict === 'fails') { verdict = 'cad-fails'; cex = r.counterexample; }
    else verdict = 'unknown';
  }
  if (verdict === 'cad-fails') {
    const cexStr = cex === undefined ? '' : `，例如取 {${Object.entries(cex.assignments).map(([k, v]) => `${k}=${v}`).join(', ')}} 时前真后假`;
    return err('E5_AUDIT_FAILED', { cex: cexStr, premises: premises.join(')∩('), conclusion });
  }
  if (verdict === 'unknown') return err('E5_NOT_AUDITABLE', {});
  // 5. 边入账（含灰支也计入——裁决：边记录、不染色）
  let out = recordEdge(st, { premises, conclusion });
  const colors = premises.map((id) => st.props[id]!.color);
  const hasGray = colors.includes('gray');
  const used = [...premises];
  if (structMatch !== null && !used.includes(structMatch.propId)) used.push(structMatch.propId);
  if (!hasGray) {
    const best = colors.reduce((a, b) => (COLOR_RANK[b!] > COLOR_RANK[a!] ? b : a), 'gray' as PropColor);
    const cur = st.props[conclusion]!.color;
    if (COLOR_RANK[best] > COLOR_RANK[cur]) out = setColor(out, conclusion, best);
  }
  const feedback = [fb.ok('OK_STEP', `推导成立：(${premises.join(')∩(')})⟹(${conclusion})。本步用到：${used.join('、')}。`)];
  return { state: out, feedback, ok: true, usedPropIds: used };
}
```

注意两点写给执行者：
- 分枝内的可见性：本任务默认所有 id 都在 `st.props`（分枝命题也在同一字典，Task 9/10 回滚时删除），无需额外作用域过滤——"外层不可引用分枝命题"由 Task 9/10 的回滚保证，不在此重复实现。

- [ ] **Step 4: 运行确认通过**

Run: `pnpm --filter @proof/core exec vitest run test/v2/judge.test.ts`
Expected: PASS（全部用例绿）。

- [ ] **Step 5: 全量回归 + 提交**

Run: `pnpm --filter @proof/core test`（全绿）

```bash
git add packages/proof-core/src/v2/judge.ts packages/proof-core/src/v2/messages.ts packages/proof-core/test/v2/judge.test.ts
git commit -m "feat(core): v2 判断语句——灰前提审计/矛盾检测/三层路由/优先级染色

Co-Authored-By: Claude Code <noreply@anthropic.com>"
```


### Task 8: 命题语句与构造语句处理器

**Files:**
- Create: `packages/proof-core/src/v2/decl.ts`
- Modify: `packages/proof-core/src/v2/messages.ts`（追加 `E1_DUP_PROP / E1_VAR_INACTIVE / E1_VAR_SORT`）
- Test: `packages/proof-core/test/v2/decl.test.ts`

**Interfaces:**
- Consumes: Task 2（`declareProp/declareVar`，分枝内自动标记）、Task 3 类型。
- Produces:
  - `applyDecl(st, name, params, formula): HandlerResult`（`type HandlerResult = { state: LedgerState | null; feedback: Feedback[]; ok: boolean }`——后续任务复用此别名，定义在本文件并导出）
  - `applyConstruct(st, decl: ParamDecl, init?: Term, cond?: Term): HandlerResult`
  - `inferSortV2(st, local: Record<string,Sort>, t: Term): Sort | null`（bound 参数与构造初始化的类型检查用；约定：seq 排序变量的名字在 Real 位置按其元素解释——`aₙ` 约定，代码注释说明）
  - 新错误码：`E1_DUP_PROP`（命题名重复）、`E1_VAR_INACTIVE`（引用未激活变量）、`E1_VAR_SORT`（排序不符）

- [ ] **Step 1: 写失败测试**

```ts
import { describe, it, expect } from 'vitest';
import { gt, vr, num, inA, eqS } from '../../src/statement';
import { mkLedger } from './helpers';
import { applyDecl, applyConstruct } from '../../src/v2/decl';
import { openBranch, abortBranch } from '../../src/v2/ledger';

describe('applyDecl', () => {
  it('声明灰命题入账', () => {
    const r = applyDecl(mkLedger(), 'T', [], gt(vr('x', 'Real'), num('0')));
    expect(r.ok).toBe(true);
    expect(r.state!.props['T']!.color).toBe('gray');
  });
  it('命题名重复 → E1_DUP_PROP', () => {
    let st = mkLedger();
    st = applyDecl(st, 'T', [], gt(vr('x', 'Real'), num('0'))).state ?? st;
    const r = applyDecl(st, 'T', [], gt(vr('y', 'Real'), num('0')));
    expect(r.ok).toBe(false);
    expect(r.feedback[0]!.code).toBe('E1_DUP_PROP');
  });
  it('形参与现有变量重名 → E1_DUP_VAR（Review Focus #2）', () => {
    let st = mkLedger();
    st = applyDecl(st, 'T', [], gt(vr('x', 'Real'), num('0'))).state ?? st;
    const r = applyDecl(st, 'P', [{ name: 'x', sort: 'Real', kind: 'formal' }], gt(vr('x', 'Real'), num('0')));
    expect(r.ok).toBe(false);
    expect(r.feedback[0]!.code).toBe('E1_DUP_VAR');
  });
  it('ref 引用未激活变量 → E1_VAR_INACTIVE（Review Focus #3 的入口）', () => {
    let st = mkLedger();
    st = applyDecl(st, 'T', [{ name: 'x0', sort: 'Real', kind: 'new' }], gt(vr('x0', 'Real'), num('0'))).state ?? st;
    const r = applyDecl(st, 'P', [{ name: 'x0', sort: 'Real', kind: 'ref' }], gt(vr('x0', 'Real'), num('0')));
    expect(r.ok).toBe(false);
    expect(r.feedback[0]!.code).toBe('E1_VAR_INACTIVE');
  });
});

describe('applyConstruct', () => {
  it('裸声明：变量立即激活', () => {
    const r = applyConstruct(mkLedger(), { name: 'A', sort: 'RSet', kind: 'new' });
    expect(r.ok).toBe(true);
    expect(r.state!.vars['A']!.active).toBe(true);
  });
  it('初始化 → eq 性质命题（黄，owner 变量）', () => {
    const st = mkLedger();
    const r = applyConstruct(st, { name: 'Iₙ', sort: 'IntvSeq', kind: 'new' }, { kind: 'interval', lo: num('0'), hi: { kind: 'binop', op: 'div', left: num('1'), right: vr('n', 'Nat') }, clo: 'closed' });
    expect(r.ok).toBe(true);
    const pid = r.state!.vars['Iₙ']!.props[0]!;
    expect(r.state!.props[pid]!.color).toBe('yellow');
    expect(r.state!.props[pid]!.formula.kind).toBe('atom');
  });
  it('条件 → in 性质命题（黄）', () => {
    const r = applyConstruct(mkLedger(), { name: 'a', sort: 'RealPos', kind: 'new' }, undefined, { kind: 'interval', lo: num('0'), hi: num('1'), clo: 'open' });
    expect(r.ok).toBe(true);
    const pid = r.state!.vars['a']!.props[0]!;
    expect(r.state!.props[pid]!.formula).toEqual(inA(vr('a', 'RealPos'), { kind: 'interval', lo: num('0'), hi: num('1'), clo: 'open' }));
  });
});

describe('分枝内声明的回滚', () => {
  it('分枝内声明的命题与新建变量随 close/abort 消失', () => {
    let st = mkLedger();
    st = applyDecl(st, 'T', [], gt(vr('x', 'Real'), num('0'))).state ?? st;
    st = openBranch(st, 'T');
    st = applyDecl(st, 'S', [{ name: 'x0', sort: 'Real', kind: 'new' }], gt(vr('x0', 'Real'), num('0'))).state ?? st;
    st = abortBranch(st);
    expect(st.props['S']).toBeUndefined();
    expect(st.vars['x0']).toBeUndefined();
  });
});
```

- [ ] **Step 2: 运行确认失败**

Run: `pnpm --filter @proof/core exec vitest run test/v2/decl.test.ts`
Expected: FAIL。

- [ ] **Step 3: 实现 `src/v2/decl.ts`**

```ts
// 命题语句 / 构造语句（spec §6.1–§6.2）。声明不做真值审计。
import type { Feedback } from '../feedback';
import { fb } from '../feedback';
import { v2Msg } from './messages';
import type { LedgerState, ParamDecl, PropEntry, Sort, Term } from './types';
import { declareProp, declareVar } from './ledger';
import type { Stmt } from '../types';

export type HandlerResult = { state: LedgerState | null; feedback: Feedback[]; ok: boolean };

function err(code: string, vars: Record<string, string>): HandlerResult {
  return { state: null, feedback: [fb.error(code as never, v2Msg(code, vars))], ok: false };
}

const NUMERIC: Sort[] = ['Real', 'RealPos', 'Rat', 'RatPos'];

/** v2 排序推断：seq 变量名在数值位置按元素解释（aₙ 约定，spec §3.2） */
export function inferSortV2(st: LedgerState, local: Record<string, Sort>, t: Term): Sort | null {
  switch (t.kind) {
    case 'num': return 'Real';
    case 'const': return 'RSet';
    case 'var': {
      const s = local[t.name] ?? st.vars[t.name]?.sort;
      if (s === undefined) return null;
      return s === 'Seq' || s === 'IntSeq' || s === 'IntvSeq' || s === 'IntvSeqOpen' || s === 'IntvSeqClosed' ? 'Real' : s;
    }
    case 'abs': return NUMERIC.includes(inferSortV2(st, local, t.inner) ?? 'Real') ? 'Real' : null;
    case 'binop': case 'pow': {
      const l = inferSortV2(st, local, t.kind === 'binop' ? t.left : t.base);
      const r = inferSortV2(st, local, t.kind === 'binop' ? t.right : t.exp);
      if (l === null || r === null || !NUMERIC.includes(l) || !NUMERIC.includes(r)) return null;
      return 'Real';
    }
    case 'interval': return 'Intv';
    case 'rangeOf': return 'RSet';
    case 'apply': return 'Real';
    case 'setComp': return 'RSet';
  }
}

function termVars(st: LedgerState, t: Term, acc: string[] = []): string[] {
  if (t.kind === 'var') acc.push(t.name);
  else if (t.kind === 'abs') termVars(st, t.inner, acc);
  else if (t.kind === 'binop') { termVars(st, t.left, acc); termVars(st, t.right, acc); }
  else if (t.kind === 'pow') { termVars(st, t.base, acc); termVars(st, t.exp, acc); }
  else if (t.kind === 'interval') { termVars(st, t.lo, acc); termVars(st, t.hi, acc); }
  else if (t.kind === 'rangeOf') termVars(st, t.seq, acc);
  else if (t.kind === 'apply') { termVars(st, t.f, acc); termVars(st, t.arg, acc); }
  return acc;
}

/** bound/ref 参数的合法性：变量存在、激活、排序一致 */
function checkVarParams(st: LedgerState, params: ParamDecl[], formula: Stmt): HandlerResult | null {
  for (const p of params) {
    if (p.kind !== 'ref' && p.kind !== 'bound') continue;
    const ve = st.vars[p.name];
    if (ve === undefined) return err('E1_UNINTRODUCED_VAR', { name: p.name });
    if (!ve.active) return err('E1_VAR_INACTIVE', { name: p.name, reason: '该变量尚未由非灰命题激活（或随反证分支作废）。' });
    if (ve.sort !== p.sort) return err('E1_VAR_SORT', { name: p.name, expected: ve.sort, given: p.sort });
    void formula;
  }
  // bound 初始化项里的变量也要激活
  for (const p of params) {
    if (p.kind !== 'bound' || p.initTerm === undefined) continue;
    for (const name of termVars(st, p.initTerm)) {
      const ve = st.vars[name];
      if (ve === undefined) return err('E1_UNINTRODUCED_VAR', { name });
      if (!ve.active) return err('E1_VAR_INACTIVE', { name, reason: '初始化表达式引用了未激活变量。' });
    }
    const got = inferSortV2(st, {}, p.initTerm);
    if (got !== null && got !== p.sort && !(NUMERIC.includes(got) && NUMERIC.includes(p.sort))) {
      return err('E1_VAR_SORT', { name: p.name, expected: p.sort, given: got });
    }
  }
  return null;
}

export function applyDecl(st: LedgerState, name: string, params: ParamDecl[], formula: Stmt): HandlerResult {
  if (st.props[name] !== undefined) return err('E1_DUP_PROP', { name });
  // formal 捕获检查 + ref/bound 合法性
  for (const p of params) {
    if (p.kind === 'formal' && (st.vars[p.name] !== undefined || params.some((q) => q !== p && q.name === p.name))) {
      return err('E1_DUP_VAR', { name: p.name });
    }
  }
  const bad = checkVarParams(st, params, formula);
  if (bad !== null) return bad;
  let out = st;
  for (const p of params) {
    if (p.kind === 'new' && out.vars[p.name] === undefined) {
      out = declareVar(out, { name: p.name, sort: p.sort, active: false, initTerm: p.initTerm, props: [] });
    }
  }
  const entry: PropEntry = { id: name, params, formula, color: 'gray', badge: null, source: 'declared' };
  out = declareProp(out, entry);
  return { state: out, feedback: [fb.ok('OK_STEP', `命题「${name}」已声明（当前为灰，推导成立后染色）。`)], ok: true };
}

export function applyConstruct(st: LedgerState, decl: ParamDecl, init?: Term, cond?: Term): HandlerResult {
  if (st.vars[decl.name] !== undefined || st.props[decl.name] !== undefined) return err('E1_DUP_VAR', { name: decl.name });
  if (init !== undefined || cond !== undefined) {
    const src = init ?? cond!;
    for (const name of termVars(st, src)) {
      const ve = st.vars[name];
      if (ve === undefined) return err('E1_UNINTRODUCED_VAR', { name });
      if (!ve.active) return err('E1_VAR_INACTIVE', { name, reason: '初始化/条件表达式引用了未激活变量。' });
    }
  }
  let out = declareVar(st, { name: decl.name, sort: decl.sort, active: true, initTerm: init, props: [] });
  const feedback: Feedback[] = [fb.ok('OK_STEP', `变量「${decl.name}」已入现有变量。`)];
  const v = { kind: 'var' as const, name: decl.name, sort: decl.sort };
  if (init !== undefined) {
    // 初始化不验证（裁决 Q8）：eq 性质命题标黄
    const id = `${decl.name}.init`;
    out = declareProp(out, { id, owner: decl.name, params: [], formula: { kind: 'atom', pred: 'eq', args: [v, init] }, color: 'yellow', badge: null, source: 'construct' });
    feedback.push(fb.warn('E4_UNVERIFIED_CONTENT', `初始化表达式未验证：${decl.name} = …（黄标）。`));
  }
  if (cond !== undefined) {
    const id = `${decl.name}.cond`;
    out = declareProp(out, { id, owner: decl.name, params: [], formula: { kind: 'atom', pred: 'in', args: [v, cond] }, color: 'yellow', badge: null, source: 'construct' });
    feedback.push(fb.warn('E4_UNVERIFIED_CONTENT', `声明条件未验证：${decl.name} ∈ …（黄标）。`));
  }
  return { state: out, feedback, ok: true };
}
```

`messages.ts` 追加：

```ts
E1_DUP_PROP: '命题名「{name}」已被占用，请换一个名字。',
E1_VAR_INACTIVE: '变量「{name}」当前不可用：{reason}',
E1_VAR_SORT: '变量「{name}」的排序应为「{expected}」，而不是「{given}」。',
```

- [ ] **Step 4: 运行确认通过**

Run: `pnpm --filter @proof/core exec vitest run test/v2/decl.test.ts`
Expected: PASS。

- [ ] **Step 5: 全量回归 + 提交**

Run: `pnpm --filter @proof/core test`（全绿）

```bash
git add packages/proof-core/src/v2/decl.ts packages/proof-core/src/v2/messages.ts packages/proof-core/test/v2/decl.test.ts
git commit -m "feat(core): v2 命题/构造语句——灰声明、形参捕获检查、初始化黄标

Co-Authored-By: Claude Code <noreply@anthropic.com>"
```

---

### Task 9: 翻译-直译与翻译-反证处理器

**Files:**
- Create: `packages/proof-core/src/v2/refute.ts`
- Modify: `packages/proof-core/src/v2/messages.ts`（追加 `E6_COND_NOT_RECAP / E6_BRANCH_EXISTS / E6_REFUTE_NOT_NEGATION / W_ALREADY_GREEN`）
- Test: `packages/proof-core/test/v2/refute.test.ts`

**Interfaces:**
- Consumes: Task 8（`applyDecl/HandlerResult`）、Task 2（`openBranch/setColor/activateVar/branchError`）、Task 5（`negationPair/establishedFacts`）。
- Produces:
  - `applyTranslate(st, auditor, conclusion: string): HandlerResult`——等价审计 = α 一致（结构）∨ 双向 `auditor.implies` 均 holds（CAD 等价；stub 下退化为结构）
  - `applyRefute(st, auditor, target: string, negate: string, inlineDecl?: string): HandlerResult`——顺序：开枝 → （内联）声明 p → 否命题审计 → p 蓝 + 新变量激活
  - 新错误码：`E6_COND_NOT_RECAP`（直译不复现）、`E6_BRANCH_EXISTS`（重复开反证）、`E6_REFUTE_NOT_NEGATION`；警告 `W_ALREADY_GREEN`

- [ ] **Step 1: 写失败测试**

```ts
import { describe, it, expect } from 'vitest';
import { gt, vr, num, fa, ex, le, andS } from '../../src/statement';
import { mkLedger, noAuditor } from './helpers';
import { tableAuditor } from '../../src/v2/auditor';
import { applyDecl } from '../../src/v2/decl';
import { applyTranslate, applyRefute } from '../../src/v2/refute';

const cfg = {
  conditionGroups: [[gt(vr('x', 'Real'), num('0'))]],
  conclusionGroups: [],
  allowedTheoremFns: [],
};

function withT() {
  let st = mkLedger(cfg);
  st = applyDecl(st, 'T', [], gt(vr('x', 'Real'), num('0'))).state ?? st;
  return st;
}

describe('applyTranslate 直译', () => {
  it('与条件组一致 → 绿', () => {
    const r = applyTranslate(withT(), noAuditor, 'T');
    expect(r.ok).toBe(true);
    expect(r.state!.props['T']!.color).toBe('green');
  });
  it('不一致 → E6_COND_NOT_RECAP，消息含条件组结构', () => {
    let st = withT();
    st = applyDecl(st, 'W', [], gt(vr('y', 'Real'), num('1'))).state ?? st;
    const r = applyTranslate(st, noAuditor, 'W');
    expect(r.ok).toBe(false);
    expect(r.feedback[0]!.code).toBe('E6_COND_NOT_RECAP');
  });
});

describe('applyRefute 反证', () => {
  it('经典否定通过 → p 蓝、新变量激活、目标记录', () => {
    let st = withT();
    // T = x>0；¬T = x≤0（无量词）——用不含新变量的 p 演示；再测含 *x0 的量词翻转
    st = applyDecl(st, 'S', [], le(vr('x', 'Real'), num('0'))).state ?? st;
    const r = applyRefute(st, noAuditor, 'T', 'S');
    expect(r.ok).toBe(true);
    expect(r.state!.props['S']!.color).toBe('blue');
    expect(r.state!.branch).not.toBeNull();
    expect(r.state!.refutationTarget).toBe('T');
  });
  it('量词翻转：∀ℕ n,x0≥n 是 ∃x0∀n(x<n) 之外形（¬∀→∃）', () => {
    let st = withT();
    st = applyDecl(st, 'T2', [], fa('x', 'Real', ex('n', 'Nat', gt(vr('x', 'Real'), vr('n', 'Nat'))))).state ?? st;
    st = applyDecl(st, 'S2', [{ name: 'x0', sort: 'Real', kind: 'new' }], fa('n', 'Nat', le(vr('x0', 'Real'), vr('n', 'Nat')))).state ?? st;
    const r = applyRefute(st, noAuditor, 'T2', 'S2');
    expect(r.ok).toBe(true);
    expect(r.state!.vars['x0']!.active).toBe(true);
    expect(r.state!.vars['x0']!.activatedBy).toBe('S2');
  });
  it('非否定 → E6_REFUTE_NOT_NEGATION', () => {
    let st = withT();
    st = applyDecl(st, 'S', [], gt(vr('x', 'Real'), num('1'))).state ?? st;
    const r = applyRefute(st, noAuditor, 'T', 'S');
    expect(r.ok).toBe(false);
    expect(r.feedback[0]!.code).toBe('E6_REFUTE_NOT_NEGATION');
  });
  it('重复开反证 → E6_BRANCH_EXISTS（Review Focus #4）', () => {
    let st = withT();
    st = applyDecl(st, 'S', [], le(vr('x', 'Real'), num('0'))).state ?? st;
    st = applyRefute(st, noAuditor, 'T', 'S').state ?? st;
    const r = applyRefute(st, noAuditor, 'T', 'S');
    expect(r.ok).toBe(false);
    expect(r.feedback[0]!.code).toBe('E6_BRANCH_EXISTS');
  });
  it('内联声明：inlineDecl 文本先声明再审计', () => {
    let st = withT();
    const r = applyRefute(st, noAuditor, 'T', 'S', 'lem S = (ℝ x) x≤0');
    expect(r.ok).toBe(true);
  });
});
```

- [ ] **Step 2: 运行确认失败**

Run: `pnpm --filter @proof/core exec vitest run test/v2/refute.test.ts`
Expected: FAIL。

- [ ] **Step 3: 实现 `src/v2/refute.ts`**

```ts
// 翻译-直译 / 翻译-反证（spec §6.4–§6.5）
import { fb } from '../feedback';
import { v2Msg } from './messages';
import type { LedgerState } from './types';
import type { Sort } from '../types';
import { assertedForm } from './types';
import { openBranch, setColor, activateVar, branchError, abortBranch } from './ledger';
import { negationPair } from './audit';
import { alphaEqualSym } from '../matcher';
import { applyDecl, type HandlerResult } from './decl';
import { parseDeclStep } from './statements';
import type { SemanticAuditor } from './auditor';

function err(code: string, vars: Record<string, string>): HandlerResult {
  return { state: null, feedback: [fb.error(code as never, v2Msg(code, vars))], ok: false };
}

/** 等价：结构一致，或 CAD 双向 holds（stub 下退化为结构） */
function equivalent(st: LedgerState, auditor: SemanticAuditor, formula: ReturnType<typeof assertedForm>, member: ReturnType<typeof assertedForm>): boolean {
  if (alphaEqualSym(formula, member)) return true;
  const f = auditor.implies([formula], member);
  const b = auditor.implies([member], formula);
  return f.verdict === 'holds' && b.verdict === 'holds';
}

export function applyTranslate(st: LedgerState, auditor: SemanticAuditor, conclusion: string): HandlerResult {
  const p = st.props[conclusion];
  if (p === undefined) return err('E5_UNKNOWN_PROP', { id: conclusion });
  if (p.color === 'green') return { state: st, feedback: [fb.warn('W_ALREADY_GREEN', '该命题已是绿色。')], ok: true };
  const target = assertedForm(p);
  const groups = st.cfg.conditionGroups;
  if (groups.length === 0) return err('E6_COND_NOT_RECAP', { reason: '本题没有已录条件命题，无需依题意。' });
  const matched = groups.some((group) => group.some((member) => equivalent(st, auditor, target, member)));
  if (!matched) {
    const shown = groups.map((g) => g.map((m) => m.kind).join(' ∧ ')).join(' 或 ');
    return err('E6_COND_NOT_RECAP', { reason: `与条件命题组比对不一致（条件组形状：${shown}）。请复现原命题或其等价形式。` });
  }
  const out = setColor(st, conclusion, 'green');
  return { state: out, feedback: [fb.ok('OK_STEP', `依题意成立，「${conclusion}」已标绿。`)], ok: true };
}

export function applyRefute(
  st: LedgerState,
  auditor: SemanticAuditor,   // 预留：经典否定亦可用 CAD 辅助翻转比对；plan 1 仅结构
  target: string,
  negate: string,
  inlineDecl?: string,
  env: Record<string, Sort> = {},
): HandlerResult {
  const be = branchError(st);
  if (be !== null) return err('E6_BRANCH_EXISTS', { reason: be });
  const tp = st.props[target];
  if (tp === undefined) return err('E5_UNKNOWN_PROP', { id: target });
  // 1. 开枝（此后声明都进分枝作用域）
  let out = openBranch(st, target);
  // 2. 声明 p（内联或已有）
  if (inlineDecl !== undefined) {
    const d = parseDeclStep(inlineDecl, env);
    if (!d.ok) { const back = abortBranch(out); void back; return { state: null, feedback: [fb.error('E0_PARSE_ERROR', d.reason)], ok: false }; }
    const dr = applyDecl(out, d.value.name, d.value.params, d.value.formula);
    if (!dr.ok || dr.state === null) { abortBranch(out); return dr; }
    out = dr.state;
  } else if (out.props[negate] === undefined) {
    abortBranch(out);
    return err('E5_UNKNOWN_PROP', { id: negate });
  }
  // 3. 否命题审计（经典否定，第三轮裁决一.2）
  const tForm = assertedForm(out.props[target]!);
  const nForm = assertedForm(out.props[negate]!);
  if (!negationPair(tForm, nForm)) {
    abortBranch(out);
    return err('E6_REFUTE_NOT_NEGATION', { negate, target, hint: `正确的经典否定形如：${JSON.stringify(nForm).slice(0, 80)}…` });
  }
  // 3.5 反设命题与其新建变量移入分枝作用域（声明确实发生在开枝前）
  if (out.branch !== null) {
    const np = out.props[negate]!;
    out = { ...out, branch: {
      ...out.branch,
      propIds: [...out.branch.propIds, negate],
      newVars: [...out.branch.newVars, ...np.params.filter((q) => q.kind === 'new').map((q) => q.name)],
    } };
  }
  // 4. p 蓝 + 新变量激活（activateVar 自动进分枝回滚表）
  out = setColor(out, negate, 'blue');
  for (const prm of out.props[negate]!.params) {
    if (prm.kind === 'new') out = activateVar(out, prm.name, negate);
  }
  return { state: out, feedback: [fb.ok('OK_STEP', `反证成立：「${negate}」为「${target}」的经典否定，已标蓝进入反证分支。`)], ok: true };
}

```


`messages.ts` 追加：

```ts
E6_COND_NOT_RECAP: '「依题意」不通过：{reason}',
E6_BRANCH_EXISTS: '{reason}',
E6_REFUTE_NOT_NEGATION: '「{negate}」不是「{target}」的经典否定。{hint}',
W_ALREADY_GREEN: '{reason}',
```


- [ ] **Step 4: 运行确认通过**

Run: `pnpm --filter @proof/core exec vitest run test/v2/refute.test.ts`
Expected: PASS。

- [ ] **Step 5: 全量回归 + 提交**

Run: `pnpm --filter @proof/core test`（全绿）

```bash
git add packages/proof-core/src/v2/refute.ts packages/proof-core/src/v2/messages.ts packages/proof-core/test/v2/refute.test.ts
git commit -m "feat(core): v2 翻译-直译/反证——等价审计、经典否定、单层开枝

Co-Authored-By: Claude Code <noreply@anthropic.com>"
```

---

### Task 10: 矛盾语句与放弃反证处理器

**Files:**
- Create: `packages/proof-core/src/v2/contradiction.ts`
- Modify: `packages/proof-core/src/v2/messages.ts`（追加 `E6_CONTRA_NOT_USED / E6_CONTRA_TARGET_MISMATCH / E6_CONTRA_GRAY / E6_CONTRA_NOT_NEGATION / E6_NO_BRANCH`）
- Test: `packages/proof-core/test/v2/contradiction.test.ts`

**Interfaces:**
- Consumes: Task 9（反证后的账本形态）、Task 2（`closeBranchWith/abortBranch/branchError`）、Task 5（`negationPair`）。
- Produces:
  - `applyContradiction(st, left, right, qed): HandlerResult`——四步链（用过反证 → qed 是反证目标 → 两侧非灰 → 经典否定互斥）；通过 → `closeBranchWith` 后按"含黄侧"规则改黄（裁决三.3）或保持绿
  - `applyAbort(st): HandlerResult`
  - 新错误码：`E6_CONTRA_NOT_USED / E6_CONTRA_TARGET_MISMATCH / E6_CONTRA_GRAY / E6_CONTRA_NOT_NEGATION / E6_NO_BRANCH`

- [ ] **Step 1: 写失败测试**

```ts
import { describe, it, expect } from 'vitest';
import { gt, le, ge, lt, vr, num, fa, ex } from '../../src/statement';
import { mkLedger, noAuditor } from './helpers';
import { applyDecl } from '../../src/v2/decl';
import { applyRefute } from '../../src/v2/refute';
import { applyContradiction, applyAbort } from '../../src/v2/contradiction';
import { setColor } from '../../src/v2/ledger';

function build() {
  let st = mkLedger({ conditionGroups: [], conclusionGroups: [], allowedTheoremFns: ['sup'] });
  // T = ∀x∃n(x<n)（目标，形参 x）；S = (ℝ *x0) ∀ℕ n, x0≥n（其经典否定）
  st = applyDecl(st, 'T', [], fa('x', 'Real', ex('n', 'Nat', lt(vr('x', 'Real'), vr('n', 'Nat'))))).state ?? st;
  st = applyDecl(st, 'S', [{ name: 'x0', sort: 'Real', kind: 'new' }], fa('n', 'Nat', ge(vr('x0', 'Real'), vr('n', 'Nat')))).state ?? st;
  return st;
}

function refuted() {
  const r = applyRefute(build(), noAuditor, 'T', 'S');
  if (!r.ok || r.state === null) throw new Error('反证应当通过');
  return r.state;
}

describe('矛盾语句四步链', () => {
  it('1. 全程：分枝内蓝事实 → 矛盾 → T 绿、分枝回滚（含反设 S 与见证变量）', () => {
    let st = refuted();
    st = applyDecl(st, 'J3', [], gt(vr('x0', 'Real'), vr('s', 'Real'))).state ?? st;
    st = applyDecl(st, 'J4', [], le(vr('s', 'Real'), vr('x0', 'Real'))).state ?? st;
    st = setColor(st, 'J3', 'blue');
    st = setColor(st, 'J4', 'blue');
    const r = applyContradiction(st, 'J3', 'J4', 'T');
    expect(r.ok).toBe(true);
    const out = r.state!;
    expect(out.props['T']!.color).toBe('green');
    expect(out.props['S']).toBeUndefined();
    expect(out.props['J3']).toBeUndefined();
    expect(out.vars['x0']).toBeUndefined();
    expect(out.branch).toBeNull();
    expect(out.refutationTarget).toBeNull();
  });
  it('2. 黄传播（裁决三.3）：矛盾对含黄侧 → lem a 黄 + 角标', () => {
    let st = refuted();
    st = applyDecl(st, 'J3', [], gt(vr('x0', 'Real'), vr('s', 'Real'))).state ?? st;
    st = applyDecl(st, 'J4', [], le(vr('s', 'Real'), vr('x0', 'Real'))).state ?? st;
    st = setColor(st, 'J3', 'yellow');
    st = setColor(st, 'J4', 'blue');
    const r = applyContradiction(st, 'J3', 'J4', 'T');
    expect(r.ok).toBe(true);
    expect(r.state!.props['T']!.color).toBe('yellow');
    expect(r.state!.props['T']!.badge).toBe('unverified-link');
  });
  it('3. 未用过反证 → E6_CONTRA_NOT_USED', () => {
    const r = applyContradiction(build(), 'S', 'T', 'T');
    expect(r.feedback[0]!.code).toBe('E6_CONTRA_NOT_USED');
  });
  it('4. qed 不是反证目标 → E6_CONTRA_TARGET_MISMATCH', () => {
    let st = refuted();
    st = applyDecl(st, 'T2', [], gt(vr('x0', 'Real'), num('0'))).state ?? st;
    st = applyDecl(st, 'J3', [], gt(vr('x0', 'Real'), vr('s', 'Real'))).state ?? st;
    st = applyDecl(st, 'J4', [], le(vr('s', 'Real'), vr('x0', 'Real'))).state ?? st;
    st = setColor(st, 'J3', 'blue');
    st = setColor(st, 'J4', 'blue');
    const r = applyContradiction(st, 'J3', 'J4', 'T2');
    expect(r.feedback[0]!.code).toBe('E6_CONTRA_TARGET_MISMATCH');
  });
  it('5. 一侧灰 → E6_CONTRA_GRAY', () => {
    let st = refuted();
    st = applyDecl(st, 'J3', [], gt(vr('x0', 'Real'), vr('s', 'Real'))).state ?? st;
    st = applyDecl(st, 'J4', [], le(vr('s', 'Real'), vr('x0', 'Real'))).state ?? st;
    st = setColor(st, 'J3', 'blue');
    const r = applyContradiction(st, 'J3', 'J4', 'T');
    expect(r.feedback[0]!.code).toBe('E6_CONTRA_GRAY');
  });
  it('6. 不互为否定 → E6_CONTRA_NOT_NEGATION', () => {
    let st = refuted();
    st = applyDecl(st, 'J3', [], gt(vr('x0', 'Real'), vr('s', 'Real'))).state ?? st;
    st = applyDecl(st, 'J4', [], gt(vr('x0', 'Real'), num('1'))).state ?? st;
    st = setColor(st, 'J3', 'blue');
    st = setColor(st, 'J4', 'blue');
    const r = applyContradiction(st, 'J3', 'J4', 'T');
    expect(r.feedback[0]!.code).toBe('E6_CONTRA_NOT_NEGATION');
  });
  it('7. 放弃反证：全部回滚、T 保持灰', () => {
    const r = applyAbort(refuted());
    expect(r.ok).toBe(true);
    const out = r.state!;
    expect(out.props['S']).toBeUndefined();
    expect(out.vars['x0']).toBeUndefined();
    expect(out.props['T']!.color).toBe('gray');
  });
  it('8. 无枝放弃 → E6_NO_BRANCH', () => {
    expect(applyAbort(build()).feedback[0]!.code).toBe('E6_NO_BRANCH');
  });
  it('9. 泄漏检查（Review Focus #3）：分枝关闭后 x0 已删除，引用被拒', () => {
    let st = refuted();
    st = applyDecl(st, 'J3', [], gt(vr('x0', 'Real'), vr('s', 'Real'))).state ?? st;
    st = applyDecl(st, 'J4', [], le(vr('s', 'Real'), vr('x0', 'Real'))).state ?? st;
    st = setColor(st, 'J3', 'blue');
    st = setColor(st, 'J4', 'blue');
    const out = applyContradiction(st, 'J3', 'J4', 'T').state!;
    const r = applyDecl(out, 'P', [{ name: 'x0', sort: 'Real', kind: 'ref' }], gt(vr('x0', 'Real'), num('0')));
    expect(r.ok).toBe(false);
    expect(r.feedback[0]!.code).toBe('E1_UNINTRODUCED_VAR');
  });
});
```

- [ ] **Step 2: 运行确认失败**

Run: `pnpm --filter @proof/core exec vitest run test/v2/contradiction.test.ts`
Expected: FAIL。

- [ ] **Step 3: 实现 `src/v2/contradiction.ts`**

```ts
// 矛盾语句（spec §6.6）与放弃反证（增补操作）
import { fb } from '../feedback';
import { v2Msg } from './messages';
import type { LedgerState } from './types';
import type { Sort } from '../types';
import { assertedForm } from './types';
import { closeBranchWith, abortBranch, branchError, setColor } from './ledger';
import { negationPair } from './audit';
import type { HandlerResult } from './decl';

function err(code: string, vars: Record<string, string>): HandlerResult {
  return { state: null, feedback: [fb.error(code as never, v2Msg(code, vars))], ok: false };
}

export function applyContradiction(st: LedgerState, left: string, right: string, qed: string): HandlerResult {
  // ① 用过反证
  if (st.branch === null || st.refutationTarget === null) {
    return err('E6_CONTRA_NOT_USED', { reason: '本句之前必须先使用「翻译-反证」。' });
  }
  // ② qed 是反证 q 空位命题
  if (qed !== st.refutationTarget) {
    return err('E6_CONTRA_TARGET_MISMATCH', { expected: st.refutationTarget, given: qed });
  }
  // ③ 两侧非灰（黄允许）
  const lp = st.props[left]; const rp = st.props[right];
  if (lp === undefined || rp === undefined) {
    return err('E5_UNKNOWN_PROP', { id: lp === undefined ? left : right });
  }
  if (lp.color === 'gray' || rp.color === 'gray') {
    return err('E6_CONTRA_GRAY', { gray: lp.color === 'gray' ? left : right });
  }
  // ④ 经典否定互斥
  if (!negationPair(assertedForm(lp), assertedForm(rp))) {
    return err('E6_CONTRA_NOT_NEGATION', { left, right });
  }
  // 通过：关枝（qed 改绿并入），含黄侧 → 黄 + 角标（裁决三.3 试运行）
  const hasYellow = lp.color === 'yellow' || rp.color === 'yellow';
  let out = closeBranchWith(st);
  if (hasYellow) out = setColor(out, qed, 'yellow', 'unverified-link');
  return { state: out, feedback: [fb.ok('OK_STEP', `「${left}」与「${right}」矛盾，故「${qed}」成立。`)], ok: true };
}

export function applyAbort(st: LedgerState): HandlerResult {
  if (branchError(st) === null && st.branch === null) return err('E6_NO_BRANCH', {});
  const out = abortBranch(st);
  return { state: out, feedback: [fb.ok('OK_STEP', '已放弃反证，分支内命题与激活变量全部作废。')], ok: true };
}
```

`messages.ts` 追加：

```ts
E6_CONTRA_NOT_USED: '{reason}',
E6_CONTRA_TARGET_MISMATCH: '矛盾语句的「故」必须是反证目标「{expected}」，而不是「{given}」。',
E6_CONTRA_GRAY: '「{gray}」仍是灰色（未确立），不能参与矛盾收尾。',
E6_CONTRA_NOT_NEGATION: '「{left}」与「{right}」不互为经典否定。',
E6_NO_BRANCH: '当前没有进行中的反证分支。',
```

- [ ] **Step 4: 运行确认通过**

Run: `pnpm --filter @proof/core exec vitest run test/v2/contradiction.test.ts`
Expected: PASS（全部用例绿）。

- [ ] **Step 5: 全量回归 + 提交**

Run: `pnpm --filter @proof/core test`（全绿）

```bash
git add packages/proof-core/src/v2/contradiction.ts packages/proof-core/src/v2/messages.ts packages/proof-core/test/v2/contradiction.test.ts
git commit -m "feat(core): v2 矛盾语句四步链与放弃反证（含黄传播/回滚）

Co-Authored-By: Claude Code <noreply@anthropic.com>"
```


---

### Task 11: 注意语句 + 定理函数注册表（第一组）

**Files:**
- Create: `packages/proof-core/src/v2/notice.ts`、`packages/proof-core/src/v2/theorems.ts`
- Modify: `packages/proof-core/src/v2/messages.ts`（追加 `W_NOTICE_YELLOW / W_NOTICE_FALSE`）
- Test: `packages/proof-core/test/v2/notice.test.ts`、`packages/proof-core/test/v2/theorems.test.ts`

**Interfaces:**
- Produces:
  - `applyNotice(st, auditor, prop: string): HandlerResult`——注意语句（spec §6.7）：先按整命题问 CAD（空前提有效性），`holds` → 绿 + `cad-verified` 角标；`fails` → 保持黄 + 反例警告；`unknown` → 保持黄。**账本模型里命题颜色是整条命题一个值**，spec §6.7 的"逐支升绿"落地为：含 ∧ 的命题逐支询问，**全部支成立才升绿**；部分成立保持黄（部分染绿没有载体；此决定记入交付说明，试运行后可与用户复核）。
  - `type Subs = Record<string, { text: string; sort: Sort }>`；`THEOREM_FNS: Record<string, TheoremFnDef>`，第一组 7 个：`sup / inf / fmin / arc / mono_bounded / nested_limit / conv_bounded`（公式按 spec §3.6 笔误修正版）
  - `THEOREM_ZH: Record<string, string>`（zhName → id）
  - （FUNCS 函数名解析与后继下标约定已并入 Task 3 的解析器 primary，见该任务代码）

- [ ] **Step 1: 写失败测试**

`notice.test.ts`：

```ts
import { describe, it, expect } from 'vitest';
import { gt, vr, num } from '../../src/statement';
import { mkLedger } from './helpers';
import { applyConstruct } from '../../src/v2/decl';
import { applyNotice } from '../../src/v2/notice';
import { tableAuditor } from '../../src/v2/auditor';
import { stmtKey } from '../../src/v2/auditor';

describe('applyNotice', () => {
  it('默认：保持黄', () => {
    let st = mkLedger();
    st = applyDecl(st, 'N1', [], gt(num('1'), num('0'))).state ?? st;
    const r = applyNotice(st, { implies: () => ({ verdict: 'unknown' }), satisfiable: () => 'unknown' }, 'N1');
    expect(r.ok).toBe(true);
    expect(r.state!.props['N1']!.color).toBe('yellow');
  });
  it('CAD 有效 → 绿 + cad-verified 角标', () => {
    let st = mkLedger();
    st = applyDecl(st, 'N1', [], gt(num('1'), num('0'))).state ?? st;
    const au = tableAuditor({ [` ⟹ ${stmtKey(gt(num('1'), num('0')))}`]: 'holds' });
    const r = applyNotice(st, au, 'N1');
    expect(r.state!.props['N1']!.color).toBe('green');
    expect(r.state!.props['N1']!.badge).toBe('cad-verified');
  });
  it('CAD 给出反例 → 保持黄 + 警告含 q=-1', () => {
    let st = mkLedger();
    st = applyConstruct(st, { name: 'q', sort: 'Real', kind: 'new' }).state ?? st;
    st = applyDecl(st, 'N1', [], gt(vr('q', 'Real'), num('0'))).state ?? st;
    const au = tableAuditor({ [` ⟹ ${stmtKey(gt(vr('q', 'Real'), num('0')))`]: { verdict: 'fails', counterexample: { assignments: { q: '-1' } } } });
    const r = applyNotice(st, au, 'N1');
    expect(r.state!.props['N1']!.color).toBe('yellow');
    expect(r.feedback[0]!.message).toContain('q=-1');
  });
});
```

`theorems.test.ts`：

```ts
import { describe, it, expect } from 'vitest';
import { THEOREM_FNS, THEOREM_ZH, buildConditions, buildOutputs } from '../../src/v2/theorems';

describe('定理函数注册表（spec §3.6 笔误修正版）', () => {
  it('sup：条件=有上界+非空；输出 p/r 两条', () => {
    const def = THEOREM_FNS['sup']!;
    const subs = { A: { text: 'ℕ', sort: 'RSet' as const }, s: { text: 's', sort: 'Real' as const } };
    const conds = buildConditions(def, subs);
    expect(conds.length).toBe(2);
    const outs = buildOutputs(def, subs, 's');
    expect(outs.varSort).toBe('Real');
    expect(outs.props.map((p) => p.key)).toEqual(['p', 'r']);
  });
  it('fmin：A⊂ℕ + 非空；输出含 a∈A 与 ∀x∈A a≤x（裁决二.4 方向）', () => {
    const def = THEOREM_FNS['fmin']!;
    const subs = { A: { text: 'ℕ', sort: 'RSet' as const }, a: { text: 'a', sort: 'Nat' as const } };
    const outs = buildOutputs(def, subs, 'a');
    expect(outs.props.length).toBe(2);
  });
  it('conv_bounded 判定型：结论=有界，前提=收敛', () => {
    const def = THEOREM_FNS['conv_bounded']!;
    expect(def.judged).toBeDefined();
    expect(THEOREM_ZH['收敛数列有界']).toBe('conv_bounded');
  });
  it('arc：无独立条件命题（前提即参数类型），输出 a*n>M', () => {
    const def = THEOREM_FNS['arc']!;
    expect(buildConditions(def, { a: { text: '2', sort: 'Real' }, M: { text: 'M', sort: 'Real' } }).length).toBe(0);
    const outs = buildOutputs(def, { a: { text: '2', sort: 'Real' }, M: { text: 'M', sort: 'Real' }, n: { text: 'n', sort: 'Nat' } }, 'n');
    expect(outs.varSort).toBe('Nat');
  });
});
```

- [ ] **Step 2: 运行确认失败**

Run: `pnpm --filter @proof/core exec vitest run test/v2/notice.test.ts test/v2/theorems.test.ts`
Expected: FAIL。

- [ ] **Step 3: 实现**

`src/v2/notice.ts`：

```ts
// 注意语句（spec §6.7）：不审计直接黄；后台 CAD 有效则升绿（第三轮裁决一.4）
import { fb } from '../feedback';
import { v2Msg } from './messages';
import type { LedgerState } from './types';
import type { Sort } from '../types';
import { assertedForm } from './types';
import { setColor } from './ledger';
import { conjuncts } from '../matcher';
import type { HandlerResult } from './decl';
import type { SemanticAuditor } from './auditor';

export function applyNotice(st: LedgerState, auditor: SemanticAuditor, prop: string): HandlerResult {
  const p = st.props[prop];
  if (p === undefined) return { state: null, feedback: [fb.error('E5_UNKNOWN_PROP' as never, v2Msg('E5_UNKNOWN_PROP', { id: prop }))], ok: false };
  const target = assertedForm(p);
  const parts = conjuncts(target);
  const verdicts = parts.map((c) => auditor.implies([], c));
  if (verdicts.every((v) => v.verdict === 'holds')) {
    const out = setColor(st, prop, 'green', 'cad-verified');
    return { state: out, feedback: [fb.ok('OK_STEP', `注意到「${prop}」成立（CAD 已验证）。`)], ok: true };
  }
  const failed = verdicts.find((v) => v.verdict === 'fails');
  if (failed !== undefined && failed.counterexample !== undefined) {
    const cex = Object.entries(failed.counterexample.assignments).map(([k, v]) => `${k}=${v}`).join(', ');
    const out = setColor(st, prop, 'yellow');
    return { state: out, feedback: [fb.warn('W_NOTICE_FALSE', v2Msg('W_NOTICE_FALSE', { cex }))], ok: true };
  }
  const out = setColor(st, prop, 'yellow');
  return { state: out, feedback: [fb.warn('W_NOTICE_YELLOW', v2Msg('W_NOTICE_YELLOW', { id: prop }))], ok: true };
}
```

`messages.ts` 追加：

```ts
W_NOTICE_YELLOW: '「{id}」保持黄色（未验证；CAD 无法判定）。',
W_NOTICE_FALSE: '注意：该命题疑似不成立（反例：{cex}），已保持黄色——请检查后再使用。',
```

`src/v2/theorems.ts`：

```ts
// 定理函数注册表（spec §3.5/§3.6，笔误修正版）。公式用规范文本模板 + 名词替换构建。
import type { Sort, Stmt } from '../types';
import { parseFormula } from './parse';

export type Subs = Record<string, { text: string; sort: Sort }>;

export interface OutputProp { key: string; formula: Stmt }
export interface BuiltOutputs { varSort: Sort; props: OutputProp[] }

export interface TheoremFnDef {
  id: string;
  zhName: string;
  argSpecs: { label: string; sorts: Sort[] }[];
  outSort: Sort | null;               // null = 判定型
  conditions?: (subs: Subs) => Stmt[];
  outputs?: (subs: Subs) => BuiltOutputs;
  judged?: {
    conclusion: (subs: Subs) => Stmt;   // 结论侧模板（⟸ 的左侧 / ⟺ 双向之一）
    premise: (subs: Subs) => Stmt;      // 前提侧模板
    bidirectional?: boolean;
  };
}

/** 模板替换：把 {名} 直接文本替换为 arg 的 termKey 文本后解析 */
export function tpl(text: string, subs: Subs): Stmt {
  let s = text;
  const env: Record<string, Sort> = {};
  for (const [k, v] of Object.entries(subs)) {
    s = s.split(`{${k}}`).join(v.text);
    env[v.text] = v.sort;           // 替换后的名可解析
    env[k] = v.sort;                // 模板残留名兜底可解析
  }
  const r = parseFormula(s, env);
  if (!r.ok) throw new Error(`定理命题模板解析失败：${s}：${r.reason}`);
  return r.value.formula;
}

export function buildConditions(def: TheoremFnDef, subs: Subs): Stmt[] {
  return def.conditions === undefined ? [] : def.conditions(subs);
}
export function buildOutputs(def: TheoremFnDef, subs: Subs, outName: string): BuiltOutputs {
  if (def.outputs === undefined) throw new Error(`${def.id} 不是函数型定理`);
  // 输出变量在模板里统一写 {out}
  return def.outputs({ ...subs, out: { text: outName, sort: def.outSort ?? 'Real' } });
}

const SET_SORTS: Sort[] = ['RSet', 'Seq', 'IntSeq', 'IntvSeq', 'IntvSeqOpen', 'IntvSeqClosed'];

export const THEOREM_FNS: Record<string, TheoremFnDef> = {
  sup: {
    id: 'sup', zhName: '确界原理（上）', outSort: 'Real',
    argSpecs: [{ label: 'A', sorts: SET_SORTS }],
    conditions: (s) => [
      tpl('∃ℝ M, ∀ℝ t, t∈{A} ⟶ t≤M', s),        // 有上界（5.1.1）
      tpl('∃ℝ t, t∈{A}', s),                     // 非空（第三轮裁决 #4）
    ],
    outputs: (s) => ({
      varSort: 'Real',
      props: [
        { key: 'p', formula: tpl('∀ℝ t, t∈{A} ⟶ t≤{out}', s) },
        { key: 'r', formula: tpl('∀ℝ b>0, ∃ℝ t, t∈{A} ∩ t>{out}-b', s) },
      ],
    }),
  },
  inf: {
    id: 'inf', zhName: '确界原理（下）', outSort: 'Real',
    argSpecs: [{ label: 'A', sorts: SET_SORTS }],
    conditions: (s) => [
      tpl('∃ℝ M, ∀ℝ t, t∈{A} ⟶ t≥M', s),
      tpl('∃ℝ t, t∈{A}', s),
    ],
    outputs: (s) => ({
      varSort: 'Real',
      props: [
        { key: 'p', formula: tpl('∀ℝ t, t∈{A} ⟶ t≥{out}', s) },
        { key: 'r', formula: tpl('∀ℝ b>0, ∃ℝ t, t∈{A} ∩ t<{out}+b', s) },
      ],
    }),
  },
  fmin: {
    id: 'fmin', zhName: '最小元定理', outSort: 'Nat',
    argSpecs: [{ label: 'A', sorts: ['RSet'] }],
    conditions: (s) => [tpl('{A}⊂ℕ', s), tpl('∃ℝ t, t∈{A}', s)],
    outputs: (s) => ({
      varSort: 'Nat',
      props: [
        { key: 'in', formula: tpl('{out}∈{A}', s) },
        { key: 'least', formula: tpl('∀ℝ x, x∈{A} ⟶ {out}≤x', s) },
      ],
    }),
  },
  arc: {
    id: 'arc', zhName: 'Archimedes性质', outSort: 'Nat',
    argSpecs: [{ label: 'a', sorts: ['RealPos', 'Real'] }, { label: 'M', sorts: ['RealPos', 'Real'] }],
    outputs: (s) => ({
      varSort: 'Nat',
      props: [{ key: 'r', formula: tpl('{a}*{out}>{M}', s) }],
    }),
  },
  mono_bounded: {
    id: 'mono_bounded', zhName: '单调有界定理', outSort: 'Real',
    argSpecs: [{ label: 'aₙ', sorts: ['Seq'] }],
    conditions: (s) => [
      tpl('∃ℝ M, ∀ℕ n, {aₙ}≤M', s),
      tpl('∀ℕ n, {aₙ}≤{aₙ₊₁}', s),
    ],
    outputs: (s) => ({
      varSort: 'Real',
      props: [{ key: 'r', formula: tpl('lim({aₙ})={out}', s) }],
    }),
  },
  nested_limit: {
    id: 'nested_limit', zhName: '闭区间套定理', outSort: 'Real',
    argSpecs: [{ label: 'Iₙ', sorts: ['IntvSeq', 'IntvSeqOpen', 'IntvSeqClosed'] }],
    conditions: (s) => [tpl('∀ℕ n, {Iₙ₊₁}⊂{Iₙ}', s)],
    outputs: (s) => ({
      varSort: 'Real',
      props: [{ key: 'r', formula: tpl('∀ℕ n, {out}∈{Iₙ}', s) }],
    }),
  },
  conv_bounded: {
    id: 'conv_bounded', zhName: '收敛数列有界', outSort: null,
    argSpecs: [{ label: 'aₙ', sorts: ['Seq'] }],
    judged: {
      conclusion: (s) => tpl('∃ℝ M, ∃ℝ m, ∀ℕ n, m≤{aₙ} ∩ {aₙ}≤M', s),
      premise: (s) => tpl('∃ℝ a, lim({aₙ})={a}', s),
    },
  },
};

export const THEOREM_ZH: Record<string, string> = Object.fromEntries(
  Object.values(THEOREM_FNS).map((d) => [d.zhName, d.id]),
);
```

- [ ] **Step 4: 运行确认通过**

Run: `pnpm --filter @proof/core exec vitest run test/v2/notice.test.ts test/v2/theorems.test.ts`
Expected: PASS。

- [ ] **Step 5: 全量回归 + 提交**

Run: `pnpm --filter @proof/core test`（全绿）

```bash
git add packages/proof-core/src/v2/notice.ts packages/proof-core/src/v2/theorems.ts packages/proof-core/src/v2/parse.ts packages/proof-core/src/v2/messages.ts packages/proof-core/test/v2/
git commit -m "feat(core): v2 注意语句（CAD 升级钩子）与定理函数注册表第一组

Co-Authored-By: Claude Code <noreply@anthropic.com>"
```

---

### Task 12: 定理函数处理器 + 注册表第二组

**Files:**
- Create: `packages/proof-core/src/v2/theoremfn.ts`
- Modify: `packages/proof-core/src/v2/theorems.ts`（追加 `wei / comp / select / finite_cover / cauchy`）
- Modify: `packages/proof-core/src/v2/messages.ts`（追加 `E2_FN_ARG_BAD`）
- Test: `packages/proof-core/test/v2/theoremfn.test.ts`

**Interfaces:**
- Consumes: Task 11 注册表、Task 5（`matchEstablished/establishedFacts`）、Task 8（`applyConstruct` 式变量创建改用 `declareVar`）、Task 2。
- Produces:
  - `applyTheoremFn(st, auditor, fnId, argTexts: string[], outVar: string, premiseIds: string[]): HandlerResult`——四道关卡：白名单 → 参数（存在/激活/排序）→ 前提（条件模板逐一 `matchEstablished`，缺哪条报哪条）→ 产出（输出变量 + 性质命题**继承条件命题颜色**，蓝>绿>黄取优先；无条件的 arc 继承绿）
  - `applyJudgedFn(st, auditor, fnId, conclusionId, premiseId): HandlerResult`——判定型：前提侧模板匹配 premise 命题，结论侧模板经 `matchEstablished`（可实例化）确认 conclusion 命题后染色（继承前提侧条件命题颜色）+ 记边；`bidirectional` 双向各试一次
  - 新错误码：`E2_FN_ARG_BAD`（参数无法解析/排序不符）；白名单/前提缺失沿用 v1 `E2_THEOREM_NOT_ALLOWED / E2_PRECONDITION_MISSING`

- [ ] **Step 1: 写失败测试（sup 主路径 = 走查例 1 第 7 步的账本级单测）**

```ts
import { describe, it, expect } from 'vitest';
import { mkLedger, noAuditor } from './helpers';
import { applyDecl, applyConstruct } from '../../src/v2/decl';
import { applyNotice } from '../../src/v2/notice';
import { applyTheoremFn, applyJudgedFn } from '../../src/v2/theoremfn';
import { setColor, activateVar } from '../../src/v2/ledger';
import { atom, vr, num, fa, ex, ge, le, gt, eqS, andS } from '../../src/statement';
import { substStmt } from '../../src/matcher';
import type { Term } from '../../src/types';

const limOf = (seq: Term, rhs: Term) => eqS({ kind: 'apply', f: { kind: 'const', name: 'lim', sort: 'RSet' }, arg: seq }, rhs);

function supScenario() {
  let st = mkLedger({ conditionGroups: [], conclusionGroups: [], allowedTheoremFns: ['sup'] });
  // S：(ℝ *x0) ∀ℕ n, x0≥n → 蓝 → x0 激活
  st = applyDecl(st, 'S', [{ name: 'x0', sort: 'Real', kind: 'new' }], fa('n', 'Nat', ge(vr('x0', 'Real'), vr('n', 'Nat')))).state ?? st;
  st = setColor(st, 'S', 'blue');
  st = activateVar(st, 'x0', 'S');
  // U：(ℝ *M=x0) ∀ℕ t, t≤M —— M 绑定代入后为 ∀ℕ t, t≤x0
  st = applyDecl(st, 'U', [{ name: 'M', sort: 'Real', kind: 'bound', initTerm: vr('x0', 'Real') }],
    substStmt(fa('t', 'Nat', le(vr('t', 'Nat'), vr('M', 'Real'))), { M: vr('x0', 'Real') })).state ?? st;
  // N1：1∈ℕ 注意语句 → 黄
  st = applyDecl(st, 'N1', [], atom('in', num('1'), vr('ℕ', 'RSet'))).state ?? st;
  st = applyNotice(st, noAuditor, 'N1').state ?? st;
  return st;
}

describe('applyTheoremFn 四道关卡', () => {
  it('① 全通过：s 激活，s.p 继承条件命题色（U 蓝 > N1 黄 → 蓝）', () => {
    const r = applyTheoremFn(supScenario(), noAuditor, 'sup', ['set ℕ'], 's', ['U', 'N1']);
    expect(r.ok).toBe(true);
    const st = r.state!;
    expect(st.vars['s']!.active).toBe(true);
    expect(st.props['s.p']!.color).toBe('blue');
    expect(st.props['s.p']!.owner).toBe('s');
    expect(st.props['s.r']!.color).toBe('blue');
  });
  it('② 白名单外 → E2_THEOREM_NOT_ALLOWED', () => {
    const st = supScenario();
    const stripped = { ...st, cfg: { ...st.cfg, allowedTheoremFns: [] } };
    const r = applyTheoremFn(stripped, noAuditor, 'sup', ['set ℕ'], 's', ['U', 'N1']);
    expect(r.feedback[0]!.code).toBe('E2_THEOREM_NOT_ALLOWED');
  });
  it('③ 前提缺失（少给一条）→ E2_PRECONDITION_MISSING', () => {
    const r = applyTheoremFn(supScenario(), noAuditor, 'sup', ['set ℕ'], 's', ['N1']);
    expect(r.ok).toBe(false);
    expect(r.feedback[0]!.code).toBe('E2_PRECONDITION_MISSING');
  });
  it('④ arc 无独立条件命题 → 输出绿，公式 a*n>M', () => {
    let st = mkLedger({ conditionGroups: [], conclusionGroups: [], allowedTheoremFns: ['arc'] });
    st = applyConstruct(st, { name: 'M', sort: 'Real', kind: 'new' }).state ?? st;
    const r = applyTheoremFn(st, noAuditor, 'arc', ['2', 'M'], 'n', []);
    expect(r.ok).toBe(true);
    expect(r.state!.props['n.r']!.color).toBe('green');
    expect(r.state!.props['n.r']!.formula).toEqual(atom('gt', atom('times', num('2'), vr('n', 'Nat')), vr('M', 'Real')));
  });
});

describe('applyJudgedFn 判定型', () => {
  function judgedScenario() {
    let st = mkLedger({ conditionGroups: [], conclusionGroups: [], allowedTheoremFns: ['conv_bounded'] });
    st = applyConstruct(st, { name: 'aₙ', sort: 'Seq', kind: 'new' }).state ?? st;
    st = applyDecl(st, 'Q', [], ex('a', 'Real', limOf(vr('aₙ', 'Seq'), vr('a', 'Real')))).state ?? st;
    st = setColor(st, 'Q', 'green');
    st = applyDecl(st, 'P', [], ex('M', 'Real', ex('m', 'Real', fa('n', 'Nat', andS(le(vr('m', 'Real'), vr('aₙ', 'Seq')), le(vr('aₙ', 'Seq'), vr('M', 'Real'))))))).state ?? st;
    return st;
  }
  it('⑤ conv_bounded：前提 Q 绿 → 结论 P 继承绿并记边', () => {
    const r = applyJudgedFn(judgedScenario(), noAuditor, 'conv_bounded', 'P', 'Q', ['aₙ']);
    expect(r.ok).toBe(true);
    const st = r.state!;
    expect(st.props['P']!.color).toBe('green');
    expect(st.edges.some((e) => e.premises.includes('Q') && e.conclusion === 'P')).toBe(true);
  });
  it('⑥ 前提侧不匹配 → E2_PRECONDITION_MISSING', () => {
    let st = judgedScenario();
    st = setColor(st, 'Q', 'gray');
    st = setColor(st, 'Q', 'yellow');  // 黄但内容不变——改用另一条不匹配前提
    let st2 = mkLedger({ conditionGroups: [], conclusionGroups: [], allowedTheoremFns: ['conv_bounded'] });
    st2 = applyConstruct(st2, { name: 'aₙ', sort: 'Seq', kind: 'new' }).state ?? st2;
    st2 = applyDecl(st2, 'Q2', [], gt(vr('aₙ', 'Seq'), num('0'))).state ?? st2;
    st2 = setColor(st2, 'Q2', 'green');
    st2 = applyDecl(st2, 'P', [], ex('M', 'Real', ex('m', 'Real', fa('n', 'Nat', andS(le(vr('m', 'Real'), vr('aₙ', 'Seq')), le(vr('aₙ', 'Seq'), vr('M', 'Real'))))))).state ?? st2;
    const r = applyJudgedFn(st2, noAuditor, 'conv_bounded', 'P', 'Q2', ['aₙ']);
    expect(r.ok).toBe(false);
    expect(r.feedback[0]!.code).toBe('E2_PRECONDITION_MISSING');
  });
});
```

- [ ] **Step 2: 运行确认失败**

Run: `pnpm --filter @proof/core exec vitest run test/v2/theoremfn.test.ts`
Expected: FAIL。

- [ ] **Step 3: 实现 `src/v2/theoremfn.ts`**

```ts
// 定理函数（spec §3.5/§6.0 前提关）：白名单 → 参数 → 前提 → 产出；输出继承条件命题颜色
import { fb } from '../feedback';
import { v2Msg } from './messages';
import type { LedgerState, PropColor, Sort } from './types';
import { assertedForm } from './types';
import { declareVar, declareProp, recordEdge, setColor } from './ledger';
import { matchEstablished, establishedFacts, termKey, canonQuant } from './audit';
import { THEOREM_FNS, THEOREM_ZH, buildConditions, buildOutputs, type Subs } from './theorems';
import { parseFnArg } from './statements';
import { parseTerm, SET_ELEM_SORT } from './parse';
import type { HandlerResult } from './decl';
import { inferSortV2 } from './decl';
import type { SemanticAuditor } from './auditor';

function err(code: string, vars: Record<string, string>): HandlerResult {
  return { state: null, feedback: [fb.error(code as never, v2Msg(code, vars))], ok: false };
}
const COLOR_RANK: Record<PropColor, number> = { gray: 0, yellow: 1, green: 2, blue: 3 };

function envOf(st: LedgerState): Record<string, Sort> {
  const env: Record<string, Sort> = Object.fromEntries(Object.values(st.vars).map((v) => [v.name, v.sort]));
  return env;
}

function inheritedColor(colors: PropColor[]): PropColor {
  return colors.reduce((a, b) => (COLOR_RANK[b] > COLOR_RANK[a] ? b : a), 'gray' as PropColor);
}

export function applyTheoremFn(
  st: LedgerState, _auditor: SemanticAuditor,
  fnId: string, argTexts: string[], outVar: string, premiseIds: string[],
): HandlerResult {
  const def = THEOREM_FNS[THEOREM_ZH[fnId] ?? fnId];
  if (def === undefined) return err('E0_UNKNOWN_TEMPLATE', { id: fnId });
  // ① 白名单
  if (!st.cfg.allowedTheoremFns.includes(def.id)) {
    return err('E2_THEOREM_NOT_ALLOWED', { allowed: st.cfg.allowedTheoremFns.join('、'), thm: def.zhName });
  }
  // ② 参数
  if (argTexts.length !== def.argSpecs.length) {
    return err('E2_FN_ARG_BAD', { thm: def.zhName, reason: `需要 ${def.argSpecs.length} 个参数，给了 ${argTexts.length} 个` });
  }
  const env = envOf(st);
  const subs: Subs = {};
  for (let i = 0; i < argTexts.length; i++) {
    const spec = def.argSpecs[i]!;
    const fa2 = parseFnArg(argTexts[i]!, env);
    if (!fa2.ok) return err('E2_FN_ARG_BAD', { thm: def.zhName, reason: fa2.reason });
    const tv = parseTerm(fa2.value.termText, env);
    if (!tv.ok) return err('E2_FN_ARG_BAD', { thm: def.zhName, reason: tv.reason });
    const got = inferSortV2(st, {}, tv.value);
    if (got === null || !spec.sorts.includes(got)) {
      return err('E2_FN_ARG_BAD', { thm: def.zhName, reason: `参数 ${spec.label} 排序不符（需要 ${spec.sorts.join('/')}，得到 ${String(got)}）` });
    }
    subs[spec.label] = { text: termKey(tv.value), sort: got };
  }
  // ③ 前提关：每条条件模板在所给命题池中找非灰匹配（缺哪条报哪条）
  const facts = establishedFacts(st).map((f) => ({ ...f, stmt: canonQuant(f.stmt) }));
  const matchedColors: PropColor[] = [];
  const condStmts = buildConditions(def, subs);
  const pool = premiseIds.map((pid) => ({ pid, pp: st.props[pid] }));
  for (const { pid, pp } of pool) {
    if (pp === undefined) return err('E5_UNKNOWN_PROP', { id: pid });
  }
  for (let i = 0; i < condStmts.length; i++) {
    const cond = canonQuant(condStmts[i]!);
    const hit = pool.find(({ pid, pp }) =>
      pp !== undefined && pp.color !== 'gray' &&
      matchEstablished(cond, [...facts, { propId: pid, stmt: canonQuant(assertedForm(pp)) }], st) !== null,
    );
    if (hit === undefined || hit.pp === undefined) {
      return err('E2_PRECONDITION_MISSING', { thm: def.zhName, missing: `第 ${i + 1} 条条件命题未在所给命题中确立` });
    }
    matchedColors.push(hit.pp.color);
  }
  // ④ 产出
  if (def.outputs === undefined || def.outSort === null) return err('E2_FN_ARG_BAD', { thm: def.zhName, reason: '该定理为判定型，请使用判定型句式' });
  if (st.vars[outVar] !== undefined || st.props[outVar] !== undefined) return err('E1_DUP_VAR', { name: outVar });
  const built = buildOutputs(def, subs, outVar);
  let out = declareVar(st, { name: outVar, sort: def.outSort, active: true, props: [] });
  const color = inheritedColor(matchedColors.length > 0 ? matchedColors : ['green']);
  for (const p of built.props) {
    const id = `${outVar}.${p.key}`;
    out = declareProp(out, { id, owner: outVar, params: [], formula: p.formula, color, badge: null, source: 'theorem' });
  }
  return { state: out, feedback: [fb.ok('OK_STEP', `「${def.zhName}」已用于 ${outVar}；性质命题 ${built.props.map((p) => `${outVar}.${p.key}`).join('、')} 染为 ${color}。`)], ok: true };
}


```

**`applyJudgedFn`（追加到同一文件；`Stmt` 类型从 `'../types'` 导入）：**

```ts
export function applyJudgedFn(
  st: LedgerState, _auditor: SemanticAuditor,
  fnId: string, conclusionId: string, premiseId: string, argTexts: string[] = [],
): HandlerResult {
  const def = THEOREM_FNS[THEOREM_ZH[fnId] ?? fnId];
  if (def === undefined) return err('E0_UNKNOWN_TEMPLATE', { id: fnId });
  // ① 白名单
  if (!st.cfg.allowedTheoremFns.includes(def.id)) {
    return err('E2_THEOREM_NOT_ALLOWED', { allowed: st.cfg.allowedTheoremFns.join('、'), thm: def.zhName });
  }
  const judged = def.judged;
  if (judged === undefined) return err('E2_FN_ARG_BAD', { thm: def.zhName, reason: '该定理不是判定型' });
  const pp = st.props[premiseId];
  const cp = st.props[conclusionId];
  if (pp === undefined) return err('E5_UNKNOWN_PROP', { id: premiseId });
  if (cp === undefined) return err('E5_UNKNOWN_PROP', { id: conclusionId });
  if (pp.color === 'gray') return err('E2_PRECONDITION_MISSING', { thm: def.zhName, missing: `前提命题「${premiseId}」尚未确立（灰）` });
  // ② 参数（判定型定理也可带参，如 finite_cover 的 I/Iₙ）
  const env: Record<string, Sort> = Object.fromEntries(Object.values(st.vars).map((v) => [v.name, v.sort]));
  const subs: Subs = {};
  for (let i = 0; i < def.argSpecs.length; i++) {
    const spec = def.argSpecs[i]!;
    const tv = parseTerm(argTexts[i] ?? spec.label, env);
    if (!tv.ok) return err('E2_FN_ARG_BAD', { thm: def.zhName, reason: tv.reason });
    const got = inferSortV2(st, {}, tv.value) ?? spec.sorts[0]!;
    subs[spec.label] = { text: termKey(tv.value), sort: got };
  }
  const facts = establishedFacts(st).map((f) => ({ ...f, stmt: canonQuant(f.stmt) }));
  facts.push({ propId: premiseId, stmt: canonQuant(assertedForm(pp)) });
  facts.push({ propId: conclusionId, stmt: canonQuant(assertedForm(cp)) });
  const tryOnce = (premiseTpl: Stmt, conclusionTpl: Stmt): HandlerResult | null => {
    if (matchEstablished(canonQuant(premiseTpl), facts, st) === null) {
      return err('E2_PRECONDITION_MISSING', { thm: def.zhName, missing: '前提侧命题与定理条件不一致' });
    }
    if (matchEstablished(canonQuant(conclusionTpl), facts, st) === null) {
      return err('E2_PRECONDITION_MISSING', { thm: def.zhName, missing: '结论侧命题与定理结论不一致' });
    }
    // 输出继承条件命题颜色（裁决一.3）+ 记边
    const color = inheritedColor([pp.color]);
    let out = setColor(st, conclusionId, color);
    out = recordEdge(out, { premises: [premiseId], conclusion: conclusionId });
    return { state: out, feedback: [fb.ok('OK_STEP', `「${def.zhName}」成立：${premiseId} ⟹ ${conclusionId}，「${conclusionId}」染为 ${color}。`)], ok: true };
  };
  const fwd = tryOnce(judged.premise(subs), judged.conclusion(subs));
  if (fwd !== null && fwd.ok) return fwd;
  if (judged.bidirectional === true) {
    const rev = tryOnce(judged.conclusion(subs), judged.premise(subs));
    if (rev !== null && rev.ok) return rev;
  }
  return fwd ?? err('E2_PRECONDITION_MISSING', { thm: def.zhName, missing: '前提/结论均不匹配' });
}
```

**`theorems.ts` 第二组条目（追加进 `THEOREM_FNS` 字面量）：**

```ts
  wei: {
    id: 'wei', zhName: 'Weierstrass定理', outSort: 'Seq',
    argSpecs: [{ label: 'aₙ', sorts: ['Seq'] }],
    conditions: (s) => [tpl('∃ℝ M, ∃ℝ m, ∀ℕ n, m≤{aₙ} ∩ {aₙ}≤M', s)],
    outputs: (s) => ({
      varSort: 'Seq',
      props: [{ key: 'r', formula: tpl('∃ℝ L, lim({out})=L', s) }],
    }),
  },
  comp: {
    id: 'comp', zhName: '实数完备性定理', outSort: 'Real',
    argSpecs: [{ label: 'A', sorts: ['RSet'] }, { label: 'B', sorts: ['RSet'] }],
    conditions: (s) => [
      tpl('∀ℝ x, ∀ℝ y, x∈{A} ∩ y∈{B} ⟶ x≤y', s),
      tpl('∃ℝ x, x∈{A}', s),
      tpl('∃ℝ y, y∈{B}', s),
    ],
    outputs: (s) => ({
      varSort: 'Real',
      props: [{ key: 'r', formula: tpl('∀ℝ x, ∀ℝ y, x∈{A} ∩ y∈{B} ⟶ x≤{out} ∩ {out}≤y', s) }],
    }),
  },
  select: {
    id: 'select', zhName: '选择公理', outSort: 'Real',
    argSpecs: [{ label: 'I', sorts: ['RSet', 'Intv', 'IntvOpen', 'IntvClosed'] }],
    conditions: (s) => [tpl('card({I})>0', s)],        // 5.1.3 条件；card 走注意语句黄通道声明
    outputs: (s) => ({ varSort: 'Real', props: [{ key: 'r', formula: tpl('{out}∈{I}', s) }] }),
  },
  // 族并 ∪ₙ₌₁^N 的语法增强推迟到 UI 计划；5.1.11 以谓词 covered（有限子覆盖）/coveredAll（无穷覆盖）承载
  finite_cover: {
    id: 'finite_cover', zhName: '有限覆盖定理', outSort: null,
    argSpecs: [{ label: 'I', sorts: ['Intv', 'IntvClosed'] }, { label: 'Iₙ', sorts: ['IntvSeqOpen', 'IntvSeq'] }],
    judged: {
      conclusion: (s) => tpl('covered({I},{Iₙ})', s),
      premise: (s) => tpl('coveredAll({I},{Iₙ})', s),
    },
  },
  cauchy: {
    id: 'cauchy', zhName: 'Cauchy收敛准则', outSort: null,
    argSpecs: [{ label: 'aₙ', sorts: ['Seq'] }],
    judged: {
      premise: (s) => tpl('∀ℝ ε>0, ∃ℕ N, ∀ℕ n, ∀ℕ m, n>N ∩ m>N ⟶ abs({aₙ}-{aₘ})<ε', s),
      conclusion: (s) => tpl('∃ℝ a, lim({aₙ})=a', s),
      bidirectional: true,
    },
  },
```

- [ ] **Step 4: 运行确认通过**

Run: `pnpm --filter @proof/core exec vitest run test/v2/theoremfn.test.ts`
Expected: PASS（全部用例绿）。

- [ ] **Step 5: 全量回归 + 提交**

Run: `pnpm --filter @proof/core test`（全绿）

```bash
git add packages/proof-core/src/v2/theoremfn.ts packages/proof-core/src/v2/theorems.ts packages/proof-core/src/v2/messages.ts packages/proof-core/test/v2/theoremfn.test.ts
git commit -m "feat(core): v2 定理函数四关卡处理器与注册表第二组

Co-Authored-By: Claude Code <noreply@anthropic.com>"
```

---

### Task 13: 证毕处理器

**Files:**
- Create: `packages/proof-core/src/v2/qed.ts`
- Modify: `packages/proof-core/src/v2/messages.ts`（追加 `E7_QED_CONDITION_MISSING / E7_QED_CONCLUSION_MISSING / OK_PROVED`）
- Test: `packages/proof-core/test/v2/qed.test.ts`

**Interfaces:**
- Produces: `applyQed(st): HandlerResult`——条件关（每组条件存在绿色成员；无条件题跳过）→ 结论关（结论等价组存在绿色成员）→ `OK_PROVED`（success）。匹配一律 `alphaEqualSym(断言闭包, 组员)`。

- [ ] **Step 1: 写失败测试**

```ts
import { describe, it, expect } from 'vitest';
import { gt, vr, num } from '../../src/statement';
import { mkLedger } from './helpers';
import { applyDecl } from '../../src/v2/decl';
import { applyQed } from '../../src/v2/qed';
import { setColor } from '../../src/v2/ledger';

const cfg = {
  conditionGroups: [[gt(vr('x', 'Real'), num('0'))]],
  conclusionGroups: [[gt(vr('y', 'Real'), num('1'))]],
  allowedTheoremFns: [],
};

it('条件与结论齐绿 → OK_PROVED', () => {
  let st = mkLedger(cfg);
  st = applyDecl(st, 'C', [], gt(vr('x', 'Real'), num('0'))).state ?? st;
  st = applyDecl(st, 'K', [], gt(vr('y', 'Real'), num('1'))).state ?? st;
  st = setColor(st, 'C', 'green');
  st = setColor(st, 'K', 'green');
  const r = applyQed(st);
  expect(r.ok).toBe(true);
  expect(r.feedback[0]!.code).toBe('OK_PROVED');
});

it('条件缺失 → E7_QED_CONDITION_MISSING', () => {
  let st = mkLedger(cfg);
  st = applyDecl(st, 'K', [], gt(vr('y', 'Real'), num('1'))).state ?? st;
  st = setColor(st, 'K', 'green');
  const r = applyQed(st);
  expect(r.ok).toBe(false);
  expect(r.feedback[0]!.code).toBe('E7_QED_CONDITION_MISSING');
});

it('结论缺失 → E7_QED_CONCLUSION_MISSING', () => {
  let st = mkLedger(cfg);
  st = applyDecl(st, 'C', [], gt(vr('x', 'Real'), num('0'))).state ?? st;
  st = setColor(st, 'C', 'green');
  const r = applyQed(st);
  expect(r.ok).toBe(false);
  expect(r.feedback[0]!.code).toBe('E7_QED_CONCLUSION_MISSING');
});

it('无条件题（空 conditionGroups）跳过条件关', () => {
  let st = mkLedger({ conditionGroups: [], conclusionGroups: cfg.conclusionGroups, allowedTheoremFns: [] });
  st = applyDecl(st, 'K', [], gt(vr('y', 'Real'), num('1'))).state ?? st;
  st = setColor(st, 'K', 'green');
  expect(applyQed(st).ok).toBe(true);
});
```

- [ ] **Step 2: 运行确认失败**

Run: `pnpm --filter @proof/core exec vitest run test/v2/qed.test.ts`
Expected: FAIL。

- [ ] **Step 3: 实现 `src/v2/qed.ts`**

```ts
// 证毕（spec §6.8）：条件关 → 结论关
import { fb } from '../feedback';
import { v2Msg } from './messages';
import type { LedgerState } from './types';
import type { Sort } from '../types';
import { assertedForm } from './types';
import { alphaEqualSym } from '../matcher';
import type { HandlerResult } from './decl';

function err(code: string, vars: Record<string, string>): HandlerResult {
  return { state: null, feedback: [fb.error(code as never, v2Msg(code, vars))], ok: false };
}

export function applyQed(st: LedgerState): HandlerResult {
  const greens = Object.values(st.props).filter((p) => p.color === 'green').map((p) => assertedForm(p));
  // 条件关
  for (let i = 0; i < st.cfg.conditionGroups.length; i++) {
    const group = st.cfg.conditionGroups[i]!;
    const hit = group.some((m) => greens.some((g) => alphaEqualSym(g, m)));
    if (!hit) return err('E7_QED_CONDITION_MISSING', { group: String(i + 1) });
  }
  // 结论关
  const conclHit = st.cfg.conclusionGroups.some((group) =>
    group.some((m) => greens.some((g) => alphaEqualSym(g, m))),
  );
  if (!conclHit) return err('E7_QED_CONCLUSION_MISSING', {});
  return { state: st, feedback: [fb.ok('OK_PROVED' as never, v2Msg('OK_PROVED', {}))], ok: true };
}
```

`messages.ts` 追加：

```ts
E7_QED_CONDITION_MISSING: '尚不能证毕：第 {group} 组题目条件还没有被「依题意」确立为绿。',
E7_QED_CONCLUSION_MISSING: '尚不能证毕：还没有任何与题目结论等价的命题被证明为绿。',
OK_PROVED: '证明完成！题目条件与结论均已确立。',
```

- [ ] **Step 4: 运行确认通过**

Run: `pnpm --filter @proof/core exec vitest run test/v2/qed.test.ts`
Expected: PASS。

- [ ] **Step 5: 全量回归 + 提交**

Run: `pnpm --filter @proof/core test`（全绿）

```bash
git add packages/proof-core/src/v2/qed.ts packages/proof-core/src/v2/messages.ts packages/proof-core/test/v2/qed.test.ts
git commit -m "feat(core): v2 证毕审计（条件关/结论关）

Co-Authored-By: Claude Code <noreply@anthropic.com>"
```

---

### Task 14: 引擎总装 + 走查例 1 集成测试 + v2 导出

**Files:**
- Create: `packages/proof-core/src/v2/engine.ts`、`packages/proof-core/src/v2/index.ts`
- Test: `packages/proof-core/test/v2/walkthrough.test.ts`

**Interfaces:**
- Consumes: 全部前置任务。
- Produces:
  - `createLedgerChecker(auditor: SemanticAuditor): { step(st: LedgerState, step: LedgerStep): LedgerCheckResult }`，`LedgerCheckResult = { state: LedgerState | null; feedback: Feedback[]; ok: boolean; usedPropIds?: string[] }`——dispatch 十种步骤；文本解析失败 → `E0_PARSE_ERROR`
  - `packages/proof-core/src/index.ts` 追加一行 `export * from './v2';`（保持 v1 导出不变）

- [ ] **Step 1: 写失败测试（走查例 1 全程，规格 §10 表格逐行对应）**

```ts
import { describe, it, expect } from 'vitest';
import { ex, fa, ge, le, gt, vr, num, bin } from '../../src/statement';
import { parseFormula } from '../../src/v2/parse';
import { initLedger } from '../../src/v2/types';
import type { LedgerState, LedgerStep } from '../../src/v2/types';
import { createLedgerChecker } from '../../src/v2/engine';
import { tableAuditor } from '../../src/v2/auditor';
import { stmtKey } from '../../src/v2/auditor';

const P = (text: string) => {
  const r = parseFormula(text, { x0: 'Real', s: 'Real', m: 'Nat', ℕ: 'RSet' });
  if (!r.ok) throw new Error(text + ': ' + r.reason);
  return r.value.formula;
};

function aud() {
  // 键 = 判断语句交给 auditor 的**原始断言闭包**（formal→∀、new→∃；未经 canonQuant）
  const m1 = ex('m', 'Nat', gt(vr('m', 'Nat'), bin('minus', vr('s', 'Real'), num('1'))));
  const j1 = ex('m', 'Nat', gt(bin('plus', vr('m', 'Nat'), num('1')), vr('s', 'Real')));
  const S = ex('x0', 'Real', fa('n', 'Nat', ge(vr('x0', 'Real'), vr('n', 'Nat'))));
  const U = fa('t', 'Nat', le(vr('t', 'Nat'), vr('x0', 'Real')));
  const J1 = ex('m', 'Nat', gt(bin('plus', vr('m', 'Nat'), num('1')), vr('s', 'Real')));
  const J2 = ex('m', 'Nat', ge(vr('x0', 'Real'), bin('plus', vr('m', 'Nat'), num('1'))));
  const J3 = gt(vr('x0', 'Real'), vr('s', 'Real'));
  return tableAuditor({
    [`${stmtKey(S)} ⟹ ${stmtKey(U)}`]: 'holds',                     // 步骤 6 的 CAD 兜底（结构通道若先命中则不经过）
    [`${stmtKey(m1)} ⟹ ${stmtKey(j1)}`]: 'holds',                   // 步骤 10：m>s-1 ⟹ m+1>s
    [`${stmtKey(J2)} ∩ ${stmtKey(J1)} ⟹ ${stmtKey(J3)}`]: 'holds',  // 步骤 12：线性传递
  });
}

// 走查例 1（spec §10 表）：逐步执行并断言
it('走查例 1：用确界原理证明阿基米德性质（账本级全程）', () => {
  const checker = createLedgerChecker(aud());
  let st: LedgerState = initLedger({
    conditionGroups: [],
    conclusionGroups: [[P('∀ℝ x, ∃ℕ n, x<n')]],
    allowedTheoremFns: ['sup'],
  });
  const run = (step: LedgerStep): LedgerState => {
    const r = checker.step(st, step);
    if (!r.ok) throw new Error(`步骤失败：${step.kind} ${JSON.stringify(r.feedback)}`);
    st = r.state!;
    return st;
  };
  // 1. 结论命题 T（灰）
  run({ kind: 'decl', text: 'lem T = (ℝ x) ∃ℕ n, x<n' });
  expect(st.props['T']!.color).toBe('gray');
  // 2. 反设命题 S（含 *x0）
  run({ kind: 'decl', text: 'lem S = (ℝ *x0) ∀ℕ n, x0≥n' });
  // 3. 翻译-反证 → S 蓝、x0 激活
  run({ kind: 'refute', target: 'T', negate: 'S' });
  expect(st.props['S']!.color).toBe('blue');
  expect(st.vars['x0']!.active).toBe(true);
  // 4. 注意语句 N1：1∈ℕ（黄）
  run({ kind: 'decl', text: 'lem N1 = 1∈ℕ' });
  run({ kind: 'notice', prop: 'N1' });
  expect(st.props['N1']!.color).toBe('yellow');
  // 5-6. U（M 绑定 x0）与 S⟹U（结构：改名+对称）
  run({ kind: 'decl', text: 'lem U = (ℝ *M=x0) ∀ℕ t, t≤M' });
  run({ kind: 'judge', premises: ['S'], conclusion: 'U' });
  expect(st.props['U']!.color).toBe('blue');
  // 7. 确界原理函数：s.p/s.r 继承 U 蓝
  run({ kind: 'theoremFn', fn: 'sup', args: ['set ℕ'], outVar: 's', premises: ['U', 'N1'] });
  expect(st.vars['s']!.active).toBe(true);
  expect(st.props['s.p']!.color).toBe('blue');
  // 8-9. M1 与 s.r ⟹ M1（全称消去 b:=1 + 存在消去一致——结构通道）
  run({ kind: 'decl', text: 'lem M1 = (ℕ *m) m>s-1' });
  run({ kind: 'judge', premises: ['s.r'], conclusion: 'M1' });
  expect(st.props['M1']!.color).toBe('blue');
  expect(st.vars['m']!.active).toBe(true);
  // 10. J1=(m+1>s)：CAD（TableAuditor 命中）
  run({ kind: 'decl', text: 'lem J1 = (ℕ *m) m+1>s' });
  run({ kind: 'judge', premises: ['M1'], conclusion: 'J1' });
  expect(st.props['J1']!.color).toBe('blue');
  // 11. J2=(x0≥m+1)：结构（U 全称消去于 m+1）
  run({ kind: 'decl', text: 'lem J2 = (ℕ *m) x0≥m+1' });
  run({ kind: 'judge', premises: ['U'], conclusion: 'J2' });
  expect(st.props['J2']!.color).toBe('blue');
  // 12. J3=(x0>s)：CAD（TableAuditor 命中）
  run({ kind: 'decl', text: 'lem J3 = x0>s' });
  run({ kind: 'judge', premises: ['J2', 'J1'], conclusion: 'J3' });
  expect(st.props['J3']!.color).toBe('blue');
  // 13. J4=(s≤x0)：sup_least（结构）
  run({ kind: 'decl', text: 'lem J4 = s≤x0' });
  run({ kind: 'judge', premises: ['s.p', 'U'], conclusion: 'J4' });
  expect(st.props['J4']!.color).toBe('blue');
  // 14. 矛盾语句：J3 与 J4 → T 绿，分枝回滚
  run({ kind: 'contradiction', left: 'J3', right: 'J4', qed: 'T' });
  expect(st.props['T']!.color).toBe('green');
  expect(st.props['S']).toBeUndefined();
  expect(st.props['J3']).toBeUndefined();
  // 15. 证毕
  const r = checker.step(st, { kind: 'qed' });
  expect(r.ok).toBe(true);
  expect(r.feedback[0]!.code).toBe('OK_PROVED');
});
```

**实现前先核对三个结构匹配点（若测试红，先查这三处）**：
- 步骤 6 `S⟹U`：U 的公式经绑定代入后为 `∀ℕ t, t≤x0`，S 的断言闭包为 `∃x0 ∀ℕ n, x0≥n`——匹配走 matchEstablished 的规则 6（把 S 作为前提事实，其 ∃x0 体对目标不是直接形状）**若不中**，fallback 是 CAD 键——在 TableAuditor 里补一条 `S ⟹ U` 的 holds 键即可，不要为此改匹配器。
- 步骤 9：`s.r` 断言闭包 `∀ℝ b>0, ∃ℝ t, t∈ℕ ∩ t>s-b`，目标是 `∃m(m>s-1)`——规则 6 于 `b:=1` + 规则 7（∃t 引入，t:=m）应命中；若规则 7 的候选池缺 `m`（目标子项里没有 m——m 是**见证变量**），需把规则 8 的触发前移：facts 里 `∃m(m>s-1)`（M1 自身作为前提）激活 m……此处正确路径是：目标 ∃m 的体 `m>s-1` 与前提 M1 的 ∃ 体一致（α 改名）→ **规则 1 直接命中**（∃t 与 ∃m 改名一致），无需规则 8。核对 matchEstablished 规则 1 对 ∃ 体的改名匹配（matcher 的 alphaStmt 已支持量词改名）。
- 步骤 13：确认 Task 7 的 judge 里挂了 `supLeastMatch` fallback（`matchEstablished(...) ?? supLeastMatch(target, facts)`）。

- [ ] **Step 2: 运行确认失败**

Run: `pnpm --filter @proof/core exec vitest run test/v2/walkthrough.test.ts`
Expected: FAIL（engine 不存在）。

- [ ] **Step 3: 实现 `src/v2/engine.ts`**

```ts
// v2 引擎总装：十种步骤的解析与分发（spec §6）
import type { Feedback } from '../feedback';
import { fb } from '../feedback';
import type { LedgerState, LedgerStep } from './types';
import type { Sort } from '../types';
import {
  parseDeclStep, parseConstructStep, parseRefuteStep, parseContradictionStep, parseNoticeStep, parseTheoremFnStep,
} from './statements';
import { THEOREM_FNS, THEOREM_ZH } from './theorems';
import { applyDecl, applyConstruct, type HandlerResult } from './decl';
import { judge } from './judge';
import { applyTranslate, applyRefute } from './refute';
import { applyContradiction, applyAbort } from './contradiction';
import { applyNotice } from './notice';
import { applyTheoremFn, applyJudgedFn } from './theoremfn';
import { applyQed } from './qed';
import type { SemanticAuditor } from './auditor';

export interface LedgerCheckResult {
  state: LedgerState | null;
  feedback: Feedback[];
  ok: boolean;
  usedPropIds?: string[];
}

export function createLedgerChecker(auditor: SemanticAuditor): {
  step(st: LedgerState, step: LedgerStep): LedgerCheckResult;
} {
  const parseFail = (reason: string): LedgerCheckResult =>
    ({ state: null, feedback: [fb.error('E0_PARSE_ERROR', reason)], ok: false });
  const envOfState = (w: LedgerState): Record<string, Sort> =>
    Object.fromEntries(Object.values(w.vars).map((v) => [v.name, v.sort]));
  const wrap = (r: HandlerResult): LedgerCheckResult => ({ ...r, usedPropIds: undefined });

  return {
    step(st: LedgerState, step: LedgerStep): LedgerCheckResult {
      switch (step.kind) {
        case 'decl': {
          const d = parseDeclStep(step.text, envOfState(st));
          if (!d.ok) return parseFail(d.reason);
          return wrap(applyDecl(st, d.value.name, d.value.params, d.value.formula));
        }
        case 'construct': {
          const c = parseConstructStep(step.text);
          if (!c.ok) return parseFail(c.reason);
          return wrap(applyConstruct(st, c.value.decl, c.value.init, c.value.cond));
        }
        case 'judge': {
          const r = judge(st, auditor, step.premises, step.conclusion);
          return r;
        }
        case 'translate':
          return applyTranslate(st, auditor, step.conclusion);
        case 'refute': {
          const r = applyRefute(st, auditor, step.target, step.negate, step.inlineDecl, envOfState(st));
          return r;
        }
        case 'contradiction': {
          const c = parseContradictionStep(`(${step.left})与(${step.right})矛盾，故(${step.qed})成立`);
          if (!c.ok) return parseFail(c.reason);
          return wrap(applyContradiction(st, c.value.left, c.value.right, c.value.qed));
        }
        case 'notice': {
          return wrap(applyNotice(st, auditor, step.prop));
        }
        case 'theoremFn': {
          // 判定型判定：fn 在 THEOREM_FNS 中 outSort === null → applyJudgedFn；
          // 结构化步骤直接带 premises/conclusion 字段即可（见 LedgerStep 定义）
          const r = isJudged(step) === true
            ? applyJudgedFn(st, auditor, step.fn, step.conclusion ?? '', step.premises[0] ?? '', step.args)
            : applyTheoremFn(st, auditor, step.fn, step.args, step.outVar, step.premises);
          return wrap(r);
        }
        case 'qed': return wrap(applyQed(st));
        case 'abortRefutation': return wrap(applyAbort(st));
      }
    },
  };
}

function isJudged(step: Extract<LedgerStep, { kind: 'theoremFn' }>): boolean {
  // 由 registry 决定：outSort === null 即判定型
  const def = THEOREM_FNS[THEOREM_ZH[step.fn] ?? step.fn];
  return def !== undefined && def.outSort === null;
}
```

- [ ] **Step 4: 创建 `src/v2/index.ts` 并挂到包导出**

```ts
// v2 公共导出
export * from './types';
export * from './ledger';
export * from './parse';
export * from './statements';
export * from './builders';
export * from './audit';
export * from './auditor';
export * from './judge';
export * from './decl';
export * from './refute';
export * from './contradiction';
export * from './notice';
export * from './theorems';
export * from './theoremfn';
export * from './qed';
export * from './engine';
export * from './messages';
```

`src/index.ts` 末尾追加：`export * from './v2';`

- [ ] **Step 5: 运行确认通过**

Run: `pnpm --filter @proof/core exec vitest run test/v2/walkthrough.test.ts`
Expected: PASS。

- [ ] **Step 6: 全量回归 + 提交**

Run: `pnpm --filter @proof/core test && pnpm -r test`
Expected: 全绿（含 e2e 不受影响——v2 未接入应用层）。

```bash
git add packages/proof-core/src/v2/ packages/proof-core/src/index.ts packages/proof-core/test/v2/walkthrough.test.ts
git commit -m "feat(core): v2 引擎总装与走查例1全程集成测试（账本级）

Co-Authored-By: Claude Code <noreply@anthropic.com>"
```

---

## 交付说明（计划执行完成后写给用户）

1. 本计划交付的是**账本级引擎**：走查例 1 全程通过（CAD 用 TableAuditor 夹具），例 2 与真 Z3 在 CAD 计划中实现后回填同构集成测试。
2. 与规格的两处已记录实现决定：注意语句"逐支升绿"在整命题颜色模型下落地为"全部支成立才升绿"（Task 11）；定理函数多条件命题的继承色取条件命题优先级最高色（Task 12）——试运行后如需调整，改动点分别只在 `notice.ts` 与 `theoremfn.ts`。
3. 后续计划：②CAD 通道（Z3 实现 `SemanticAuditor`，含 ℕ/ℤ 线性扩展、超时、缓存、反例、部分判定）→ ③服务端 + 三栏 UI + 软键盘 + 3 道占位题 + e2e（走查例 1/例 2 作端到端验收）。
