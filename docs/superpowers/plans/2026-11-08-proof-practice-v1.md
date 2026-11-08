# 数学分析证明反馈工具 v1（实数理论章）实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 构建中文的数学分析证明练习反馈工具：学生逐句构建证明，规则引擎即时返回教学化反馈；v1 覆盖「实数理论」一章 11 道题。

**Architecture:** pnpm monorepo。核心是 `@proof/core`（无状态规则引擎，纯函数 `(state, step) → (state', feedback[])`）与 `@proof/curriculum-real`（章节知识库：谓词/公理/定理/题目数据）。`apps/server`（Fastify）同源托管静态前端与 `/api/*`；`apps/web`（Vite+React+KaTeX）实现三栏编辑界面。检查器以 `ProofChecker` 接口暴露，为将来 Lean/LLM 后端预留扩展点。

**Tech Stack:** TypeScript(strict)、pnpm workspace、vitest、Fastify、React 18 + Vite、KaTeX、zod、Playwright（仅一条冒烟 e2e）。v1 不引入 Lean/Mathlib/LLM。

**Spec:** `docs/superpowers/specs/2026-11-08-proof-practice-design.md`（实现时须与 spec 一并阅读）

## Global Constraints

- Node ≥ 22，pnpm ≥ 9；TypeScript `strict: true`（继承根 `tsconfig.base.json`）。
- 所有面向用户的文案（句式、反馈消息、UI）一律简体中文；代码标识符用英文。
- `@proof/core` 引擎是**纯函数库**：无 IO、无随机、无全局可变状态。
- v1 禁止引入：Lean/Mathlib、任何 LLM SDK、数据库。
- 包名：`@proof/core`、`@proof/curriculum-real`；应用目录 `apps/web`、`apps/server`。
- 提交信息用 conventional commits（feat/test/docs/chore/refactor），结尾加
  `Co-Authored-By: Claude Code <noreply@anthropic.com>`。
- 运行单测统一用 `pnpm --filter <pkg> test`；全部测试 `pnpm -r test`。
- E4 边界：引擎不对槽位内算术内容做数值推理；凡经由 `note_calc` 等模板产生的断言必须带 `unverified: true`，UI 必须显示「未验证」标记。
- TS 编译策略：包之间直接以 TS 源码互引（`main: src/index.ts`），server 用 `tsx` 运行，web 由 Vite 编译；不设 composite tsc 工程。

## Review Focus

规格隐含但最容易咬到使用者的五类输入（每行已在归属任务中加测试钉住）：

1. **未知 templateId 提交** → 期望 `ok:false` + 明确错误反馈，绝不抛异常崩溃。（Task 7 测试钉住）
2. **槽位文本无法解析**（如 `ε/0<`）→ 期望 `E0_PARSE_ERROR` 定位到具体槽位、状态不推进。（Task 3 + Task 7 测试钉住）
3. **目标已完成后继续提交步骤** → 期望 `E3_ALREADY_COMPLETE`，不崩溃。（Task 7 测试钉住）
4. **重复引入同名变量** → E1 类反馈提示换名，不产生遮蔽。（Task 8 测试钉住）
5. **被篡改/与题目不符的 state 提交到 `/api/check`**（白名单外定理 id、非法结构）→ 400 且说明原因。（Task 18 测试钉住）

---

### Task 1: Monorepo 脚手架

**Files:**
- Create: `package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`, `.gitignore`
- Create: `packages/proof-core/package.json`, `packages/proof-core/tsconfig.json`, `packages/proof-core/src/index.ts`
- Create: `packages/curriculum-real/package.json`, `packages/curriculum-real/tsconfig.json`, `packages/curriculum-real/src/index.ts`

**Interfaces:**
- Produces: workspace 布局；后续任务在 `packages/proof-core` 内实现引擎、在 `packages/curriculum-real` 内实现知识库。

- [ ] **Step 1: 创建根配置**

`pnpm-workspace.yaml`:
```yaml
packages:
  - "packages/*"
  - "apps/*"
```

根 `package.json`:
```json
{
  "name": "proof-practice",
  "private": true,
  "scripts": { "test": "pnpm -r test", "build": "pnpm -r build" },
  "devDependencies": { "typescript": "^5.6.0", "tsx": "^4.19.0" }
}
```

`tsconfig.base.json`:
```json
{
  "compilerOptions": {
    "target": "ES2022", "module": "ESNext", "moduleResolution": "Bundler",
    "strict": true, "skipLibCheck": true, "esModuleInterop": true,
    "forceConsistentCasingInFileNames": true, "noUncheckedIndexedAccess": true
  }
}
```

`.gitignore`: `node_modules/`, `dist/`, `.lake/`, `*.tsbuildinfo`

`packages/proof-core/package.json`:
```json
{
  "name": "@proof/core", "version": "0.1.0", "type": "module",
  "main": "src/index.ts",
  "scripts": { "test": "vitest run" },
  "devDependencies": { "vitest": "^2.1.0", "typescript": "^5.6.0" }
}
```

`packages/proof-core/tsconfig.json`: `{ "extends": "../../tsconfig.base.json", "include": ["src", "test"] }`；`src/index.ts` 暂为 `export {};`
`packages/curriculum-real/package.json` 同构（name 为 `@proof/curriculum-real`，并加依赖 `"@proof/core": "workspace:*"`）。

- [ ] **Step 2: 安装并验证**

Run: `pnpm install && pnpm -r exec tsc --noEmit`
Expected: 无错误。

- [ ] **Step 3: Commit**

```bash
git add -A && git commit -m "chore: pnpm monorepo 脚手架（proof-core/curriculum-real）"
```

---

### Task 2: proof-core 类型与陈述构造器（types.ts / statement.ts）

**Files:**
- Create: `packages/proof-core/src/types.ts`, `packages/proof-core/src/statement.ts`
- Modify: `packages/proof-core/src/index.ts`
- Test: `packages/proof-core/test/types.test.ts`

**Interfaces:**
- Produces（后续所有任务依赖）:
  - `type Sort = 'Real'|'Nat'|'Seq'|'RSet'|'IntSeq'|'Cover'`
  - `type Term = {kind:'var',name:string,sort:Sort} | {kind:'num',value:string} | {kind:'const',name:string,sort:'RSet'} | {kind:'abs',inner:Term} | {kind:'binop',op:'plus'|'minus'|'times'|'div',left:Term,right:Term} | {kind:'rangeOf',seq:Term} | {kind:'interval',lo:Term,hi:Term} | {kind:'apply',f:Term,arg:Term} | {kind:'setComp',v:{name:string,sort:Sort},body:Stmt}`
  - `type Stmt = {kind:'atom',pred:string,args:Term[]} | {kind:'and'|'or',parts:Stmt[]} | {kind:'implies',antecedent:Stmt,consequent:Stmt} | {kind:'not',inner:Stmt} | {kind:'forall'|'exists',var:string,sort:Sort,body:Stmt}`
  - 构造器：`num(v)` `vr(name,sort)` `cst(name)` `abs(t)` `bin(op,l,r)` `rng(seq)` `itv(lo,hi)` `ap(f,arg)` `setC(v,sort,body)` `atom(pred,...args)` `andS(...parts)` `orS(...parts)` `imp(a,c)` `notS(s)` `fa(v,sort,body)` `ex(v,sort,body)`
  - 内建关系谓词 id：`'lt'|'le'|'gt'|'ge'|'eq'|'ne'`（二元，语义见 Task 6 消息表）
  - `const BUILTIN_PREDS = new Set(['lt','le','gt','ge','eq','ne'])`

- [ ] **Step 1: 写失败测试** `test/types.test.ts`

```ts
import { describe, it, expect } from 'vitest';
import { atom, andS, fa, vr, num, lt, ge } from '../src/statement';
import { BUILTIN_PREDS } from '../src/types';

describe('陈述构造器', () => {
  it('构造 ε>0', () => {
    expect(lt(num('0'), vr('ε', 'Real'))).toEqual({ kind: 'atom', pred: 'lt', args: [{ kind: 'num', value: '0' }, { kind: 'var', name: 'ε', sort: 'Real' }] });
  });
  it('构造 ∀n:Nat, n≥N → 收敛式骨架', () => {
    const s = fa('n', 'Nat', atom('implies_dummy', ge(vr('n','Nat'), vr('N','Real'))));
    expect(s.kind).toBe('forall');
    expect(BUILTIN_PREDS.has('ge')).toBe(true);
  });
  it('andS 单参数退化', () => expect(andS(atom('p'))).toEqual({ kind: 'atom', pred: 'p', args: [] }));
});
```

注：测试里同时导出便捷谓词 `lt(a,b)` `le` `gt` `ge` `eqS` `neS`（见 Step 3）。

- [ ] **Step 2: 运行确认失败**

Run: `pnpm --filter @proof/core test`
Expected: FAIL（模块不存在）。

- [ ] **Step 3: 实现 types.ts 与 statement.ts**

`src/types.ts` 按上面 Interfaces 逐字定义全部类型与 `BUILTIN_PREDS`。`src/statement.ts` 实现全部构造器，并加内建关系便捷函数：

```ts
export const lt = (a: Term, b: Term): Stmt => atom('lt', a, b);
export const le = (a: Term, b: Term): Stmt => atom('le', a, b);
export const gt = (a: Term, b: Term): Stmt => atom('gt', a, b);
export const ge = (a: Term, b: Term): Stmt => atom('ge', a, b);
export const eqS = (a: Term, b: Term): Stmt => atom('eq', a, b);
export const neS = (a: Term, b: Term): Stmt => atom('ne', a, b);
```

`index.ts` 导出两者。

- [ ] **Step 4: 运行确认通过**

Run: `pnpm --filter @proof/core test` → PASS；`pnpm --filter @proof/core exec tsc --noEmit` 无错。

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat(core): 陈述 DSL 类型与构造器"
```

---

### Task 3: 微语法解析器（expr.ts）

学生槽位文本 → `Term`/`Stmt`。这是 E0 反馈的来源。

**Files:**
- Create: `packages/proof-core/src/expr.ts`
- Modify: `packages/proof-core/src/index.ts`
- Test: `packages/proof-core/test/expr.test.ts`

**Interfaces:**
- Consumes: Task 2 的 `Stmt/Term/Sort`。
- Produces:
  - `parseStmt(text: string, env: Record<string, Sort>): Stmt` — 解析整句陈述
  - `parseTerm(text: string, env: Record<string, Sort>): Term` — 解析单个项
  - `class ParseError extends Error { readonly pos: number }`
- 微语法（按优先级）：
  1. 量词前缀：`∀x:Real, 体` / `∃n:Nat, 体`（sort 用英文枚举值）
  2. 联结词：`且` `或` `→`，`非(...)` 或 `¬(...)`
  3. 谓词调用：`谓词名(项, 项, …)`（谓词名允许中文，如 `为上确界(s, A)`；内建关系也可用调用形式）
  4. 关系式：`项 < 项`，运算符 `< ≤ > ≥ = ≠`；`属于` 用调用形式 `∈(x, A)` 亦可写作中缀 `x ∈ A`
  5. 算术：`+ − * /`，括号；数字 `\d+(\.\d+)?` 或分数 `a/b`
  6. 项标识符：`/[\p{Script=Han}A-Za-zΑ-Ωα-ω][\p{Script=Han}\w₀-₉₊₋^{}]*​/u`（支持下标 `aₙ`、`a_{n+1}`、`aₙ₊₁`；`ℕ` 是常量）
  7. `|项|` 绝对值 → `{kind:'abs'}`；`Aₙ` 当 `A: IntSeq` 时 `Aₙ` 解析为 `ap(A, n)`？——否：`Aₙ` 整体是 `apply` 的**糖**，解析为 `{kind:'apply', f:vr('A','IntSeq'), arg:vr('n','Nat')}`（下标名去掉下标后作为索引变量名）
  8. 集合描述：`{x:Sort | 陈述}` → `{kind:'setComp', v:{name,sort}, body}`（E8 定义 A、E9 定义 {1/n} 需要）
- env 提供已引入变量的 sort；未知变量也解析成功（sort 记 `'Real'` 并在 `Term` 上加 `unresolvedName?: string`？——否：直接记 `sort:'Real'`，由模板检查阶段报 E1；解析器不负责变量存在性）。

- [ ] **Step 1: 写失败测试** `test/expr.test.ts`

```ts
import { describe, it, expect } from 'vitest';
import { parseStmt, parseTerm, ParseError } from '../src/expr';

const env = { a: 'Seq', ε: 'Real', s: 'Real', A: 'RSet', n: 'Nat', x: 'Real' } as const;

describe('parseStmt', () => {
  it('关系式 ε>0', () => {
    expect(parseStmt('ε > 0', env)).toEqual({ kind: 'atom', pred: 'lt', args: [{ kind: 'var', name: 'ε', sort: 'Real' }, { kind: 'num', value: '0' }] });
  });
  it('谓词调用 为上确界(s, A)', () => {
    expect(parseStmt('为上确界(s, A)', env).kind).toBe('atom');
  });
  it('中缀属于 x ∈ A', () => {
    expect(parseStmt('x ∈ A', env)).toEqual({ kind: 'atom', pred: 'contains', args: [{ kind: 'var', name: 'x', sort: 'Real' }, { kind: 'var', name: 'A', sort: 'RSet' }] });
  });
  it('量词 ∀n:Nat, aₙ ≤ s', () => {
    const s = parseStmt('∀n:Nat, aₙ ≤ s', env);
    expect(s).toMatchObject({ kind: 'forall', var: 'n', sort: 'Nat' });
  });
  it('联结词且/或/→/非', () => {
    expect(parseStmt('ε > 0 且 ε < 1', env).kind).toBe('and');
    expect(parseStmt('非(ε > 0)', env).kind).toBe('not');
    expect(parseStmt('ε > 0 → ε ≥ 0', env).kind).toBe('implies');
  });
  it('绝对值与算术 |aₙ−s|<ε', () => {
    expect(parseStmt('|aₙ−s| < ε', env)).toMatchObject({ kind: 'atom', pred: 'lt' });
  });
  it('ParseError 带位置', () => {
    expect(() => parseStmt('ε >', env)).toThrow(ParseError);
  });
});
describe('parseTerm', () => {
  it('分数与下标', () => {
    expect(parseTerm('1/2', env)).toEqual({ kind: 'binop', op: 'div', left: { kind: 'num', value: '1' }, right: { kind: 'num', value: '1' } });
    expect(parseTerm('aₙ₊₁', env).kind).toBe('apply');
  });
  it('ℕ 常量与取值集合 a 的取值集合', () => {
    expect(parseTerm('ℕ', env)).toEqual({ kind: 'const', name: 'ℕ', sort: 'RSet' });
    expect(parseTerm('a 的取值集合', env)).toMatchObject({ kind: 'rangeOf' });
  });
});
```

说明：`∈`/`>` 等内建关系在解析时映射到固定 pred id（`∈` → `'contains'`；`∈ℕ` 同理）。`aₙ₊₁` 解析为 `ap(vr('a','Seq'), bin('plus', vr('n','Nat'), num('1')))`。

- [ ] **Step 2: 运行确认失败** — `pnpm --filter @proof/core test` → FAIL。

- [ ] **Step 3: 实现 expr.ts**

递归下降：`parseStmt` = 量词? → 联结层(`或`) → `且` 层 → `→` 右结合 → 基本式(非/括号/谓词调用/关系式)；`parseTerm` = 加减层 → 乘除层 → 原子(数字/标识符/括号/|abs|/`…的取值集合` 后缀)。分词器按 Interfaces 第 6 条正则 + 运算符/标点单字符。实现要点：

- 关系运算符表：`<→lt ≤→le >→gt ≥→ge =→eq ≠→ne ∈→contains`；
- 下标展开：标识符尾部 `ₙ` / `_{expr}` / `ₙ₊₁` → `apply(基名, 索引项)`（`ₙ₊₁` → `n+1`，`ₖ₊₁` → `k+1`）；
- 全部节点带 `pos` 供 ParseError 定位（ParseError.pos = 出错字符偏移）。

- [ ] **Step 4: 运行确认通过** — `pnpm --filter @proof/core test` → PASS。

- [ ] **Step 5: Commit** — `git add -A && git commit -m "feat(core): 槽位微语法解析器"`

---

### Task 4: 陈述匹配器（matcher.ts）

**Files:**
- Create: `packages/proof-core/src/matcher.ts`
- Modify: `packages/proof-core/src/index.ts`
- Test: `packages/proof-core/test/matcher.test.ts`

**Interfaces:**
- Consumes: Task 2 类型。
- Produces:
  - `alphaEqual(a: Stmt, b: Stmt): boolean` — 绑定变量重命名等价（同名绑定器逐位对应即可，不做捕获避免问题：按绑定顺序位置对齐）；**额外规则：¬¬x ≡ x**（供 assume_not 双重否定使用，E11 依赖）
  - `substStmt(s: Stmt, m: Record<string, Term>): Stmt` — 量词体避让（遇到同名绑定器则遮蔽外层替换）
  - `conjuncts(s: Stmt): Stmt[]` — 展平顶层 `and`
  - `instancePremisesConclusion(th: TheoremLike, args: Term[]): { premises: Stmt[]; conclusion: Stmt }` — 把 `TheoremLike.argVars` 名替换为 args
  - `instantiateForall(st: Stmt, args: Term[]): Stmt` — 从左到右吃掉 st 顶层的 ∀ 绑定器并代入 args（供「引用定理后取具体实例」用）
  - `negationOf(s: Stmt): Stmt | null` — 内建关系否定：`lt↔ge le↔gt gt↔le ge↔lt eq↔ne`；`notS(x)→x`；其余 null
  - `type TheoremLike = { id: string; argVars: { name: string; sort: Sort }[]; premises: Stmt[]; conclusion: Stmt }`
  - `freeTermVars(t: Term): string[]`、`freeStmtVars(s: Stmt): string[]`（供模板检查 E1）

- [ ] **Step 1: 写失败测试** `test/matcher.test.ts`

```ts
import { describe, it, expect } from 'vitest';
import { alphaEqual, substStmt, conjuncts, negationOf } from '../src/matcher';
import { fa, gt, le, vr, num, atom, andS } from '../src/statement';

describe('alphaEqual', () => {
  it('绑定变量重命名等价', () => {
    const a = fa('n', 'Nat', le(vr('aₙ', 'Real'), vr('s', 'Real')));
    const b = fa('m', 'Nat', le(vr('aₘ', 'Real'), vr('s', 'Real')));
    // 注：aₙ/aₘ 的下标项是 apply(a,n)/apply(a,m)，由 parse 产生；此处直接用 atom 模拟
    expect(alphaEqual(a, fa('m', 'Nat', le(atom('le', [vr('x','Real')], vr('s','Real')))))).toBe(false);
  });
  it('交换律不视为等价', () => {
    expect(alphaEqual(gt(num('1'), num('2')), gt(num('2'), num('1')))).toBe(false);
  });
});
describe('substStmt', () => {
  it('量词遮蔽外层替换', () => {
    const s = fa('n', 'Nat', le(vr('aₙ', 'Real'), vr('L', 'Real')));
    expect(JSON.stringify(substStmt(s, { L: vr('s', 'Real') }))).toContain('"s"');
  });
});
describe('conjuncts', () => {
  it('展平 and', () => {
    expect(conjuncts(andS(atom('p'), atom('q'))).length).toBe(2);
    expect(conjuncts(atom('p')).length).toBe(1);
  });
});
describe('negationOf', () => {
  it('le ↔ gt', () => {
    expect(negationOf(le(vr('x','Real'), vr('y','Real')))).toEqual(gt(vr('x','Real'), vr('y','Real')));
    expect(negationOf(gt(vr('x','Real'), vr('y','Real')))).toEqual(le(vr('x','Real'), vr('y','Real')));
  });
});
```

- [ ] **Step 2: 运行确认失败** → FAIL。
- [ ] **Step 3: 实现 matcher.ts**（按 Interfaces；alphaEqual 对 `apply/setComp/rangeOf` 递归比较；`instancePremisesConclusion` 用 substStmt）。
- [ ] **Step 4: 运行确认通过** → PASS。
- [ ] **Step 5: Commit** — `git add -A && git commit -m "feat(core): 陈述匹配器"`

---

### Task 5: 证明状态与初始化（state.ts）

**Files:**
- Create: `packages/proof-core/src/state.ts`
- Modify: `packages/proof-core/src/index.ts`
- Test: `packages/proof-core/test/state.test.ts`

**Interfaces:**
- Produces:
  - `interface VarBinding { name: string; sort: Sort; kind: 'quantified' | 'assumed' | 'defined' | 'recursive'; definedAs?: Term; }`
  - `interface Fact { stmt: Stmt; unverified?: boolean; from: string }` — from 为产生它的 templateId 或 `'init'`
  - `interface Goal { stmt: Stmt; requiresCaseDecl?: Stmt }`
  - `interface ProofState { goals: Goal[]; vars: Record<string, VarBinding>; assumptions: Fact[]; assertions: Fact[]; marks: number[]; allowedTheoremIds: string[]; allowedTemplateIds: string[] }`
    - `marks[i]` 与 `goals[i]` 对齐：进入 `claim_stmt` 子目标时记录 `assertions.length`，该目标完成后截断并把结论并入父层（见 Task 9）。
  - `initState(cfg: ExerciseConfig): ProofState` — `goals=[{stmt:cfg.statement}]`，vars/assumptions/assertions 空，marks=`[0]`，白名单来自 cfg
  - `interface ExerciseConfig { id: string; title: string; statement: Stmt; whitelistTheoremIds: string[]; templateIds: string[] }`
  - `currentGoal(s: ProofState): Goal | null`、`allFacts(s: ProofState): Fact[]`（assumptions+assertions 合并，供前提检查）

- [ ] **Step 1: 写失败测试**

```ts
import { describe, it, expect } from 'vitest';
import { initState, currentGoal, allFacts } from '../src/state';
import { atom } from '../src/statement';

const cfg = { id: 'e0', title: '测试题', statement: atom('p'), whitelistTheoremIds: ['t1'], templateIds: ['take_any'] };
describe('initState', () => {
  it('初始状态', () => {
    const s = initState(cfg);
    expect(s.goals).toHaveLength(1);
    expect(currentGoal(s)?.stmt).toEqual(atom('p'));
    expect(s.marks).toEqual([0]);
    expect(s.allowedTheoremIds).toEqual(['t1']);
    expect(allFacts(s)).toEqual([]);
  });
});
```

- [ ] **Step 2: 确认失败** → FAIL。
- [ ] **Step 3: 实现 state.ts**（按 Interfaces；`marks` 与 goals 同步：任何 goals.push 必须同步 push `assertions.length`，任何 goals.pop 必须同步 pop——封装为 `pushGoal`/`popGoal` 导出）。
- [ ] **Step 4: 确认通过** → PASS。
- [ ] **Step 5: Commit** — `git add -A && git commit -m "feat(core): 证明状态与初始化"`

---

### Task 6: 反馈系统（feedback.ts + render.ts）

**Files:**
- Create: `packages/proof-core/src/feedback.ts`, `packages/proof-core/src/render.ts`
- Modify: `packages/proof-core/src/index.ts`
- Test: `packages/proof-core/test/feedback.test.ts`

**Interfaces:**
- Produces:
  - `type ErrorCode = 'E0_PARSE_ERROR' | 'E0_UNKNOWN_TEMPLATE' | 'E1_UNINTRODUCED_VAR' | 'E1_NOT_FORALL_GOAL' | 'E1_NOT_IMPLIES_GOAL' | 'E1_QUANTIFIER_ORDER' | 'E1_DUP_VAR' | 'E1_EXISTS_EXTRA' | 'E2_THEOREM_NOT_ALLOWED' | 'E2_PRECONDITION_MISSING' | 'E2_CLAIM_MISMATCH' | 'E3_CASE_DECL_MISSING' | 'E3_GOAL_MISMATCH' | 'E3_ALREADY_COMPLETE' | 'E3_NOT_EXHAUSTIVE' | 'E3_PREMATURE_QED' | 'E3_NOTHING_TO_CONCLUDE' | 'W_REDUNDANT' | 'E4_UNVERIFIED_CONTENT' | 'OK_STEP' | 'OK_GOAL_DISCHARGED' | 'OK_MILESTONE_COMPLETE'`
  - `interface Feedback { code: ErrorCode; severity: 'error' | 'warning' | 'info' | 'success'; message: string; slot?: string; hint?: string }`
  - `fb.error(code, message, opts?)` / `fb.warn(...)` / `fb.ok(code, message)` 快捷构造
  - `mkMsg(code: ErrorCode, vars: Record<string,string>): string` — 全局中文模板表（缺键回退 code）
  - `termToLatex(t: Term): string`、`stmtToZh(s: Stmt, preds: Record<string, {zhName: string}>): string` — 用于消息与前端展示；`stmtToZh` 把谓词替换为中文名、量词渲染为 `∀x:Real, …` 风格
- 消息表关键条目（Task 6 必须逐条实现）：
  - `E1_UNINTRODUCED_VAR`: `变量「{name}」尚未引入。请先用『取任意 / 假设 / 选择 / 记』引入它。`
  - `E1_NOT_FORALL_GOAL`: `当前目标是「{goal}」，不是全称命题，不能用『取任意』。`
  - `E1_DUP_VAR`: `变量「{name}」已存在，请换一个名字，避免遮蔽。`
  - `E2_THEOREM_NOT_ALLOWED`: `本题只允许使用：{allowed}。「{thm}」不在本题白名单中。`
  - `E2_PRECONDITION_MISSING`: `引用「{thm}」前需先确立前提：{missing}。可先用『我们断言』逐步证明它们。`
  - `E2_CLAIM_MISMATCH`: `『{given}』与「{thm}」的结论不符。该定理此处应给出：{expected}`
  - `E3_CASE_DECL_MISSING`: `分情况讨论后，须先声明『情况 ({expected})』再继续。`
  - `E3_GOAL_MISMATCH`: `『只需证』的内容应与当前目标「{goal}」一致（定义展开除外）。`
  - `E3_ALREADY_COMPLETE`: `证明已完成，没有待证目标。`
  - `E3_PREMATURE_QED`: `还有未完成的目标「{goal}」，不能『证毕』。`
  - `E0_PARSE_ERROR`: `无法解析槽位「{slot}」中的内容：{reason}`

- [ ] **Step 1: 写失败测试**（覆盖 mkMsg 缺键回退、stmtToZh 的量词/谓词中文渲染、termToLatex 的下标项）
- [ ] **Step 2: 确认失败** → FAIL。
- [ ] **Step 3: 实现 feedback.ts + render.ts**。
- [ ] **Step 4: 确认通过** → PASS。
- [ ] **Step 5: Commit** — `git add -A && git commit -m "feat(core): 反馈错误码、中文消息表与陈述渲染"`

---

### Task 7: 引擎主循环（engine.ts）

**Files:**
- Create: `packages/proof-core/src/engine.ts`
- Modify: `packages/proof-core/src/index.ts`
- Test: `packages/proof-core/test/engine.test.ts`

**Interfaces:**
- Consumes: Task 2–6 全部。
- Produces:
  - `interface TemplateContext { state: ProofState; chapter: ChapterDefs; exercise: ExerciseConfig }`
  - `interface ParsedSlots { [k: string]: Stmt | Term | string }` — 各模板自选解析并放入
  - `interface TemplateHandler { id: string; label: string; zhPattern: string; slotSpecs: { key: string; label: string; kind: 'stmt' | 'term' | 'ident' | 'sort' | 'expr' | 'thmId' }[]; check(ctx: TemplateContext, slots: Record<string, string>): { state?: ProofState; feedback: Feedback[] } }`
  - `interface ChapterDefs { templates: TemplateHandler[]; theorems: TheoremLike[]; predicates: Record<string, { zhName: string; argSorts: (Sort | '*')[]; definition?: Stmt }>; concepts?: { archTheoremId?: string; supTheoremId?: string; bwTheoremId?: string } }`
  - `interface ProofChecker { initState(cfg: ExerciseConfig): ProofState; check(state: ProofState, step: Step): CheckResult }`
  - `interface Step { templateId: string; slots: Record<string, string> }`
  - `interface CheckResult { state: ProofState | null; feedback: Feedback[]; ok: boolean }`
  - `createChecker(chapter: ChapterDefs): ProofChecker`
- `check` 分派逻辑（实现为纯函数）：
  1. 找不到 templateId → `ok:false` + `E0_UNKNOWN_TEMPLATE`（Review Focus #1）；
  2. `state.goals` 空 → `E3_ALREADY_COMPLETE`（Review Focus #3）；
  3. 模板不在 `state.allowedTemplateIds` → E0 反馈提示；
  4. 调用 `handler.check(ctx, slots)`；handler 抛异常也捕获为 E0 反馈（不崩溃）；
  5. `ok = feedback 中无 severity==='error'`；`state` 仅在 ok 时返回新状态。
- 里程碑：某次 check 后 `newState.goals.length === 0` → 追加 `OK_MILESTONE_COMPLETE`（「证明完成！」）。

- [ ] **Step 1: 写失败测试**（用一个最小假模板注入 ChapterDefs）

```ts
import { describe, it, expect } from 'vitest';
import { createChecker } from '../src/engine';
import { initState } from '../src/state';
import { atom } from '../src/statement';
import type { TemplateHandler, ChapterDefs } from '../src/engine';

const noop: TemplateHandler = {
  id: 'noop', label: '空步', zhPattern: '空步。', slotSpecs: [],
  check: (ctx) => {
    const g = ctx.state.goals;
    return { state: { ...ctx.state, goals: g.slice(0, -1), marks: ctx.state.marks.slice(0, -1) }, feedback: [{ code: 'OK_STEP', severity: 'success', message: 'ok' }] };
  },
};
const chapter: ChapterDefs = { templates: [noop], theorems: [], predicates: {} };
const cfg = { id: 'e', title: 't', statement: atom('p'), whitelistTheoremIds: [], templateIds: ['noop'] };

describe('engine.check', () => {
  it('未知 templateId 不崩溃', () => {
    const c = createChecker(chapter);
    const r = c.check(initState(cfg), { templateId: 'nope', slots: {} });
    expect(r.ok).toBe(false);
    expect(r.state).toBeNull();
    expect(r.feedback[0]!.code).toBe('E0_UNKNOWN_TEMPLATE');
  });
  it('完成后继续提交报 E3_ALREADY_COMPLETE', () => {
    const c = createChecker(chapter);
    const s0 = initState(cfg);
    const r1 = c.check(s0, { templateId: 'noop', slots: {} });
    expect(r1.ok).toBe(true);
    const r2 = c.check(r1.state!, { templateId: 'noop', slots: {} });
    expect(r2.feedback[0]!.code).toBe('E3_ALREADY_COMPLETE');
  });
});
```

- [ ] **Step 2: 确认失败** → FAIL。
- [ ] **Step 3: 实现 engine.ts**（分派逻辑 + 里程碑 + try/catch 包裹 handler.check）。
- [ ] **Step 4: 确认通过** → PASS。
- [ ] **Step 5: Commit** — `git add -A && git commit -m "feat(core): 引擎主循环与 ProofChecker 接口"`

---

### Task 8: 结构性句式：take_any / assume_stmt / choose_witness / let_def

**Files:**
- Create: `packages/proof-core/src/templates/structural.ts`
- Modify: `packages/proof-core/src/index.ts`（导出 `structuralTemplates`）
- Test: `packages/proof-core/test/tpl.structural.test.ts`

**Interfaces:**
- Produces: `const structuralTemplates: TemplateHandler[]`，含四个 handler：
  - `take_any` 句式 `取任意 {var} : {sort}[, {cond}]`，slotSpecs: var(ident)/sort(sort)/cond(expr,可选)
    - 前置：当前目标顶层是 `forall`，且 var 的 sort 与目标绑定 sort 一致（否则 `E1_NOT_FORALL_GOAL`/`E1_QUANTIFIER_ORDER`）；var 未占用（否则 `E1_DUP_VAR`，Review Focus #4）；cond 解析成功且自由变量已引入
    - 变换：`vars[var]={name,sort,kind:'quantified'}`；cond 非空则 `assumptions.push({stmt:cond,from:'take_any'})`；`goals 顶替换为 body[var→var]`（名字一致无需 subst）
  - `assume_stmt` `假设 {stmt}`
    - 前置：当前目标顶层是 `implies` 且 `alphaEqual(stmt, antecedent)`（否则 `E1_NOT_IMPLIES_GOAL`）；变换：assumptions.push(stmt)，目标换成 consequent
  - `choose_witness` `选择 {var} := {expr}`
    - 前置：目标顶层 `exists`，var 未占用，expr 的自由变量已引入且 expr 可解析
    - 变换：vars 增 var（kind 'defined'，definedAs=expr），目标顶替换为 `substStmt(body, {绑定名: expr})`
  - `let_def` `记 {var} := {expr}`
    - 前置：expr 可解析、自由变量已引入、var 未占用；变换：vars 增 var（kind 'defined'），目标不变

- [ ] **Step 1: 写失败测试**（典型用例）
  - 目标 `∀ε:Real,…` 时 take_any 成功、目标换 body；
  - 目标为 atom 时 take_any → `E1_NOT_FORALL_GOAL`；
  - 目标 `∀ε…` 但填 sort `'Nat'` → `E1_QUANTIFIER_ORDER`；
  - 重复引入同名 → `E1_DUP_VAR`；
  - 目标 `implies` 时 assume_stmt 成功；不匹配 → `E1_NOT_IMPLIES_GOAL`；
  - 目标 `exists n, gt(x,n)` choose n:=5 → 目标变为 `gt(x,5)`（subst 后）；
  - let_def 引入未定义变量表达式 → `E1_UNINTRODUCED_VAR`。
- [ ] **Step 2: 确认失败** → FAIL。
- [ ] **Step 3: 实现 structural.ts**（四个 handler 共用工具 `parseSlotStmt/parseSlotTerm`：解析失败统一返回 `E0_PARSE_ERROR` 带 slot 名，Review Focus #2）。
- [ ] **Step 4: 确认通过** → PASS。
- [ ] **Step 5: Commit** — `git add -A && git commit -m "feat(core): 结构性句式（取任意/假设/选择/记）"`

---

### Task 9: 推理句式：claim_stmt / suffices / conclude_stmt / obtain_exists / note_calc

**Files:**
- Create: `packages/proof-core/src/templates/reasoning.ts`
- Test: `packages/proof-core/test/tpl.reasoning.test.ts`

**Interfaces:**
- Produces: `const reasoningTemplates: TemplateHandler[]`
  - `claim_stmt` `我们断言 {stmt}` — 前置：stmt 可解析、自由变量已引入、stmt 不与当前目标 alphaEqual（否则提示改用 suffices，W 级）；变换：pushGoal({stmt})，marks 记录
  - `suffices` `只需证 {stmt}` — 前置：`alphaEqual(stmt, goal)`，或 goal 是 atom 且其谓词在 `chapter.predicates` 中注册了 `definition` 且 `alphaEqual(stmt, definition)`（定义展开）；否则 `E3_GOAL_MISMATCH`；变换：目标顶替换为 stmt
  - `conclude_stmt` `于是有 {stmt}` — 前置：stmt alphaEqual 当前目标（完成该目标），或 alphaEqual 某已确立事实（重申，info），否则 `E3_NOTHING_TO_CONCLUDE`；匹配到 `unverified` 事实时附 `E4_UNVERIFIED_CONTENT` warning；变换：若匹配目标则 popGoal 并（若是 claim 子目标）把 stmt 并入父层 assertions、截断 marks
  - `obtain_exists` `取 {var} 使 {stmt}` — 前置：存在事实（含 unverified）`F` 使 `F.stmt` 顶层是 exists 且 `alphaEqual(substStmt(F.stmt.body,{绑定名: vr(var,sort)}), stmt)`（sort 从 F 读取）；**或** `F.stmt` 是原子谓词且该谓词在 `chapter.predicates` 注册了 `definition`，展开后按上一条匹配（E2/E4 从「收敛(a)」取 L 依赖此规则）；变换：vars 增 var（kind 'assumed'）
  - `note_calc` `注意到 {eq}（计算）` — 前置：eq 可解析为原子/合取；自由变量已引入；变换：`assertions.push({stmt, unverified:true, from:'note_calc'})` 并附 `E4_UNVERIFIED_CONTENT` warning；若 stmt alphaEqual 当前目标 → 直接 popGoal 完成（视为以计算收尾）
  - `conclude_stmt` 匹配规则第三条（E2 依赖）：stmt 为 `and` 且**每个合取支**都能匹配某已确立事实（或其 unverified 事实）→ 视为成立，按前述规则完成/重申

- [ ] **Step 1: 写失败测试**（每 handler 至少一正一负；conclude 匹配 unverified 事实必须产生 E4 warning；claim 目标完成后父层出现该断言且 marks 截断生效）
- [ ] **Step 2: 确认失败** → FAIL。
- [ ] **Step 3: 实现 reasoning.ts**。
- [ ] **Step 4: 确认通过** → PASS。
- [ ] **Step 5: Commit** — `git add -A && git commit -m "feat(core): 推理句式（断言/只需证/于是有/取存在/计算注记）"`

---

### Task 10: 反证句式：assume_not / contradiction_end

**Files:**
- Create: `packages/proof-core/src/templates/contradiction.ts`
- Test: `packages/proof-core/test/tpl.contradiction.test.ts`

**Interfaces:**
- Produces: `const contradictionTemplates: TemplateHandler[]`
  - `assume_not` `反设 {stmt}` — 前置：`alphaEqual(notS(stmt), currentGoal)`（学生给的是目标的经典否定形式，如目标 `∃n, x<n` 时填 `∀n:Nat, x≥n`）；变换：assumptions.push({stmt, from:'assume_not'})，目标不变
  - `contradiction_end` `矛盾，故原目标成立`（无槽位）— 前置：在 allFacts 中存在一对 `{stmt:Q}` 与 `{stmt:R}` 使 `alphaEqual(R, negationOf(Q))` **或** `R` 是 forall 假设且其体经「绑定变量→Q 的自由变量」代入后 alphaEqual `negationOf(Q)`（forall-elim；绑定变量 sort 须与 Q 自由变量 sort 相同）；找不到 → `E3_NOTHING_TO_CONCLUDE`；变换：popGoal 完成，结论并入父层
- [ ] **Step 1: 写失败测试**：目标 `∃n:Nat, gt(x,n)`，assume_not `∀n:Nat, x≥n` 成功；构造 Q=`le(n₀,x)` 与 forall 假设体 `le(n,x)`，contradiction_end 成功 popGoal；无矛盾对时报 E3。
- [ ] **Step 2–5: TDD 流程同前**；Commit — `feat(core): 反证句式`

---

### Task 11: 分情况句式：cases_stmt / case_decl / qed_step

**Files:**
- Create: `packages/proof-core/src/templates/cases.ts`
- Test: `packages/proof-core/test/tpl.cases.test.ts`

**Interfaces:**
- Produces: `const casesTemplates: TemplateHandler[]`
  - `cases_stmt` `分两种情况 {P} 或 {Q}` — 前置：P/Q 可解析；穷尽性满足其一：(a) `orS(P,Q)` alphaEqual 某已确立事实；(b) 三分性模式：P=`lt(x,c)` Q=`ge(x,c)`（或 `le`/`gt`、`eq`/`ne` 组合），x 为已引入 Real 项、c 为任意项；否则 `E3_NOT_EXHAUSTIVE`。变换：当前目标复制成两个目标，各带 `requiresCaseDecl: P / Q`，marks 同步 push 两次
  - `case_decl` `情况 ({P})` — 前置：当前目标有 `requiresCaseDecl` 且 `alphaEqual(P, requiresCaseDecl)`（否则 `E3_CASE_DECL_MISSING`）；变换：清除 flag，并把 P 作为假设加入该分支（`assumptions.push`，from 'case_decl'）
  - `qed_step` `证毕` — 前置：goals 为空（否则 `E3_PREMATURE_QED`）；变换：无，附 OK_STEP
- [ ] **Step 1: 写失败测试**：三分性 `ε<2 / ε≥2` 拆分成功且两个目标各带 flag；先 take_any 再 case_decl → `E3_CASE_DECL_MISSING`；未完成时 qed_step → `E3_PREMATURE_QED`。
- [ ] **Step 2–5: TDD 流程同前**；Commit — `feat(core): 分情况句式与证毕`

---

### Task 12: 定理引用句式 cite_theorem

**Files:**
- Create: `packages/proof-core/src/templates/cite.ts`
- Test: `packages/proof-core/test/tpl.cite.test.ts`

**Interfaces:**
- Consumes: `TheoremLike`（Task 4）、`state.allowedTheoremIds`（Task 5）。
- Produces: `const citeTemplates: TemplateHandler[]`
  - `cite_theorem` `由 {thm}（取 {args}）可知 {claim}`，slotSpecs: thmId(thmId)/args(expr,逗号分隔项)/claim(stmt)
    - 前置链（逐条失败即返回对应反馈）：
      1. thm 在 `state.allowedTheoremIds`（否则 `E2_THEOREM_NOT_ALLOWED`，消息列白名单）；
      2. `args` 个数 = argVars 数，每项可解析（否则 E0）；
      3. `instancePremisesConclusion(th, args)` 得 premises/conclusion；每个 premise `p` 须被满足：allFacts 中存在 `f` 使 `alphaEqual(f.stmt, p)`，或 f 是 forall 假设可 forall-elim 到 p（同 Task 10 机制），或 `negationOf` 对称匹配（le/ge 换序）；不满足的 premises 收集进 `E2_PRECONDITION_MISSING`（消息列出缺失前提的中文名，用 stmtToZh）；
      4. `claim` 与 conclusion：`alphaEqual(claim, conclusion)`，或 conclusion 顶层 ∀ 时 `alphaEqual(claim, instantiateForall(conclusion, [任意已引入项…]))`（forall 结论可取实例）；
      5. 前提含 unverified 事实 → 附 E4 warning。
    - 变换：若 `alphaEqual(claim, currentGoal)` → popGoal 完成（引用直接完成目标）；否则 `assertions.push({stmt: claim, from:'cite_theorem'})`

- [ ] **Step 1: 写失败测试**（用测试内定义的假定理）：

```ts
const th = {
  id: 'demo_thm', zhName: '演示定理',
  argVars: [{ name: 'A', sort: 'RSet' as const }],
  premises: [atom('nonempty', [vr('A', 'RSet')])],
  conclusion: atom('hasSup', [vr('A', 'RSet')]),
};
```

  - 白名单内+前提满足 → assertion 出现；
  - claim alphaEqual 当前目标 → 目标完成；
  - 白名单外 → `E2_THEOREM_NOT_ALLOWED` 且消息含白名单名；
  - 缺前提 → `E2_PRECONDITION_MISSING` 且消息含缺失前提中文渲染；
  - claim 与结论不符 → `E2_CLAIM_MISMATCH`。
- [ ] **Step 2–5: TDD 流程同前**；Commit — `feat(core): 定理引用句式`

---

### Task 13: 本章概念句式（参数化糖）：cite_arch / let_range / obtain_sup / let_recursive / take_subsequence / assume_cover

这些句式的机制是通用的，但依赖**概念绑定**（谓词/定理 id 来自 curriculum）。引擎侧通过 `ChapterDefs.predicates` 查 id，curriculum 在 ChapterDefs 中提供。

**Files:**
- Create: `packages/proof-core/src/templates/concepts.ts`
- Test: `packages/proof-core/test/tpl.concepts.test.ts`

**Interfaces:**
- Produces: `const conceptTemplates: TemplateHandler[]`（各 handler 在 check 时若所需概念未注册则返回 E0 提示「本章未启用该句式」）
  - `cite_arch` `由阿基米德性质，存在 {n} ∈ ℕ 使 {ineq}` — 需 concepts `archTheoremId`；机制：等价于 cite_theorem 的封装：定理取 `archTheoremId`（陈述 `∀x:Real, ∃n:Nat, gt(x,n)`），claim 固定形 `∃n:Nat, gt({x}, n)`（x 从 ineq 左端解析）；前置/变换复用 Task 12 代码（导出共享函数 `doCite(ctx, thmId, args, claim)`）
  - `let_range` `记 {A} 为 {seq} 的取值集合` — 变换：vars 增 A:RSet，definedAs=`rng(seq)`；seq 须为已引入 Seq 变量
  - `obtain_sup` `设 {s} 为 {A} 的上确界` — 需概念谓词 `isSup`；前置：存在事实 `∃v:Real, isSup(v, A)`（A 为已引入 RSet 项）；变换：vars 增 s，assumptions.push(isSup(s, A))（from 'obtain_sup'）
  - `let_recursive` `递归定义 {var}（{init}；{step}）` — 变换：vars 增 var（kind 'recursive'），附 `E4_UNVERIFIED_CONTENT` warning（构造本身未验证）；var 须未占用，init/step 文本原样保留在 VarBinding 备注中（`definedAs` 存 num('0') 占位并另存 `recNote` 字段）
  - `take_subsequence` `从 {seq} 取子列 {sub}` — 前置：存在事实 `∃b:Seq, (是子列(b, a) 且 收敛(b))`（a=槽位 seq，谓词 ids `subseq`/`converges` 由 concepts 提供）；变换：vars 增 sub:Seq，assumptions.push(andS(subseq(sub,seq), converges(sub)))
  - `assume_cover` `设 𝓤 为 {S} 的开覆盖` — 前置：目标顶层含谓词 `openCover` 或 `finSubCover` 参数（否则提示先明确覆盖对象）；变换：assumptions.push(openCover(𝓤, S))
- 概念谓词 id 约定（curriculum 必须用这些 id，Task 14 对齐）：`isSup` `nonempty` `contains` `subseq` `converges` `openCover` `finSubCover` `nestedIntervals` `boundedAbove` `infiniteSet` `hasAccum` `monotoneInc` `monotoneDec` `seqBoundedAbove` `seqBoundedBelow` `seqBounded` `isCauchy`；concepts 绑定字段：`archTheoremId` `supTheoremId` `bwTheoremId`（挂在 ChapterDefs 可选字段 `concepts` 上）。

- [ ] **Step 1: 写失败测试**：注册概念后六个 handler 各一正例；未注册概念时 cite_arch 返回 E0；obtain_sup 在无 ∃isSup 事实时报错。
- [ ] **Step 2–5: TDD 流程同前**；Commit — `feat(core): 实数理论概念句式（阿基米德/上确界/取值集合/递归定义/子列/覆盖）`

---

### Task 14: curriculum-real：schema、谓词、公理、定理库

**Files:**
- Create: `packages/curriculum-real/src/schema.ts`, `src/predicates.ts`, `src/axioms.ts`, `src/theorems.ts`, `src/chapter.ts`
- Modify: `packages/curriculum-real/src/index.ts`
- Test: `packages/curriculum-real/test/chapter.test.ts`

**Interfaces:**
- Consumes: `@proof/core` 全部公开类型。
- Produces:
  - `chapterDefs: ChapterDefs` — 汇总全部模板（structural+reasoning+contradiction+cases+cite+concept）、定理、谓词、concepts 绑定
  - `PREDICATES: PredDef[]`、`THEOREMS: TheoremLike[]`、`AXIOM_IDS = ['field_axioms','order_axioms']`（背景公理仅作展示，引擎不检查其内容）
  - `defineExercise(input): ExerciseConfig & TeacherMeta` — 带校验的题目构造器；`TeacherMeta = { hints: string[]; referenceSteps: Step[]; mistakes: { steps: Step[]; expectCodes: ErrorCode[]; note: string }[] }`
  - `EXERCISES: (ExerciseConfig & TeacherMeta)[]`
  - `studentView(ex): { id, title, statement, theoremNames: string[], templates: {id,label,zhPattern,slotSpecs}[], hints }`

**谓词表（id → 中文 → 参数 sort；definition 仅收敛给出）:**

| id | 中文 | 参数 |
|---|---|---|
| `nonempty` | 非空 | RSet |
| `boundedAbove` | 有上界 | RSet |
| `isUpperBound` | 是…的上界 | Real, RSet |
| `isSup` | 为上确界 | Real, RSet |
| `contains` | ∈ | *(通配)* |
| `monotoneInc` | 单调递增 | Seq |
| `seqBoundedAbove` | 有上界的数列 | Seq |
| `seqBounded` | 有界数列 | Seq |
| `converges` | 收敛 | Seq；definition = `∃L:Real, ∀ε:Real, (ε>0 → ∃N:Nat, ∀n:Nat, (n≥N → |aₙ−L|<ε))` |
| `isCauchy` | 是柯西列 | Seq |
| `subseq` | 是…的子列 | Seq, Seq |
| `nestedIntervals` | 为闭区间套 | IntSeq |
| `openCover` | 是…的开覆盖 | Cover, RSet |
| `finSubCover` | 有有限子覆盖 | Cover |
| `infiniteSet` | 是无穷集 | RSet |
| `hasAccum` | 有聚点 | RSet |
| `intervalCoverElem` | 属于闭区间列第 n 项 | Real, IntSeq, Nat |
| `coverElemOf` | x 属于 U 的第 k 个覆盖集 | Real, Cover, Nat |
| `inUnionPrefix` | x 属于 U 前 n 项的并集 | Real, Cover, Nat |
| `ltLen` | （第 n 个）区间长小于 | IntSeq, Nat, Real |

**谓词定义（供 suffices / obtain_exists 定义展开；写入 predicates.ts 的 `definition` 字段）：**

- `nonempty`: `∃x:Real, x∈A`
- `seqBoundedAbove`: `∃M:Real, ∀n:Nat, aₙ≤M`
- `seqBounded`: `∃M:Real, ∀n:Nat, |aₙ|≤M`
- `isSup`: `s 是 A 的上界 且 ∀M:Real, (M 是 A 的上界 → s≤M)`
- `converges`: `∃L:Real, ∀ε:Real, (ε>0 → ∃N:Nat, ∀n:Nat, (n≥N → |aₙ−L|<ε))`（表中已列）
- `hasAccum`: `∃c:Real, ∀ε:Real, (ε>0 → ∃x:Real, (x∈S 且 0<|x−c|<ε))`
- `openCover`: `∀x:Real, (x∈S → ∃k:Nat, x 属于 U 的第 k 个覆盖集)`
- `nestedIntervals`: `∀n:Nat, ∀x:Real, (x∈I 的第 n+1 项 → x∈I 的第 n 项)` **且** `∀ε:Real, (ε>0 → ∃N:Nat, ∀n:Nat, (n≥N → I 的第 n 项区间长小于 ε))`

**定理库（id / 中文 / argVars / premises / conclusion，全部用谓词表 id）:**

| id | 中文 | argVars | premises | conclusion |
|---|---|---|---|---|
| `archimedean` | 阿基米德性质 | x:Real | — | `∃n:Nat, x<n` |
| `supremum_principle` | 确界原理 | A:RSet, M:Real | `非空(A)`、`M 是 A 的上界` | `∃s:Real, 为上确界(s,A)` |
| `monotone_convergence` | 单调有界定理 | a:Seq | `单调递增(a)`、`有上界的数列(a)` | `收敛(a)` |
| `nested_intervals` | 闭区间套定理 | I:IntSeq | `为闭区间套(I)` | `∃c:Real, ∀n:Nat, c 属于 I 的第 n 项` |
| `bolzano_weierstrass` | 致密性定理 | a:Seq | `有界数列(a)` | `∃b:Seq, (b 是 a 的子列 且 收敛(b))` |
| `accumulation_point` | 聚点定理 | S:RSet | `S 有界`、`S 是无穷集` | `S 有聚点` |
| `heine_borel` | 有限覆盖定理 | U:Cover, S:RSet | `U 是 S 的开覆盖` | `U 有有限子覆盖` |
| `cauchy_criterion` | 柯西收敛准则 | a:Seq | `a 是柯西列` | `收敛(a)` |
| `sup_upper_bound` | 上确界是上界 | s:Real, A:RSet | `为上确界(s,A)` | `s 是 A 的上界` |
| `sup_least` | 上确界不超过任何上界 | s:Real, A:RSet, M:Real | `为上确界(s,A)`、`M 是 A 的上界` | `s≤M` |
| `sup_lt_not_bound` | 小于上确界者不是上界 | s:Real, A:RSet, c:Real | `为上确界(s,A)`、`c<s` | `∃x:Real, (x∈A 且 x>c)` |
| `range_nonempty` | 数列取值集非空 | a:Seq | — | `非空(a 的取值集合)` |
| `seq_bound_to_range_bound` | 数列有上界则取值集有上界 | a:Seq | `有上界的数列(a)` | `∃M:Real, M 是 (a 的取值集合) 的上界` |
| `range_le_upper` | 取值集上界控制每一项 | a:Seq, M:Real | `M 是 (a 的取值集合) 的上界` | `∀n:Nat, aₙ≤M` |
| `range_mem_index` | 取值集中元素有下标 | a:Seq, x:Real | `x∈(a 的取值集合)` | `∃n:Nat, aₙ=x` |
| `monotone_le` | 递增数列保序 | a:Seq, i:Nat, j:Nat | `单调递增(a)`、`i≤j` | `aᵢ≤aⱼ` |
| `nat_bound_up` | 数列项全 ≤ x 则 x 是 ℕ 上界 | x:Real | `∀n:Nat, n≤x` | `x 是 ℕ 的上界` |
| `sup_least_on_nat` | ℕ 的上确界不超过其上界 | s:Real, M:Real | `为上确界(s,ℕ)`、`M 是 ℕ 的上界` | `s≤M` |
| `antisym` | 序的反对称性 | a:Real, b:Real | `a≤b`、`b≤a` | `a=b` |

（`ℕ` 是常量项 `cst('ℕ')`；上表中"属于"一律用谓词 `contains`；`aₙ` 用 `ap(vr('a','Seq'), vr('n','Nat'))`。）

- [ ] **Step 1: 写失败测试**：谓词/定理 schema（zod：id 非空、argSorts 合法、premises/conclusion 为合法 Stmt）；`chapterDefs.templates` 恰含 21 个模板 id（Task 8–13 全集）；每条定理 premises/conclusion 中出现的谓词 id 与项内变量都在注册表/argVars 中（引用完整性）。
- [ ] **Step 2: 确认失败** → FAIL。
- [ ] **Step 3: 实现** schema.ts(zod)/predicates.ts/axioms.ts/theorems.ts/chapter.ts，全部数据按上表逐条录入。
- [ ] **Step 4: 确认通过** → PASS（含 `pnpm --filter @proof/curriculum-real exec tsc --noEmit`）。
- [ ] **Step 5: Commit** — `git add -A && git commit -m "feat(curriculum): 谓词表、公理组、实数完备性定理库与章节定义"`

---

### Task 15: 题库 A：E1（确界⇒单调有界，完整示范）、E2、E3

**Files:**
- Create: `packages/curriculum-real/src/exercises/eq-sup-to-monotone.ts`, `src/exercises/eq-monotone-to-nested.ts`, `src/exercises/eq-nested-to-bw.ts`
- Test: `packages/curriculum-real/test/golden.a.test.ts`（每题：参考证明逐步 ok；每个 mistake 触发 expectCodes）

**Interfaces:**
- Consumes: Task 14 的 `defineExercise`、谓词/定理 id。
- Produces: 三个 exercise 模块，导出 `defineExercise({...})` 的返回值；后续由 `EXERCISES` 注册表（Task 17）聚合。

**E1 参考证明（逐步完整数据，微语法槽位字符串）：**

```ts
defineExercise({
  id: 'eq-sup-to-monotone', title: '用确界原理证明单调有界定理',
  statement: fa('a','Seq', imp(andS(atom('monotoneInc',[vr('a','Seq')]), atom('seqBoundedAbove',[vr('a','Seq')])), atom('converges',[vr('a','Seq')]))),
  whitelistTheoremIds: ['supremum_principle','range_nonempty','seq_bound_to_range_bound','sup_upper_bound','sup_least','sup_lt_not_bound','range_le_upper','range_mem_index','monotone_le'],
  templateIds: ['take_any','assume_stmt','choose_witness','let_def','claim_stmt','suffices','conclude_stmt','cite_theorem','obtain_exists','note_calc','assume_not','contradiction_end','cases_stmt','case_decl','qed_step','let_range','obtain_sup'],
  hints: [
    '先取定数列 a 并假设其单调递增有上界，再考虑 a 的取值集合 A。',
    '对 A 用确界原理得到上确界 s；收敛的定义是 ∃L,∀ε>0,∃N,∀n≥N: |aₙ−L|<ε。',
    '关键一步：证 ∃n₀, a_{n₀}>s−ε。可反设 ∀n, aₙ≤s−ε，再利用「小于上确界者不是上界」导出矛盾；之后用单调性把 a_{n₀} 的性质传给所有 n≥n₀。'
  ],
  referenceSteps: [
    { templateId:'take_any', slots:{ var:'a', sort:'Seq' } },
    { templateId:'assume_stmt', slots:{ stmt:'单调递增(a) 且 有上界的数列(a)' } },
    { templateId:'let_range', slots:{ A:'A', seq:'a' } },
    { templateId:'cite_theorem', slots:{ thm:'range_nonempty', args:'a', claim:'非空(A)' } },
    { templateId:'cite_theorem', slots:{ thm:'seq_bound_to_range_bound', args:'a', claim:'∃M:Real, M 是 A 的上界' } },
    { templateId:'obtain_exists', slots:{ var:'M', stmt:'M 是 A 的上界' } },
    { templateId:'cite_theorem', slots:{ thm:'supremum_principle', args:'A, M', claim:'∃s:Real, 为上确界(s, A)' } },
    { templateId:'obtain_sup', slots:{ s:'s', A:'A' } },
    { templateId:'suffices', slots:{ stmt:'∃L:Real, ∀ε:Real, (ε>0 → ∃N:Nat, ∀n:Nat, (n≥N → |aₙ−L|<ε))' } },
    { templateId:'choose_witness', slots:{ var:'L', expr:'s' } },
    { templateId:'take_any', slots:{ var:'ε', sort:'Real', cond:'ε>0' } },
    { templateId:'claim_stmt', slots:{ stmt:'∃n₀:Nat, a_{n₀}>s−ε' } },
    { templateId:'assume_not', slots:{ stmt:'∀n:Nat, aₙ≤s−ε' } },
    { templateId:'note_calc', slots:{ eq:'s−ε<s' } },
    { templateId:'cite_theorem', slots:{ thm:'sup_lt_not_bound', args:'s, A, s−ε', claim:'∃x:Real, (x∈A 且 x>s−ε)' } },
    { templateId:'obtain_exists', slots:{ var:'a₀', stmt:'a₀∈A 且 a₀>s−ε' } },
    { templateId:'cite_theorem', slots:{ thm:'range_mem_index', args:'a, a₀', claim:'∃n:Nat, aₙ=a₀' } },
    { templateId:'obtain_exists', slots:{ var:'n₀', stmt:'a_{n₀}=a₀' } },
    { templateId:'note_calc', slots:{ eq:'a_{n₀}>s−ε' } },
    { templateId:'contradiction_end', slots:{} },
    { templateId:'cite_theorem', slots:{ thm:'sup_upper_bound', args:'s, A', claim:'s 是 A 的上界' } },
    { templateId:'cite_theorem', slots:{ thm:'range_le_upper', args:'a, s', claim:'∀n:Nat, aₙ≤s' } },
    { templateId:'claim_stmt', slots:{ stmt:'∀n:Nat, (n≥n₀ → |aₙ−s|<ε)' } },
    { templateId:'take_any', slots:{ var:'n', sort:'Nat', cond:'n≥n₀' } },
    { templateId:'cite_theorem', slots:{ thm:'monotone_le', args:'a, n₀, n', claim:'a_{n₀}≤aₙ' } },
    { templateId:'note_calc', slots:{ eq:'|aₙ−s|<ε' } },
    { templateId:'conclude_stmt', slots:{ stmt:'∀n:Nat, (n≥n₀ → |aₙ−s|<ε)' } },
    { templateId:'choose_witness', slots:{ var:'N', expr:'n₀' } },
    { templateId:'conclude_stmt', slots:{ stmt:'∀n:Nat, (n≥n₀ → |aₙ−s|<ε)' } },
  ],
  mistakes: [
    { steps: [referenceSteps[0], referenceSteps[1], referenceSteps[2],
      { templateId:'cite_theorem', slots:{ thm:'supremum_principle', args:'A, M', claim:'∃s:Real, 为上确界(s, A)' } }],
      expectCodes: ['E2_PRECONDITION_MISSING'], note: '未先确立 非空/上界 就引用确界原理' },
    { steps: [referenceSteps[0], referenceSteps[1],
      { templateId:'cite_theorem', slots:{ thm:'cauchy_criterion', args:'a', claim:'收敛(a)' } }],
      expectCodes: ['E2_THEOREM_NOT_ALLOWED'], note: '引用白名单外的柯西准则' },
  ],
});
```

**E2（单调有界⇒闭区间套）** statement：`∀I:IntSeq, (为闭区间套(I) → ∃c:Real, ∀n:Nat, c 属于 I 的第 n 项)`；白名单 `['monotone_convergence']`。参考证明骨架（每行即一个 Step，模板/slots 齐全）：

```
take_any{I:IntSeq} / assume_stmt{为闭区间套(I)} /
let_recursive{a | a₁=I 的第 1 项左端点; aₙ₊₁=I 的第 n+1 项左端点}   # E4 warning
let_recursive{b | b₁=I 的第 1 项右端点; bₙ₊₁=I 的第 n+1 项右端点}   # E4 warning
note_calc{aₙ≤aₙ₊₁≤bₙ₊₁≤bₙ} → conclude_stmt{单调递增(a)} → conclude_stmt{有上界的数列(a)}
cite_theorem{monotone_convergence, a, 收敛(a)}
suffices{∃L:Real, ∀ε:Real, (ε>0 → ∃N:Nat, ∀n:Nat, (n≥N → |aₙ−L|<ε))}   # 收敛定义展开
obtain_exists{L | ∀ε:Real, (ε>0 → ∃N:Nat, ∀n:Nat, (n≥N → |aₙ−L|<ε))}
claim_stmt{∀n:Nat, aₙ≤L} → note_calc{aₙ≤L（a 递增趋于 L）}
claim_stmt{∀n:Nat, L≤bₙ} → note_calc{L≤bₙ（b 递减趋于 L）}
conclude_stmt{∀n:Nat, aₙ≤L 且 L≤bₙ}      # and 形式逐合取匹配
claim_stmt{∀n:Nat, c 属于 I 的第 n 项} → note_calc{aₙ≤L≤bₙ 即 L∈Iₙ}
choose_witness{c := L} → conclude_stmt{∀n:Nat, c 属于 I 的第 n 项}
```
mistake：跳过 note_calc 直接 `conclude_stmt{单调递增(a)}` → `E3_NOTHING_TO_CONCLUDE`。

**E3（闭区间套⇒致密性）** statement：`∀a:Seq, (有界数列(a) → ∃b:Seq, (b 是 a 的子列 且 收敛(b)))`；白名单 `['nested_intervals']`。骨架：

```
take_any{a:Seq} / assume_stmt{有界数列(a)} /
let_recursive{I | I₁=[−M,M]（M 为 a 的一 个界）; Iₙ₊₁=Iₙ 中含无穷多项 aₙ 的半区间}  # E4
note_calc{为闭区间套(I)} → cite_theorem{nested_intervals, I, ∃c:Real, ∀n:Nat, c 属于 I 的第 n 项}
obtain_exists{c | ∀n:Nat, c 属于 I 的第 n 项}
let_recursive{n | n₁=1; nₖ₊₁=最小的 n>nₖ 使 aₙ∈I 的第 k+1 项}   # E4
note_calc{bₖ=a_{nₖ} 是 a 的子列 且 收敛(b)（a_{nₖ}∈Iₖ 且区间长→0）}
choose_witness{b := b} → conclude_stmt{b 是 a 的子列 且 收敛(b)}
```
mistake：`cases_stmt{收敛(a) 或 非(收敛(a))}` 对 ∃ 目标做非法二分 → `E3_NOT_EXHAUSTIVE`。

- [ ] **Step 1: 写三个 exercise 模块与 golden.a.test.ts（先只放 E1 数据）**
- [ ] **Step 2: 运行 golden.a.test.ts 确认失败**（E1 黄金证明在中途报错）
- [ ] **Step 3: 依引擎实际反馈修正槽位细节直至 E1 全绿**（此步是内容-引擎对齐迭代，允许调整微语法空格等；**不得**为迁就内容放宽引擎前置检查）
- [ ] **Step 4: 补齐 E2/E3 数据与其 golden 用例；`pnpm --filter @proof/curriculum-real test` 全绿**
- [ ] **Step 5: Commit** — `git add -A && git commit -m "feat(curriculum): 等价链题 E1-E3（确界⇒单调有界⇒区间套⇒致密性）"`

---

### Task 16: 题库 B：E4、E5、E6、E7

**Files:**
- Create: `src/exercises/eq-bw-to-accumulation.ts`, `src/exercises/eq-accumulation-to-cover.ts`, `src/exercises/eq-cover-to-sup.ts`, `src/exercises/arch-from-sup.ts`
- Test: `test/golden.b.test.ts`

**E4（致密性⇒聚点）** statement：`∀S:RSet, ((有界(S) 且 是无穷集(S)) → S 有聚点)`；白名单 `['bolzano_weierstrass']`。骨架：
```
take_any{S:RSet} / assume_stmt{有界(S) 且 是无穷集(S)} /
let_recursive{a | a₁∈S; aₙ₊₁∈S 且不同于 a₁,…,aₙ（由 S 是无穷集可取）}  # E4
note_calc{有界数列(a)} → cite_theorem{bolzano_weierstrass, a, ∃b:Seq, (b 是 a 的子列 且 收敛(b))}
obtain_exists{b | b 是 a 的子列 且 收敛(b)}
obtain_exists{L | ∀ε:Real, (ε>0 → ∃N:Nat, ∀n:Nat, (n≥N → |bₙ−L|<ε))}   # 由收敛定义
claim_stmt{S 有聚点} → suffices{聚点定义展开: ∃c:Real, ∀ε:Real, (ε>0 → ∃x:Real, (x∈S 且 0<|x−c|<ε))}
choose_witness{c := L} / take_any{ε:Real, ε>0} /
claim_stmt{∃x:Real, (x∈S 且 0<|x−L|<ε)} → note_calc{取 N 使 |b_N−L|<ε，b_N∈S 且 b_N≠L（子列项两两不同）}
choose_witness{x := b_N} → conclude_stmt{x∈S 且 0<|x−L|<ε} → conclude_stmt{∃x…} → conclude_stmt{S 有聚点}
```

**E5（聚点⇒有限覆盖）** statement：`∀U:Cover, ∀a:Real, ∀b:Real, ((a≤b 且 U 是 [a,b] 的开覆盖) → U 有有限子覆盖)`；白名单 `['bolzano_weierstrass']`。骨架：
```
take_any{U:Cover} / take_any{a:Real} / take_any{b:Real}
assume_stmt{a≤b} / assume_stmt{U 是 [a,b] 的开覆盖}
assume_not{非(U 有有限子覆盖)}
let_recursive{x | xₙ∈[a,b] 且 xₙ 非(U 前 n 项的并集) 的元素（由反设可取）}  # E4
note_calc{有界数列(x)} → cite_theorem{bolzano_weierstrass, x, ∃y:Seq, (y 是 x 的子列 且 收敛(y))}
obtain_exists{y | …} → obtain_exists{L | 收敛(y) 展开}
note_calc{L∈[a,b]} → claim_stmt{∃k₀:Nat, L 属于 U 的第 k₀ 个覆盖集}（由开覆盖定义与 L∈[a,b]）→ note_calc 完成
obtain_exists{k₀ | L 属于 U 的第 k₀ 个覆盖集}
claim_stmt{∃N:Nat, ∀n:Nat, (n≥N → xₙ 属于 U 的第 k₀ 个覆盖集)}（开集含邻域）→ note_calc 完成 → obtain_exists{N | …}
note_calc{k₀≤N 且 x_N 属于 U 的第 k₀ 个覆盖集 且 x_N 属于 U 前 N 项的并集}
contradiction_end      # 与 let_recursive 的 ∀n 假设「非(xₙ 属于 U 前 n 项的并集)」forall-elim 后矛盾
```

**E6（有限覆盖⇒确界原理）** statement：`∀A:RSet, ((非空(A) 且 ∃M:Real, M 是 A 的上界) → ∃s:Real, 为上确界(s,A))`；白名单 `['nested_intervals']`。骨架（二分构造 + 套定理 + 上确界定义展开）：
```
take_any{A:RSet} / assume_stmt{非空(A)} / assume_stmt{∃M:Real, M 是 A 的上界}
obtain_exists{M | M 是 A 的上界} / claim_stmt{∃x:Real, x∈A}（非空展开）→ note_calc 完成 → obtain_exists{a₁ | a₁∈A}
let_recursive{b | b₁=M; bₙ₊₁=(a₁+bₙ)/2 若它是上界否则 bₙ}   # E4
let_recursive{a₂ | a₂₁=a₁; a₂ₙ₊₁=取另一半}（命名 a2，避免与元素 a₁ 混淆）  # E4
let_recursive{I | Iₙ=[a2ₙ,bₙ]}  # E4
note_calc{为闭区间套(I) 且 ∀n: bₙ 是 A 的上界 且 非(a2ₙ 是 A 的上界) 且 bₙ−a2ₙ→0}
cite_theorem{nested_intervals, I, ∃c:Real, ∀n:Nat, c 属于 I 的第 n 项} → obtain_exists{c | …}
claim_stmt{c 是 A 的上界} → note_calc{任意 x∈A≤bₙ→0 处 x≤c}（E4）→ conclude_stmt 完成
claim_stmt{为上确界(c, A)} → suffices{isSup 定义展开: c 是 A 的上界 且 ∀M:Real, (M 是 A 的上界 → c≤M)}
conclude_stmt{c 是 A 的上界} / claim_stmt{∀M:Real, (M 是 A 的上界 → c≤M)}
take_any{M2:Real, M2 是 A 的上界} / note_calc{c≤bₙ≤b₁=M（b 递减）且 M≥bₙ → c≤M2}（E4）
conclude_stmt{c≤M2} → conclude_stmt{∀M…} → conclude_stmt{为上确界(c,A)} → choose_witness{s := c}
```

**E7（确界原理⇒阿基米德性质）** statement：`∀x:Real, ∃n:Nat, x<n`；白名单 `['supremum_principle','sup_least','sup_lt_not_bound','nat_bound_up','sup_least_on_nat']`；阿基米德性质**不在白名单**（这正是本题考点）。完整参考证明：

```ts
referenceSteps: [
  { templateId:'take_any', slots:{ var:'x', sort:'Real' } },
  { templateId:'assume_not', slots:{ stmt:'∀n:Nat, n≤x' } },          // ¬P ≡ ∃n:Nat, x<n
  { templateId:'let_def', slots:{ var:'A', expr:'ℕ' } },
  { templateId:'claim_stmt', slots:{ stmt:'非空(ℕ)' } },
  { templateId:'suffices', slots:{ stmt:'∃x:Real, x∈ℕ' } },   // 非空定义展开
  { templateId:'note_calc', slots:{ eq:'1∈ℕ' } },
  { templateId:'conclude_stmt', slots:{ stmt:'1∈ℕ' } },        // 完成展开目标 → 断言 非空(ℕ) 入父层
  { templateId:'cite_theorem', slots:{ thm:'nat_bound_up', args:'x', claim:'x 是 ℕ 的上界' } },
  { templateId:'cite_theorem', slots:{ thm:'supremum_principle', args:'ℕ, x', claim:'∃s:Real, 为上确界(s, ℕ)' } },
  { templateId:'obtain_sup', slots:{ s:'s', A:'ℕ' } },
  { templateId:'note_calc', slots:{ eq:'s−1<s' } },
  { templateId:'cite_theorem', slots:{ thm:'sup_lt_not_bound', args:'s, ℕ, s−1', claim:'∃m:Real, (m∈ℕ 且 m>s−1)' } },
  { templateId:'obtain_exists', slots:{ var:'m', stmt:'m∈ℕ 且 m>s−1' } },
  { templateId:'cite_theorem', slots:{ thm:'sup_least_on_nat', args:'s, x', claim:'s≤x' } },
  { templateId:'note_calc', slots:{ eq:'m+1>s 且 m+1≤x（由反设取 n=m+1）' } },
  { templateId:'note_calc', slots:{ eq:'x>s' } },
  { templateId:'contradiction_end', slots:{} },   // le(s,x) 与 gt(x,s) 内建否定+对称匹配
]
```
mistake：`cite_theorem{archimedean, x, ∃n:Nat, x<n}` → `E2_THEOREM_NOT_ALLOWED`（白名单机制正例，用户要求的区分点）。

- [ ] **Step 1: 写四个 exercise 模块与 golden.b.test.ts**
- [ ] **Step 2: 运行确认失败 → 迭代槽位细节至全绿 → 补 mistake 用例**
- [ ] **Step 3: `pnpm --filter @proof/curriculum-real test` 全绿**
- [ ] **Step 4: Commit** — `git add -A && git commit -m "feat(curriculum): 等价链题 E4-E6 与确界⇒阿基米德 E7"`

---

### Task 17: 题库 C（应用题）+ 注册表 + 全库验收

**Files:**
- Create: `src/exercises/app-sqrt2.ts`, `src/exercises/app-sup-unique.ts`, `src/exercises/app-nested-single.ts`, `src/exercises/app-nested-one-point.ts`, `src/exercises/index.ts`
- Test: `test/golden.c.test.ts`, `test/registry.test.ts`

**E8（√2 存在性，用确界原理）** statement：`∃r:Real, (r≥0 且 r²=2)`；白名单 `['supremum_principle','sup_upper_bound','sup_least','sup_lt_not_bound','antisym']`。骨架：
```
let_def{A := {x:Real | x≥0 且 x²≤2}}
note_calc{1∈A（1²=1≤2）} → claim_stmt{非空(A)} → conclude_stmt{非空(A)}
note_calc{2 是 A 的上界}（x²≤2 且 x≥0 ⇒ x≤2）→（unverified 上界断言）
cite_theorem{supremum_principle, A, 2, ∃s:Real, 为上确界(s,A)} → obtain_sup{s, A}
claim_stmt{s≥0 且 s²=2} → suffices{s≥0 且 s²=2}（相同则 W_REDUNDANT 提示可省）→
note_calc{s≥1（1∈A 且 s 是上界）} → conclude_stmt{s≥0}
assume_not{非(s²=2)} → cases_stmt{s²<2 或 s²>2}（eq/ne 三分模式）
case_decl{s²<2} → cite_theorem{sup_upper_bound, s, A, s 是 A 的上界}
note_calc{s²<2 ⇒ 存在 x∈A 使 x>s ⇒ 非(s 是 A 的上界)}（unverified notS(isUpperBound(s,A))）
contradiction_end
case_decl{s²>2} → let_def{m := (s+2)/2}
note_calc{m 是 A 的上界（m²>2 ⇒ 任意 x∈A 有 x≤m）}（unverified isUpperBound(m,A)）
cite_theorem{sup_least, s, A, m, s≤m} → note_calc{非(s≤m)（由 m<s）}
contradiction_end → conclude_stmt{s≥0 且 s²=2} → choose_witness{r := s}
```

**E9（上确界唯一性，应用题）** statement：`∀A:RSet, ∀s₁:Real, ∀s₂:Real, ((为上确界(s₁,A) 且 为上确界(s₂,A)) → s₁=s₂)`；白名单 `['sup_upper_bound','sup_least','antisym']`。
```
take_any{A:RSet} / take_any{s₁:Real} / take_any{s₂:Real}
assume_stmt{为上确界(s₁,A) 且 为上确界(s₂,A)}
cite_theorem{sup_upper_bound, s₁, A, s₁ 是 A 的上界}
cite_theorem{sup_least, s₂, A, s₁, s₂≤s₁}
cite_theorem{sup_upper_bound, s₂, A, s₂ 是 A 的上界}
cite_theorem{sup_least, s₁, A, s₂, s₁≤s₂}
cite_theorem{antisym, s₂, s₁, s₂=s₁}     # claim alphaEqual 目标 → 完成
```

**E10（区间套求公共点：Iₙ=[0,1/n]）** statement：`∃c:Real, ∀n:Nat, c∈闭区间(0,1/n)`；白名单 `['nested_intervals']`。
```
let_recursive{I | Iₙ=[0, 1/n]}
note_calc{为闭区间套(I)（嵌套且长→0）}
cite_theorem{nested_intervals, I, ∃c:Real, ∀n:Nat, c 属于 I 的第 n 项}
obtain_exists{c | ∀n:Nat, c 属于 I 的第 n 项}
conclude_stmt{∀n:Nat, c∈闭区间(0,1/n)}
```

**E11（闭区间套交至多一点）** statement：`∀I:IntSeq, ∀c₁:Real, ∀c₂:Real, ((为闭区间套(I) 且 ∀n:Nat, (c₁∈I 的第 n 项 且 c₂∈I 的第 n 项)) → c₁=c₂)`；白名单 `['nested_intervals']`。
```
take_any{I:IntSeq} / take_any{c₁:Real} / take_any{c₂:Real}
assume_stmt{为闭区间套(I) 且 ∀n:Nat, (c₁∈I 的第 n 项 且 c₂∈I 的第 n 项)}
assume_not{非(c₁=c₂)}   # ¬¬eq ≡ eq（Task 4 双重否定规则）
note_calc{|c₁−c₂|>0} → note_calc{存在 N 使 I_N 长度 <|c₁−c₂|（套长→0）}
note_calc{c₁,c₂∈I_N ⇒ |c₁−c₂|≤I_N 长度，矛盾}（unverified，得 lt(0,|c₁−c₂|) 与 le(|c₁−c₂|,0) 型内建矛盾对）
contradiction_end → conclude_stmt{c₁=c₂}
```

**注册表与全库验收（index.ts / registry.test.ts）：**
- `EXERCISES = [E1…E11]`；`getExercise(id)`；`chapterDefs` 附加 `concepts` 绑定（arch/sup/bw 定理 id）。
- `registry.test.ts`（全库验收线，CI 强制）：
  1. 每个 exercise：id 唯一；`templateIds ⊆ chapterDefs 模板全集`；`whitelistTheoremIds ⊆ THEOREMS`；
  2. 参考证明逐步 `ok===true` 且最终 `goals.length===0`（黄金回归）；
  3. 每个 mistake：在预期步骤产生 expectCodes 中每个错误码（错误回归）；
  4. 陈述与槽位中出现的谓词 id 都在谓词表（引用完整性）。

- [ ] **Step 1: 写 E8–E11 模块 + golden.c.test.ts → 失败**
- [ ] **Step 2: 迭代至 golden.c 全绿；写 registry.test.ts 全部四类验收 → PASS**
- [ ] **Step 3: `pnpm -r test` 全绿（引擎+题库）**
- [ ] **Step 4: Commit** — `git add -A && git commit -m "feat(curriculum): 应用题 E8-E11 与全库验收注册表"`

---

### Task 18: server（Fastify API + 静态托管）

**Files:**
- Create: `apps/server/package.json`, `apps/server/tsconfig.json`, `apps/server/src/index.ts`, `apps/server/src/routes.ts`
- Test: `apps/server/test/api.test.ts`

**Interfaces:**
- Consumes: `@proof/core` 的 `createChecker/ProofChecker/CheckResult`；`@proof/curriculum-real` 的 `chapterDefs/EXERCISES/studentView`。
- Produces（HTTP API，供 web 使用）:
  - `GET /api/exercises` → `{ id, title, statementZh }[]`（不含 hints/referenceSteps）
  - `GET /api/exercises/:id` → `studentView(ex)`：含 `templates`（id/label/zhPattern/slotSpecs）、`theoremNames`、`hints`
  - `POST /api/check` body `{ exerciseId, state, step }` → `200 CheckResult`；校验失败 → `400 { error }`
- 请求校验（zod）：exerciseId 必须存在；`state.allowedTheoremIds ⊆ 该题白名单`；`state` 结构可解析（goals/vars/assumptions/assertions/marks 字段齐全）；step.templateId 必须是该题 `allowedTemplateIds` 之一。**Review Focus #5 钉在此处。**
- 每请求构造 `createChecker(chapterDefs)`（纯函数，无共享可变状态）；静态托管 `apps/web/dist`（存在时）。

- [ ] **Step 1: 写失败集成测试**（fastify.inject）：正常 check 一步成功；未知 exerciseId→400；state 带 `allowedTheoremIds:['cauchy_criterion']`（白名单外）→400；未知 templateId→仍 200 且 CheckResult.ok=false（引擎反馈）；`GET /api/exercises/:id` 不含 referenceSteps 字段。
- [ ] **Step 2: 确认失败** → FAIL。
- [ ] **Step 3: 实现 index.ts/routes.ts**（`"scripts": { "dev": "tsx watch src/index.ts", "start": "tsx src/index.ts", "test": "vitest run" }`，依赖 `fastify` `zod` `tsx`）。
- [ ] **Step 4: 确认通过** → PASS。
- [ ] **Step 5: Commit** — `git add -A && git commit -m "feat(server): 无状态检查 API 与静态托管"`

---

### Task 19: web 脚手架 + API 客户端 + 状态管理 + 数学渲染

**Files:**
- Create: `apps/web/package.json`, `apps/web/vite.config.ts`, `apps/web/index.html`, `apps/web/tsconfig.json`, `apps/web/src/main.tsx`, `apps/web/src/App.tsx`, `apps/web/src/api.ts`, `apps/web/src/store.ts`, `apps/web/src/components/Math.tsx`, `apps/web/src/styles.css`
- Test: `apps/web/test/store.test.ts`

**Interfaces:**
- Produces:
  - `api.ts`：`fetchExercises()`、`fetchExercise(id)`、`postCheck(body)`（fetch 封装，错误抛出）
  - `store.ts`（useReducer）：`AppState = { phase:'loading'|'pick'|'work'|'error', exercises?, current?: ExerciseView, proofState?: ProofState, steps: { step: Step; feedback: Feedback[] }[], lastFeedback: Feedback[] }`，action：`loadExercises/openExercise/applyStep(local ok? no)/setChecked/reset` —— applyStep 流程：本地先乐观渲染输入，`postCheck` 成功且 `ok` 才替换 `proofState`，否则保留旧 state 并把 feedback 记入该步
  - `components/Math.tsx`：`<Math tex={string} display?>` 用 `katex.renderToString`（`throwOnError:false`）；`zhStmt(stmt)` 调 proof-core `stmtToZh` 显示中文陈述
- vite dev proxy：`'/api' → 'http://localhost:8787'`（server 端口 8787）。

- [ ] **Step 1: 脚手架 + store 单测**（applyStep 成功/失败两条路径的状态保持）→ FAIL → 实现 → PASS。
- [ ] **Step 2: Commit** — `git add -A && git commit -m "feat(web): 脚手架、API 客户端、做题状态机与 KaTeX 渲染"`

---

### Task 20: web 三栏界面

**Files:**
- Create: `apps/web/src/components/ExerciseCard.tsx`, `TemplatePicker.tsx`, `StepBlock.tsx`, `ProofEditor.tsx`, `FeedbackPanel.tsx`
- Modify: `apps/web/src/App.tsx`
- Test: `apps/web/test/components.test.ts`（@testing-library/react 冒烟）

**Interfaces:**
- `ExerciseCard`（左栏）：题干（Math 渲染 statementZh）、白名单定理名列表、提示按钮（逐级展开 hints[i]，一次点击多展开一级）
- `TemplatePicker`（中栏顶部）：下拉列出 `current.templates`（label + zhPattern）；选中后按 slotSpecs 生成输入表单
- `StepBlock`：单步行——句式中文文本（槽位值高亮）、状态色（绿=ok / 黄=warning / 红=error）、展开显示 feedback 明细与「为什么？」（feedback.hint）
- `ProofEditor`：已提交步骤列表（StepBlock）+ TemplatePicker + 槽位表单 + 「提交本句」按钮 → dispatch applyStep；当前目标显示（proofState.goals 顶部 stmt 的中文渲染）；目标含 `requiresCaseDecl` 时提示「须先声明情况」
- `FeedbackPanel`（右栏）：当前目标卡、每步反馈历史、**E4 边界标注**：凡 feedback 含 `E4_UNVERIFIED_CONTENT` 或步骤引用 unverified 断言，显示「⚠ 此内容未做数值验证」徽标（spec §6 要求）
- 空状态/加载态/服务器错误态：中文文案。

- [ ] **Step 1: 组件冒烟测试**（渲染 ExerciseCard 显示题干与白名单；TemplatePicker 选择句式出现对应槽位输入；StepBlock 红色态渲染错误消息）→ FAIL → 实现 → PASS。
- [ ] **Step 2: 手动验收路径**：`pnpm --filter web dev` + server `dev`，浏览器完成 E9（上确界唯一性，最短题）一遍全绿；故意触发 E2_THEOREM_NOT_ALLOWED 看反馈定位。
- [ ] **Step 3: Commit** — `git add -A && git commit -m "feat(web): 三栏做题界面（题目卡/证明编辑器/反馈面板）"`

---

### Task 21: e2e 冒烟（Playwright，单条路径）

**Files:**
- Create: `e2e/smoke.spec.ts`, `playwright.config.ts`（根目录）
- 根 `package.json` devDep `@playwright/test`，script `"e2e": "playwright test"`

**Interfaces:** e2e：启动 server（webdienst静态构建 + api），流程 = 打开 `/` → 选 E9 → 逐句输入参考证明前 3 步（从 `EXERCISES` 导入数据驱动）→ 断言绿色状态与目标推进 → 输入一步白名单外引用 → 断言红色反馈出现中文消息。数据从 `@proof/curriculum-real` 导入（e2e 运行在 Node 侧）。

- [ ] **Step 1: 写 smoke.spec.ts → 失败（未接线）**
- [ ] **Step 2: `pnpm build && pnpm e2e` 通过**
- [ ] **Step 3: Commit** — `git add -A && git commit -m "test(e2e): 完整做题路径冒烟"`

---

### Task 22: 部署（Ubuntu 24.04 服务器）

**Files:**
- Create: `deploy/proof-practice.service`, `deploy/deploy.md`, `deploy/nginx-or-caddy.md`（可选 Caddy 配置示例）

**内容要点（写入 deploy.md，逐条命令）：**
1. 服务器准备：`sudo apt update && sudo apt install -y nodejs npm`（Node 22 via nodesource 或 apt）+ `corepack enable pnpm`；
2. 拉代码：`git clone <repo> && cd proof-practice && pnpm install && pnpm build`；
3. systemd unit（`deploy/proof-practice.service`）：`ExecStart=/usr/bin/tsx apps/server/src/index.ts`，`WorkingDirectory=/opt/proof-practice`，`Environment=PORT=8787`，`Restart=on-failure`；`systemctl enable --now proof-practice`；
4. 防火墙开端口；原型期 `http://<IP>:8787` 访问；Caddy 反代 + HTTPS 可选段落；
5. 更新流程：`git pull && pnpm install && pnpm build && systemctl restart proof-practice`；
6. 健康检查：`curl -s localhost:8787/api/exercises | head`。

- [ ] **Step 1: 写三个 deploy 文件**
- [ ] **Step 2: 本地演练**：`pnpm build && PORT=8787 pnpm --filter server start` 后 curl 健康检查通过
- [ ] **Step 3: Commit** — `git add -A && git commit -m "docs(deploy): systemd 部署与更新手册"`

---

## 执行说明

- 任务依赖严格线性：Task 2→13（引擎）→ 14→17（题库）→ 18（server）→ 19–20（web）→ 21–22。
- Task 15/16/17 的 Step「迭代槽位细节至全绿」是**内容与引擎的对齐回路**：只允许微调槽位文本（空格、量词写法、谓词名），不允许为让内容通过而削弱引擎前置检查；若发现引擎规则缺失（如 and 形式 conclude、双重否定等价），回到对应引擎任务补规则与测试，再回来对齐。
- 所有测试命令在仓库根执行；每个任务完成必须留下全绿测试与一次提交。
