# 命题自然化与等价变体 — 实施计划

> 提案：`docs/提案-命题自然化与等价变体.md`（opus 只读分析，探针实证）。
> 拍板（2026-12-04）：① B2 做**逐原子放松**（2^k 变体，注册表最大 k=2）；② 第二部分 p、r 都二分 + boundShape 认指标形（推翻裁决 #10「输出不二分」）；③ B6 ∩ 交换与渲染改进一起做；④ 提案「本次不改」各条维持不动。

## Global Constraints

- **零回归**：既有非目标路径行为不变；全量测试绿（core 293+1skip 基线 / curriculum 53 / web 38 / server 43+2skip）。
- **健全性方向**：桥接只接受「数学上更强或真等价」的写法；≤/< 放松**只挂定理函数前提关**（`applyTheoremFn` + `applyJudgedFn` 前提侧），绝不进 `matchEstablished`/`judge`/`supLeastMatch`/`negationPair`/`contradiction`。判定型**结论侧**不放宽。
- **前端零判定逻辑**：渲染改进只动 `pretty.ts`，不动 web 组件（web 测试若有文本快照随之更新）。
- 规格 `docs/v2-语句格式与判定规格.md`（§2 第四轮裁决表新增 #11–#15、§6.0、§3.6 5.1.1）与架构指南 `docs/v2-判定逻辑架构与扩展指南.md` 同步；每任务提交信息写明对应桥接编号。
- 提交信息末尾 `Co-Authored-By: Claude Code <noreply@anthropic.com>`。
- 工作区：git worktree（分支 `worktree-naturalization`，基于 main @ a21029c）。

## 顺序与依赖

```
T1 B1 ℕ* 归一（全局健全）     ─┐
T2 B4 ∃∈ 解析 + B5 aₘ 下标族  ─┼─► T3 输出二分 + boundShape（第二部分）
                               │     └─► T4 B2 逐原子放松 + B3 数列双形（前提关）
                               │           └─► T5 B6 ∩ 交换（全局比较器）
                               │                 └─► T6 渲染 R1–R5（pretty.ts）
```

T1/T2 无依赖可先行；T3 改 theorems.ts + audit.ts；T4 改 theoremfn.ts + theorems.ts（与 T3 同文件不同处，顺序执行避免冲突）；T5 改 matcher.ts；T6 只改 pretty.ts + 测试。

---

## Task 1：B1 ℕ* 归一（NatPos 与 Nat 同等 canonQuant）

**文件**：`packages/proof-core/src/v2/audit.ts`

`canonQuant`（audit.ts:72-91）当前只对 `s.sort === 'Nat' || s.sort === 'Int'` 归一，`NatPos` 漏网——`∀ℕ* n` 原样保留 `sort: NatPos`，与 `∀ℕ n` 在 matcher.ts:104 因排序不同判不等。

**改动**：
1. audit.ts:76 条件加 `'NatPos'`：`if (s.sort === 'Nat' || s.sort === 'NatPos' || s.sort === 'Int')`。
2. audit.ts:77 setName 映射：`const setName = s.sort === 'Int' ? 'ℤ' : 'ℕ';`（Nat/NatPos → ℕ）。
3. canonQuant 注释补一行：NatPos 与 Nat 同归一（引擎语义 ℕ=ℕ*={1,2,…}，pin #1；SMT 层 `INT_SORTS` 早已同等——见 smt-translate.ts:68）。

**依据**：canonQuant 本就是「同一命题两种写法归一」的归属地；同文件 `NAT_TRIVIAL=['Nat','NatPos']`、`NAT_FAMILY`、`smt-translate INT_SORTS`、`pretty SORT_ZH` 都把 ℕ* 当 ℕ 的另一写法。探针 p11：两种写法译出同一 SMT，CAD 结果不变。

**测试**（`test/v2/audit.test.ts` 新增 describe「B1 ℕ* 归一」）：
- `matchEstablished(canon(∀ℕ n, le(aₙ,M)), [F(canon(∀ℕ* n, le(aₙ,M)))])` 非 null（∀ 形）。
- ∃ 形：`∃ℕ* n, P` 与 `∃ℕ n, P` canon 后 α-equal。
- 对照：`∀ℝ n` 与 `∀ℕ n` **不**互认（排序 Int/Real 仍区分）。
- `test/v2/theoremfn.test.ts` 新增 ⒘：数列 sup 前提 `(∃ℝ M, ∀ℕ* n, aₙ≤M)` 蓝 → ok，s.p/s.r 蓝。
- **副作用钉**：qed 不经 canon（qed.ts 用原始 alphaEqualSym）——加一条注释说明「结论组写 ∃ℕ* 而学生写 ∃ℕ 仍不过，另案裁决」，**不改 qed**。

**文档**：规格 §2 第四轮裁决表新增 **#11**：NatPos 归一（全局，含判断语句/矛盾语句互认）；§6.0 无需改。

---

## Task 2：B4 ∃∈ 解析修正 + B5 `aₘ` 下标族

**文件**：`packages/proof-core/src/v2/parse.ts`

**B4**（parse.ts:253）：`x∈S` binder 对 ∀/∃ 一律产 `implies`——`∃t∈A, P` 读作「∃t, t∈A ⟹ P」，空洞化恒真，且与 canonQuant 对 typed `∃ℕ n` 的合取形不可比。改为按 quant 分流：
```ts
// ∀ 形：限制作前件（全称弱化，保持健全）；∃ 形：限制作合取（存在强化，防空洞真）
body: quant === 'forall'
  ? { kind: 'implies', antecedent: guard, consequent: body }
  : { kind: 'and', parts: [guard, body] }
```
与 spec/架构指南钉死的「∃ 绝不能前件化」一致（audit.ts canonQuant ∃ 分支同款）。

**B5**（parse.ts:289-293）：学生写 `aₘ` → `未知变量「aₘ」`，Cauchy 条件在 UI 写不出。在「后继下标约定」旁增加「同基名异指标」：
```ts
// 同基名异指标：Xₘ（ᵢ 下标字母）若 Xₙ 在账本 → 以 Xₙ 的排序放行（与 theorems.ts tpl 的
// SUB_TAIL 残留规则同款：aₘ 与 aₙ 是同族通项、指标不同）
const baseSub = name.replace(/[ₐ-ₜ]$/, 'ₙ');
if (baseSub !== name && this.sortOfName(baseSub) !== null) return { kind: 'var', name, sort: this.sortOfName(baseSub)! };
```
注意与后继规则 `ₙ₊₁` 的顺序：先试 `ₙ₊₁` 再试异指标（`aₙ₊₁` 不该被异指标规则吃掉——`ₙ₊₁` 尾是 `₁` 不在 `[ₐ-ₜ]`，实际不冲突，但保持先后）。

**测试**（`test/v2/parse.test.ts`）：
- `∃t∈A, t>0`（A:RSet）解析为 `exists t:Real, and[in(t,A), gt(t,0)]`。
- `∀t∈A, t>0` 仍解析为 `forall t:Real, implies[in(t,A), gt(t,0)]`（不变）。
- `∃n∈ℕ, aₙ>s-1`（aₙ:Seq）解析为 `exists n:Real(?), and[in(n,ℕ), gt(aₙ, s-1)]`——注意 elemSort：SET_ELEM_SORT 对 ℕ 的元素排序是什么就断言什么（读 parse.ts SET_ELEM_SORT 表，ℕ→Nat），canonQuant(Nat) 合取化后与 typed `∃ℕ n` **完全同形**（断言 α-equal）。
- `aₘ` 可解析（env 含 aₙ:Seq）；`aₘ` 在 env 无 aₙ 时仍报未知变量；`aₙ₊₁` 后继规则不受影响。
- `test/v2/theoremfn.test.ts` 新增 ⒙：cauchy 判定型——`lem P = ∀ℝ ε>0, ∃ℕ N, ∀ℕ n, ∀ℕ m, n>N ∩ m>N ⟶ abs(aₙ-aₘ)<ε` 声明通过（不再未知变量）且 `applyJudgedFn(cauchy, 'Q', 'P', ['aₙ'])` ok（Q = `∃ℝ a, lim(aₙ)=a`）。用 noAuditor——cauchy 是判定型纯模板匹配。

**文档**：规格 §3.1 记号 / §6.0 新增 **#12**（∃∈ 合取化）与 **#13**（下标族放行）；架构指南 §1 parse 段同步。

---

## Task 3：输出二分 + boundShape 认指标形（第二部分）

**文件**：`packages/proof-core/src/v2/theorems.ts`、`packages/proof-core/src/v2/audit.ts`

**theorems.ts**：sup/inf 的 `outputs` 按参数排序二分（与条件模板写法对称）：
- sup 数列分支：`p = ∀ℕ n, {A}≤{out}`，`r = ∀ℝ b>0, ∃ℕ n, {A}>{out}-b`
- sup 集合分支：不变（`p = ∀ℝ t, t∈{A} ⟶ t≤{out}`，`r = ∀ℝ b>0, ∃ℝ t, t∈{A} ∩ t>{out}-b`）
- inf 对偶（`≥`、`<`）。
- 改写 isSeqArg 注释（theorems.ts:63-68）：裁决 #10 原注「输出命题不二分」→ 删除，改为「输出亦二分（裁决 #14），boundShape 认指标形」。

**audit.ts `boundShape`**（audit.ts:208-227）新增两个分支：
- implies 分支扩展：前件 `in(v, ℕ)`（v=量词变量，ℕ 内建数集）且结论 `le(T, X)`，T 是 sort=Seq 的变量 → `{set: T, bound: X}`（canon 后的指标形 `∀n∈ℝ, n∈ℕ ⟹ aₙ≤s`）。
- 裸原子分支扩展：`le(T:Seq, X)` → `{set: T, bound: X}`（未 canon 的 `∀ℕ* n, aₙ≤X`——T1 后 NatPos 已 canon，但直接调用时仍可能裸形）。
- 集键取序列项 `aₙ` 本身（成员形 `in(t, aₙ)` 的集键也是 `aₙ` Term，交叉配对可行——探针 p4d 四种组合全通）。

**测试**：
- `test/v2/theoremfn.test.ts`：改 ⑫（数列 sup s.p 断言改为指标形 `forall n:Nat, le(aₙ, s)`；新增 s.r 断言 `forall b:Real, implies(gt(b,0), exists n:Nat, gt(aₙ, s-b))`——注意 s.r 模板 `∀ℝ b>0` 解析为 implies（前件 `b>0`），断言用解析后的实际 AST）；改 ⑯（inf 镜像同款）。
- `test/v2/audit.test.ts` 新增 describe「boundShape 指标形」：supLeastMatch 四种交叉组合（指标 s.p + 指标 U / 指标 + 成员 / 成员 + 指标 / 成员 + 成员）各一例 → 均 `s≤x0` 命中；对照：`le(t, X)` 第一参为非 Seq 变量仍走原分支。
- 新增账级用例 ⒚：`seq aₙ` → `(ℝ *M) ∀ℕ n, aₙ≤M` 蓝 → sup → `s.p`（指标形）作 mono_bounded 的有界条件 + `MB = ∀ℕ n, aₙ≤aₙ₊₁` 蓝 → mono_bounded ok，`L.r` 蓝（探针 p8 下游①）。
- ⒛：sup 后 `s.r ⟹ lem M1 = (ℕ *n) aₙ>s-1` 走 judge 结构通道命中（探针 p8 下游③）——放 `test/v2/walkthrough.test.ts` 或 judge.test（选一处，用 noAuditor 走结构通道）。

**文档**：规格 §2 第四轮新增 **#14**（输出二分 + boundShape 指标形；注明推翻 #10 的「输出不二分」及其理由：boundShape 扩展 6 行即认指标形，指标形输出在数列场景才有下游）；§3.6 5.1.1 输出行改写为数列/集合两分支；架构指南 §8.6 同步。

---

## Task 4：B2 逐原子放松 + B3 数列双形

**文件**：`packages/proof-core/src/v2/theoremfn.ts`、`packages/proof-core/src/v2/theorems.ts`

**B2 逐原子放松**（theoremfn.ts 前提关 :84-:100）：
- 新增辅助 `relaxVariants(stmt): Stmt[]`（放 theoremfn.ts 或 audit.ts 导出——建议 audit.ts，因 applyJudgedFn 也要用）：对输入 AST 做**极性感知**的逐原子替换——收集所有正位置（量词体、∩/∪ 各支、`⟹` 右侧）的 `le`/`ge` 原子，生成 2^k 个变体（k=该原子数；k=0 → `[原式]`），每个变体把其中一子集的 `le→lt`、`ge→gt`。上限：k≤4（注册表最大 k=2；超出只生成原式+全严格两档）。
- 极性跟踪：`¬` 之下、`⟹` 左侧为负位置，不替换（负位置替换削弱命题，不健全）。
- `applyTheoremFn` 步骤③：`cond` 单模板 → `variants = relaxVariants(canonQuant(condStmts[i]))`；`carried = variants.some(v => matchEstablished(v, poolFacts, st) !== null)`；承载者收集同样对 variants 取 some。
- `applyJudgedFn`：**前提侧**（:170）同样放宽；**结论侧**（:173）锚定 cp，**不放宽**。

**B3 数列双形**（theorems.ts）：`conditions` 返回 `Stmt[][]`（外层 AND，内层 OR）。sup 数列分支条件①写 `[tpl(指标形), tpl(成员形)]`；`theoremfn.ts` 前提关对内层取 some（与 B2 变体合并后去重）。需要同步改 `TheoremFnDef.conditions` 类型 + `buildConditions` + 所有定理的 conditions 写法（全部改成返回数组包裹）。

**测试**（`test/v2/theoremfn.test.ts` 新增）：
- ⒛-B2 系列：
  - `aₙ<M`（单原子严格）→ ok 且颜色跟随承载者（蓝→蓝）。
  - wei `m<aₙ ∩ aₙ<M`（双原子全严格）→ ok。
  - wei 混合形 `m<aₙ ∩ aₙ≤M`（**逐原子**覆盖）→ ok（这是逐原子 vs 全严格的分水岭用例）。
  - inf `aₙ>M` → ok。
  - mono_bounded 条件② `aₙ<aₙ₊₁`（严格递增）→ ok。
  - 对照（健全性钉）：cauchy `≤ε` 仍 E2（模板是 `<`，不反向放宽）。
  - 对照：判定型结论侧严格（conv_bounded 结论写 `m<aₙ ∩ aₙ<M`）仍 E2。
  - 极性钉：模板含负位置 le（人为构造一个 TheoremFnDef 测试夹具）不生成 lt 变体。
- ⒛-B3 系列：成员形式数列 sup 前提 → ok（B3）。
- audit.test 新增 describe「relaxVariants」：单原子 → 2 变体；双原子 → 4 变体；极性（neg 下 le 不动）；k=0 → 1 变体。

**文档**：规格 §2 第四轮新增 **#15**（B2 逐原子 + B3 双形），§3.5 前提关段同步；架构指南 §8.6。

---

## Task 5：B6 ∩ 交换（全局比较器无序匹配）

**文件**：`packages/proof-core/src/matcher.ts`

`alphaStmt` 的 and/or 分支（matcher.ts:89-93）当前有序比较。改为无序匹配（同长度，贪心/回溯配对）：
```ts
case 'and':
case 'or': {
  const bb = b as typeof a;
  if (a.parts.length !== bb.parts.length) return false;
  return matchUnordered(a.parts, bb.parts, (x, y) => alphaStmt(x, y, m, symRel));
}
```
`matchUnordered` 用简单回溯（parts 规模小，≤4）。**保持 α 映射一致**：配对时 m 是同一个映射对象，回溯失败须回滚 m 中新增的绑定（读 matcher.ts 的 m 类型与回滚语义——若是 Map 需记录快照；若纯函数返回新映射需改写）。**这是本任务最大风险点**：实现者须先读 alphaStmt 的 m 传递方式，写对回滚；测试须含「配对失败后回滚再配对成功」的用例。

**注意**：`negationPair`、`canonQuant` ∃ 分支（`and[guard, body]`）也经 alphaEqualSym——canonQuant 产出的 `and` 两支无序匹配后，`∃t∈A, P` 与 `∃t, P ∩ t∈A` 互认（合理）。

**测试**（`test/matcher.test.ts`）：
- `and[P,Q] ≡ and[Q,P]`；三支 `and[P,Q,R] ≡ and[R,P,Q]`。
- or 同款。
- 对照：长度不同仍不等；`and[P,Q]` vs `and[P,P']`（Q≠P'）不等。
- 负例（回滚正确性）：构造需要先错配再回溯的场景（如 target `and[∀x P(x), ∀x Q(x)]` vs fact `and[∀y Q(y), ∀y P(y)]` 量词变量名不同——配对须传 α 昘射一致）。
- judge.test：判断语句前提含 ∩ 交换的命题匹配一例；contradiction.test：矛盾语句两侧 ∩ 交换互认一例（确认无副作用）。
- theoremfn.test：wei `aₙ≤M ∩ m≤aₙ` → ok；conv_bounded 结论 `aₙ≤M ∩ m≤aₙ` → ok。

**文档**：规格 §2 第四轮新增 **#16**；§6.0 规则 1-3 处补「∩/∪ 无序」；架构指南 §1 matcher 段。

---

## Task 5+1（同任务合并执行，独立提交）：渲染 R1–R5

**文件**：`packages/proof-core/src/v2/pretty.ts`、`packages/proof-core/test/v2/pretty.test.ts`、`apps/web/test/*.test.tsx`（文本快照）

- **R1**：`forall v:Real` 且体为 `implies(atom rel(v, num), X)` 且 v 不在关系另一侧 → `∀v>0, X`（渲染 `∀b>0, ∃n∈ℕ, aₙ>s-b`）。`exists` 同款（如 `∃ℝ b>0`）。
- **R3**：`forall v` 体为 `implies(in(v, S), P)` → `∀v∈S, P`（折回 binder）。
- **R4**：相邻同排序量词合并：`∀x∈ℝ,(∀y∈ℝ,(P))` → `∀x,y∈ℝ,(P)`。
- **R5**：量词体为单原子时去外层括号：`∀n∈ℕ,(aₙ≤s)` → `∀n∈ℕ, aₙ≤s`。
- **R2**：binop 在关系原子顶层 / abs 内层省括号：`(s-b)` → `s-b`、`|(aₙ-aₘ)|` → `|aₙ-aₘ|`、`(2·n)>M` → `2·n>M`。
- R6 链式 ≤ 不做。
- 实现约束：只动 `termPretty`/`stmtPretty`，不改 AST；R1/R3/R4 的识别要保守（识别不出就保持原渲染，不崩）。

**测试**：
- pretty.test：每个 R 至少正例 + 对照（不满足识别条件时输出不变）；`∀b∈ℝ,(b>0 ⟶ ∃n∈ℕ,(aₙ>(s-b)))` → `∀b>0, ∃n∈ℕ, aₙ>s-b`。
- web 测试快照（`apps/web/test/`）若有公式文本断言，随之更新（先跑一遍看哪些红）。
- e2e 不动（v2-walkthrough.spec 不含公式文本断言——提案 2.5 已核）。

---

## Task 7（收尾，独立提交）：文档同步 + 全量验证

- 规格文档各节按 T1–T5 的「文档」项落实（可随各任务提交，此处查漏）；
- 架构指南各段同步；
- `pnpm -r test` + `pnpm -r build` 全绿；
- 真服务栈冒烟：用户三步流（`seq aₙ` → `lem B = ∃ℝ M, ∀ℕ n, aₙ≤M` → sup）+ 变体（`∀ℕ* n`、`aₙ<M`、成员形式）各跑一遍 `/api/v2/lab/check`，确认全通过；
- 更新项目记忆。

---

## 验收标准（整计划）

1. 用户点名两类变体判对：`∀ℕ* n`、`aₙ<M`（含具体上界 `(ℝ *x0) … aₙ<x0`）。
2. sup/inf 数列分支输出显示 `∀n∈ℕ, aₙ≤s` / `∀b>0, ∃n∈ℕ, aₙ>s-b`（R1+R5+R2 后）。
3. 全量测试绿；真服务栈冒烟通过。
4. 文档与代码一致；提案中「本次不改」各条维持原状（有对照测试钉住 cauchy `≤ε`、结论侧严格、混合形——注意混合形按拍板①改为**接受**）。
