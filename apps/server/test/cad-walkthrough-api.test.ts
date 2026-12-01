// API 级全程走查验收（计划 Task 4；真 z3 门控）。
// 与 core 的 cad-integration.test（账级）不同：本文件走**完整生产链路**——
// fastify inject → /api/v2/check（形状/白名单校验）→ 真宿主 createCheckerHost →
// tsx 子进程 → 引擎 → 真 z3 CAD。走查例 2 全程（构造 → 嵌套性判断真 z3 判绿 +
// cad-verified → nested_limit → 证毕 OK_PROVED）+ 例 1 前半（反证开枝）。
// 无 z3 → describe.skipIf 全跳（CI 兼容；占位 describe 保证 CI 输出可见性）。
import { describe, it, expect, afterAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import { createCheckerHost } from '../src/checker-host';
import { buildApp } from './app-v2-test-utils';
import type { LedgerState, LedgerStep, Feedback } from '@proof/core';

// 与 checker-child.z3Available 同一探测约定（Z3_PATH 透传一致；判定核心即此差异：
// 判断语句落 E5_NOT_AUDITABLE 多半是子进程没探到 z3，先查这里）
const hasZ3 = spawnSync(process.env.Z3_PATH ?? 'z3', ['--version'], { timeout: 10_000 }).status === 0;

const NESTED = 'app-nested-common'; // 例 2：allowedTheoremFns: ['nested_limit']
const ARCH = 'arch-from-sup';       // 例 1：allowedTheoremFns: ['sup']

describe.skipIf(!hasZ3)('API 级走查：真 z3 全程（例 2 证毕 + 例 1 反证开枝）', () => {
  // 真宿主（生产同款：构造惰性不 spawn，首次 call 拉起 tsx 子进程）注入 buildApp
  const host = createCheckerHost();
  const app = buildApp(host);
  afterAll(() => host.dispose());

  /** init：经 v2 详情路由取引擎初态（生产同源路径，必过路由 ledgerStateShapeOk） */
  async function initialStateOf(id: string): Promise<LedgerState> {
    const res = await app.inject({ method: 'GET', url: `/api/v2/exercises/${id}` });
    expect(res.statusCode).toBe(200);
    return (res.json() as { initialState: LedgerState }).initialState;
  }

  /** 每步经 POST /api/v2/check：断言 HTTP 200 + 协议 ok + 步骤被引擎接受（反馈含 success 级） */
  async function check(id: string, state: LedgerState, step: LedgerStep): Promise<LedgerState> {
    const res = await app.inject({ method: 'POST', url: '/api/v2/check', payload: { exerciseId: id, state, step } });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { ok: boolean; state: LedgerState; feedback: Feedback[] };
    expect(body.ok).toBe(true);
    // 引擎拒绝步骤（E0/E5 等）同样返回协议 ok:true——「步骤真被接受」以 success 反馈为准
    expect(body.feedback.some((f) => f.severity === 'success')).toBe(true);
    return body.state;
  }

  it('例 2 全程：[0,1/n] 构造 → 嵌套性判断（真 z3 判绿+cad-verified）→ nested_limit → 证毕', async () => {
    let st = await initialStateOf(NESTED);
    expect(st.cfg.allowedTheoremFns).toEqual(['nested_limit']);

    // 构造语句：区间列入账，Iₙ.init 黄
    st = await check(NESTED, st, { kind: 'construct', text: 'ints Iₙ=[0,1/n]' });
    expect(st.props['Iₙ.init']!.color).toBe('yellow');

    // 嵌套性 N 声明（灰）
    st = await check(NESTED, st, { kind: 'decl', text: 'lem N = ∀ℕ n, Iₙ₊₁⊂Iₙ' });

    // 判断语句 Iₙ.init ⟹ N：真 z3 CAD 判定——N 升绿 + cad-verified 角标（验收核心）
    st = await check(NESTED, st, { kind: 'judge', premises: ['Iₙ.init'], conclusion: 'N' });
    expect(st.props['N']!.color).toBe('green');
    expect(st.props['N']!.badge).toBe('cad-verified');

    // 闭区间套函数：a→(∀n∈ℕ, a∈Iₙ) 继承 N 绿
    st = await check(NESTED, st, {
      kind: 'theoremFn', fn: 'nested_limit', args: ['ints Iₙ'], outVar: 'a', premises: ['N'],
    });
    expect(st.props['a.r']!.color).toBe('green');

    // 证毕：结论组（开形成员 ∀ℕ n, a∈Iₙ）与 a.r 输出模板 α 同形 → OK_PROVED
    const res = await app.inject({
      method: 'POST', url: '/api/v2/check', payload: { exerciseId: NESTED, state: st, step: { kind: 'qed' } },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { ok: boolean; feedback: Feedback[] };
    expect(body.ok).toBe(true);
    expect(body.feedback[0]!.code).toBe('OK_PROVED');
  }, 60_000);

  it('例 1 前半：声明结论/反设 → refute 开枝（S 蓝 + x0 激活 + 分支帧立起）', async () => {
    let st = await initialStateOf(ARCH);
    expect(st.cfg.allowedTheoremFns).toEqual(['sup']);

    // 结论命题 T（灰）与反设命题 S（含 *x0 新变量）
    st = await check(ARCH, st, { kind: 'decl', text: 'lem T = (ℝ x) ∃ℕ n, x<n' });
    expect(st.props['T']!.color).toBe('gray');
    st = await check(ARCH, st, { kind: 'decl', text: 'lem S = (ℝ *x0) ∀ℕ n, x0≥n' });

    // 翻译-反证 → 分支帧立起、S 蓝入分枝作用域、x0 激活
    st = await check(ARCH, st, { kind: 'refute', target: 'T', negate: 'S' });
    expect(st.props['S']!.color).toBe('blue');
    expect(st.vars['x0']!.active).toBe(true);
    expect(st.refutationTarget).toBe('T');
    expect(st.branch).not.toBeNull();
    expect(st.branch!.propIds).toEqual(['S']);
    expect(st.branch!.newVars).toEqual(['x0']);
  }, 60_000);
});

describe.skipIf(hasZ3)('无 z3 环境', () => {
  it('API 级真求解器走查被门控跳过（本占位保证 CI 输出可见性）', () => { expect(true).toBe(true); });
});
