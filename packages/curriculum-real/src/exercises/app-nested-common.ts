// E10: 用闭区间套定理求具体区间列 [0, 1/n] 的公共点
import { ex, fa, atom, vr, itv, num, bin, ap } from '@proof/core';
import { defineExercise } from './define';

export const appNestedCommon = defineExercise({
  id: 'app-nested-common',
  title: '用闭区间套定理求区间列 [0, 1/n] 的公共点',
  statement: ex('c', 'Real', fa('n', 'Nat', atom('属于', vr('c', 'Real'), itv(num('0'), bin('div', num('1'), vr('n', 'Nat')))))),
  whitelistTheoremIds: ['nested_intervals'],
  templateIds: [
    'take_any', 'assume_stmt', 'choose_witness', 'let_def', 'claim_stmt', 'suffices',
    'conclude_stmt', 'cite_theorem', 'obtain_exists', 'note_calc', 'assume_not',
    'contradiction_end', 'cases_stmt', 'case_decl', 'qed_step', 'let_recursive',
  ],
  hints: [
    '递归定义区间列 Iₙ=[0, 1/n]。',
    '验证它构成闭区间套（嵌套且长度趋于 0）。',
    '直接引用闭区间套定理即得公共点。',
  ],
  referenceSteps: [
    { templateId: 'let_recursive', slots: { var: 'I', sort: 'IntSeq', init: 'I₁=[0, 1]', step: 'Iₙ₊₁=[0, 1/(n+1)]' } },
    { templateId: 'note_calc', slots: { eq: '为闭区间套(I)' } },
    { templateId: 'cite_theorem', slots: { thm: 'nested_intervals', args: 'I', claim: '∃c:Real, ∀n:Nat, 属于(c, I 的第 n 项)' } },
    { templateId: 'obtain_exists', slots: { var: 'c', stmt: '∀n:Nat, 属于(c, I 的第 n 项)' } },
    { templateId: 'conclude_stmt', slots: { stmt: '∀n:Nat, 属于(c, [0, 1/n])' } },
  ],
  mistakes: [
    {
      steps: [
        { templateId: 'let_recursive', slots: { var: 'I', sort: 'IntSeq', init: 'I₁=[0, 1]', step: 'Iₙ₊₁=[0, 1/(n+1)]' } },
        { templateId: 'cite_theorem', slots: { thm: 'nested_intervals', args: 'I', claim: '∃c:Real, ∀n:Nat, 属于(c, I 的第 n 项)' } },
      ],
      expectCodes: ['E2_PRECONDITION_MISSING'],
      note: '未验证区间套条件就引用闭区间套定理',
    },
  ],
});

void ap;
