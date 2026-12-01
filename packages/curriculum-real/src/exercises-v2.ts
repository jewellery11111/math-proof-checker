// v2 占位题数据（spec §8.2，裁决 Q5）：三道题 + LedgerConfig 注册表。
// 供 server（v2 API 路由）与 UI 消费：initV2Exercise(id) = initLedger(cfg)。
// 硬约束（终审交接③）：结论组成员必须与定理输出模板逐字 α 同形——
// app-nested-common 的开形成员即 nested_limit 输出模板 `∀ℕ n, a∈Iₙ`（a 为自由变量，
// α 匹配 a.r 的断言闭包），证毕审计才能通过。
import { fa, ex, lt, gt, eqS, andS, inA, vr, num, initLedger } from '@proof/core';
import type { LedgerConfig, LedgerState } from '@proof/core';

export interface ExerciseV2 {
  id: string;
  title: string;
  statementZh: string;
  cfg: LedgerConfig; // conditionGroups / conclusionGroups / allowedTheoremFns
}

// 例 1：用确界原理证明阿基米德性质。结论 ∀x∃n x<n（与 T14 走查一致）；
// arc 禁用——正是考点。
const archFromSup: ExerciseV2 = {
  id: 'arch-from-sup',
  title: '用确界原理证明阿基米德性质',
  statementZh: '对任意实数 x，存在自然数 n 使 x < n。',
  cfg: {
    conditionGroups: [],
    conclusionGroups: [[fa('x', 'Real', ex('n', 'Nat', lt(vr('x', 'Real'), vr('n', 'Nat'))))]],
    allowedTheoremFns: ['sup'],
  },
};

// 例 2：用确界原理证明 √2 的存在性。结论 ∃x (x>0 ∧ x²=2)；pow AST 按 C1 修复后的
// matcher 已支持。
const appSqrt2: ExerciseV2 = {
  id: 'app-sqrt2',
  title: '用确界原理证明 √2 的存在性',
  statementZh: '存在正实数 x 使 x² = 2。',
  cfg: {
    conditionGroups: [],
    conclusionGroups: [
      [
        ex(
          'x',
          'Real',
          andS(
            gt(vr('x', 'Real'), num('0')),
            eqS({ kind: 'pow', base: vr('x', 'Real'), exp: num('2') }, num('2')),
          ),
        ),
      ],
    ],
    allowedTheoremFns: ['sup'],
  },
};

// 例 3：用闭区间套定理求 [0,1/n] 的公共点。结论为**开形成员式**（a 为自由变量），
// 与 nested_limit 输出模板 `∀ℕ n, a∈Iₙ` 逐字同形（终审交接③）。Iₙ 由构造语句创建，
// 嵌套性由学生经判断语句/注意语句确立，故无条件组。
const appNestedCommon: ExerciseV2 = {
  id: 'app-nested-common',
  title: '用闭区间套定理求区间列的公共点',
  statementZh: '求区间列 Iₙ = [0, 1/n] 的公共点（即存在实数 a 属于每一个 Iₙ）。',
  cfg: {
    conditionGroups: [],
    conclusionGroups: [[fa('n', 'Nat', inA(vr('a', 'Real'), vr('Iₙ', 'IntvSeq')))]],
    allowedTheoremFns: ['nested_limit'],
  },
};

const REGISTRY: ExerciseV2[] = [archFromSup, appSqrt2, appNestedCommon];

export function listV2Exercises(): ExerciseV2[] {
  return REGISTRY;
}

export function getV2Exercise(id: string): ExerciseV2 | undefined {
  return REGISTRY.find((e) => e.id === id);
}

export function initV2Exercise(id: string): LedgerState {
  const ex0 = getV2Exercise(id);
  if (!ex0) throw new Error(`未知 v2 题目：${id}`);
  return initLedger(ex0.cfg);
}
