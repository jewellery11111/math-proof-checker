// E7: 用确界原理证明阿基米德性质（阿基米德性质在本题白名单外——这正是考点）
import { fa, ex, lt, vr } from '@proof/core';
import { defineExercise } from './define';

export const archFromSup = defineExercise({
  id: 'arch-from-sup',
  title: '用确界原理证明阿基米德性质',
  statement: fa('x', 'Real', ex('n', 'Nat', lt(vr('x', 'Real'), vr('n', 'Nat')))),
  whitelistTheoremIds: ['supremum_principle', 'sup_least_on_nat', 'sup_lt_not_bound', 'nat_bound_up', 'sup_upper_bound'],
  templateIds: [
    'take_any', 'assume_stmt', 'choose_witness', 'let_def', 'claim_stmt', 'suffices',
    'conclude_stmt', 'cite_theorem', 'obtain_exists', 'note_calc', 'assume_not',
    'contradiction_end', 'cases_stmt', 'case_decl', 'qed_step', 'obtain_sup',
  ],
  hints: [
    '反设「∀n∈ℕ, x≥n」，即 x 是 ℕ 的上界。',
    'ℕ 非空且有上界，用确界原理得到 s=sup ℕ。',
    's−1<s 不是上界，故存在 m∈ℕ 使 m>s−1，于是 m+1>s 且 m+1≤x，导出 x>s 与 s≤x 矛盾。',
  ],
  referenceSteps: [
    { templateId: 'take_any', slots: { var: 'x', sort: 'Real' } },
    { templateId: 'assume_not', slots: { stmt: '∀n:Nat, x≥n' } },
    { templateId: 'let_def', slots: { var: 'A', expr: 'ℕ' } },
    { templateId: 'claim_stmt', slots: { stmt: '非空(ℕ)' } },
    { templateId: 'suffices', slots: { stmt: '∃x0:Real, 属于(x0, ℕ)' } },
    { templateId: 'note_calc', slots: { eq: '属于(1, ℕ)' } },
    { templateId: 'conclude_stmt', slots: { stmt: '非空(ℕ)' } },
    { templateId: 'cite_theorem', slots: { thm: 'nat_bound_up', args: 'x', claim: '是上界(x, ℕ)' } },
    { templateId: 'cite_theorem', slots: { thm: 'supremum_principle', args: 'ℕ, x', claim: '∃s:Real, 为上确界(s, ℕ)' } },
    { templateId: 'obtain_sup', slots: { s: 's', A: 'ℕ' } },
    { templateId: 'note_calc', slots: { eq: 's−1<s' } },
    { templateId: 'cite_theorem', slots: { thm: 'sup_lt_not_bound', args: 's, ℕ, s−1', claim: '∃m:Real, (属于(m, ℕ) 且 m>s−1)' } },
    { templateId: 'obtain_exists', slots: { var: 'm', stmt: '属于(m, ℕ) 且 m>s−1' } },
    { templateId: 'cite_theorem', slots: { thm: 'sup_upper_bound', args: 's, ℕ', claim: '是上界(s, ℕ)' } },
    { templateId: 'note_calc', slots: { eq: '属于(m+1, ℕ)' } },
    { templateId: 'note_calc', slots: { eq: 'm+1≤s' } },
    { templateId: 'note_calc', slots: { eq: 'm+1>s' } },
    { templateId: 'contradiction_end', slots: {} },
  ],
  mistakes: [
    {
      steps: [
        { templateId: 'take_any', slots: { var: 'x', sort: 'Real' } },
        { templateId: 'cite_theorem', slots: { thm: 'archimedean', args: 'x', claim: '∃n:Nat, x<n' } },
      ],
      expectCodes: ['E2_THEOREM_NOT_ALLOWED'],
      note: '直接引用阿基米德性质本身（循环论证；白名单机制正例）',
    },
  ],
});
