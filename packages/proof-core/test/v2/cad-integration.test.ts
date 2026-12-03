// Task 8 验收门：真 z3 账级集成（spec §10 例 2 全程 + 交接⑦规则 7 端到端）。
// 真机无 z3 → describe.skipIf 全跳（无 z3 占位 describe 保证 CI 输出可见性）；
// 有 z3 → 必须全绿（部署手册 z3 安装段见 deploy/deploy.md §7）。
import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { atom, fa, vr } from '../../src/statement';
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
      conclusionGroups: [[
        // 交接③核销（α 一致）：结论组成员 = nested_limit 输出模板 a.r 的实际 AST——
        // ∀ℕ n, a∈Iₙ（a 是函数产出的账本点，自由出现）。简报原稿的 ∃a 包装与 a.r 断言闭包
        // 差一个约束 binder，alphaEqualSym 不剥尾部量词；按简报括注「以实际 AST 为准」对齐。
        fa('n', 'Nat', atom('in', vr('a', 'Real'), vr('Iₙ', 'IntvSeq'))),
      ]],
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
    // spec §7.5 + §10 例 2 步骤 3：CAD 判定成立的原灰结论升绿 + `CAD已验证` 角标
    //（黄前提 Iₙ.init 只作染色下限，Z3 unsat 本身把 N 抬到绿）
    expect(st.props['N']!.color).toBe('green');
    expect(st.props['N']!.badge).toBe('cad-verified');
    // 弱化版闭区间套函数：a→(∀n∈ℕ, a∈Iₙ) 继承 N 绿
    run({ kind: 'theoremFn', fn: 'nested_limit', args: ['ints Iₙ'], outVar: 'a', premises: ['N'] });
    expect(st.props['a.r']!.color).toBe('green');
    // 证毕：结论组中 a.r 绿（AST 已按实际输出模板对齐，见 conclusionGroups 注）
    const r = checker.step(st, { kind: 'qed' });
    expect(r.ok).toBe(true);
    expect(r.feedback[0]!.code).toBe('OK_PROVED');
  });

  it('健全性回归：数列指标形式上界命题注意后保持黄（CAD 对函数语义对象 refuse，永不误判绿）', () => {
    // ∃ℝ M, ∀ℕ n, aₙ≤M 对任意数列不是永真式（aₙ=n 无界即反例）。曾因 aₙ 被压成单个
    // Real 常量（指标消失、量词空壳化）被 CAD 错判 holds → notice 误染绿 + CAD已验证。
    // 修复后翻译 refuse → unknown → 黄（与成员形式 t∈aₙ 的既有 refuse 行为一致）。
    const checker = createLedgerChecker(createZ3Auditor({ timeoutMs: 3000 }));
    let st: LedgerState = initLedger({ conditionGroups: [], conclusionGroups: [], allowedTheoremFns: ['sup'] });
    const run = (step: LedgerStep): void => {
      const r = checker.step(st, step);
      if (!r.ok) throw new Error(`${step.kind}: ${JSON.stringify(r.feedback)}`);
      st = r.state!;
    };
    run({ kind: 'construct', text: 'seq aₙ' });
    run({ kind: 'decl', text: 'lem B = ∃ℝ M, ∀ℕ n, aₙ≤M' });
    run({ kind: 'notice', prop: 'B' });
    expect(st.props['B']!.color).toBe('yellow');
    expect(st.props['B']!.badge).toBeNull();
    // 同类残余洞：aₙ∈ℝ 曾因 in(·,ℝ) 恒真捷径无条件 true 而误判绿——首参须整体实值
    run({ kind: 'decl', text: 'lem C = aₙ∈ℝ' });
    run({ kind: 'notice', prop: 'C' });
    expect(st.props['C']!.color).toBe('yellow');
    expect(st.props['C']!.badge).toBeNull();
    // 捷径准入的两处残余（收口复审真 z3 复现）：数集常量 ℕ∈ℝ、对象指数 2**aₙ∈ℝ
    run({ kind: 'decl', text: 'lem C2 = ℕ∈ℝ' });
    run({ kind: 'notice', prop: 'C2' });
    expect(st.props['C2']!.color).toBe('yellow');
    expect(st.props['C2']!.badge).toBeNull();
    run({ kind: 'decl', text: 'lem C3 = 2**aₙ∈ℝ' });
    run({ kind: 'notice', prop: 'C3' });
    expect(st.props['C3']!.color).toBe('yellow');
    expect(st.props['C3']!.badge).toBeNull();
  });

  it('例 2 变体（交接⑦）：规则 7 存在引入端到端——非空前提经事实 1∈ℕ 消解', () => {
    // 简版：ℕ 非空事实 + sup 走查步 7 的结构已由 walkthrough.test（例 1）覆盖；
    // 此处以真 Z3 在场补「sup 前提关接受」：有上界（U）+ 非空（N1 经规则 7 存在引入，见证 1）。
    // U 取 notice 通道确立（不经过 judge——反设 S 在真求解器下确实 UNSAT，judge 的前提 SAT 防护
    // 会按设计正确拒绝它，反证分枝的假设豁免属后续计划范围，不在本任务擅改）。
    const checker = createLedgerChecker(createZ3Auditor({ timeoutMs: 3000 }));
    let st: LedgerState = initLedger({ conditionGroups: [], conclusionGroups: [], allowedTheoremFns: ['sup'] });
    const run = (step: LedgerStep): LedgerState => {
      const r = checker.step(st, step);
      if (!r.ok) throw new Error(`${step.kind}: ${JSON.stringify(r.feedback)}`);
      st = r.state!;
      return st;
    };
    // 反设声明 + 经典否定互否（结构通道，无审计）：真求解器在场的账级回归
    run({ kind: 'decl', text: 'lem S = (ℝ *x0) ∀ℕ n, x0≥n' });
    run({ kind: 'decl', text: 'lem T = (ℝ x) ∃ℕ n, x<n' });
    run({ kind: 'refute', target: 'T', negate: 'S' });
    run({ kind: 'decl', text: 'lem N1 = 1∈ℕ' });
    run({ kind: 'notice', prop: 'N1' });
    // 1∈ℕ（numeral）：numeral 落 Real 域，in(·,ℕ) 翻译器保守 refuse → unknown → 保持黄
    //（简报区间断言：真 z3 判 holds → 绿 / unknown → 黄 两可；实测落黄——永不误判绿方向）
    expect(['yellow', 'green']).toContain(st.props['N1']!.color);
    // sup 前提关端到端（例 1 步骤 7 同构）：有上界 U + 非空 N1（规则 7，见证 1）
    run({ kind: 'decl', text: 'lem U = ∃ℝ M, ∀ℕ t, t≤M' });
    run({ kind: 'notice', prop: 'U' });
    expect(['yellow', 'green']).toContain(st.props['U']!.color);
    run({ kind: 'theoremFn', fn: 'sup', args: ['set ℕ'], outVar: 's', premises: ['U', 'N1'] });
    expect(st.vars['s']!.active).toBe(true);
    // 输出继承前提色（U 与 N1 中较高者）；前提关「接受」本身即本断言的承重点
    expect(['yellow', 'green']).toContain(st.props['s.p']!.color);
    void run;
  });
});

describe.skipIf(hasZ3)('无 z3 环境', () => {
  it('真求解器测试被门控跳过（本占位保证 CI 输出可见性）', () => { expect(true).toBe(true); });
});
