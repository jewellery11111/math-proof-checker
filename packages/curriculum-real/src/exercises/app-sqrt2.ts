// E8: 用确界原理证明 √2 的存在性
import { ex, andS, ge, eqS, atom, vr, num, bin } from '@proof/core';
import { defineExercise } from './define';

const S = vr('s', 'Real');

export const appSqrt2 = defineExercise({
  id: 'app-sqrt2',
  title: '用确界原理证明 √2 的存在性',
  statement: ex('r', 'Real', andS(ge(vr('r', 'Real'), num('0')), eqS(bin('times', vr('r', 'Real'), vr('r', 'Real')), num('2')))),
  whitelistTheoremIds: ['supremum_principle', 'sup_upper_bound', 'sup_least', 'sup_lt_not_bound', 'antisym'],
  templateIds: [
    'take_any', 'assume_stmt', 'choose_witness', 'let_def', 'claim_stmt', 'suffices',
    'conclude_stmt', 'cite_theorem', 'obtain_exists', 'note_calc', 'assume_not',
    'contradiction_end', 'cases_stmt', 'case_decl', 'qed_step', 'obtain_sup',
  ],
  hints: [
    '考虑集合 A={x∈ℝ : x≥0 且 x²≤2}，说明它非空有上界。',
    '对 A 用确界原理得到上确界 s，猜测 s²=2。',
    '反设 s²≠2，分 s²<2 与 s²>2 两种情况：前者与 s 是上界矛盾，后者与 s 是最小上界矛盾（用 sup_least）。',
  ],
  referenceSteps: [
    { templateId: 'let_def', slots: { var: 'A', expr: '{x:Real | x≥0 且 x²≤2}' } },
    { templateId: 'note_calc', slots: { eq: '属于(1, A)' } },
    { templateId: 'claim_stmt', slots: { stmt: '非空(A)' } },
    { templateId: 'suffices', slots: { stmt: '∃x:Real, 属于(x, A)' } },
    { templateId: 'note_calc', slots: { eq: '属于(1, A)' } },
    { templateId: 'conclude_stmt', slots: { stmt: '属于(1, A)' } },
    { templateId: 'note_calc', slots: { eq: '是上界(2, A)' } },
    { templateId: 'cite_theorem', slots: { thm: 'supremum_principle', args: 'A, 2', claim: '∃s:Real, 为上确界(s, A)' } },
    { templateId: 'obtain_sup', slots: { s: 's', A: 'A' } },
    { templateId: 'note_calc', slots: { eq: 's≥1' } },
    { templateId: 'claim_stmt', slots: { stmt: 's≥0' } },
    { templateId: 'note_calc', slots: { eq: 's≥0' } },
    { templateId: 'claim_stmt', slots: { stmt: 's²=2' } },
    { templateId: 'assume_not', slots: { stmt: '非(s²=2)' } },
    { templateId: 'cases_stmt', slots: { P: 's²<2', Q: 's²>2' } },
    { templateId: 'case_decl', slots: { P: 's²>2' } },
    { templateId: 'let_def', slots: { var: 'm', expr: '(s+2)/2' } },
    { templateId: 'note_calc', slots: { eq: '是上界(m, A)' } },
    { templateId: 'cite_theorem', slots: { thm: 'sup_least', args: 's, A, m', claim: 's≤m' } },
    { templateId: 'note_calc', slots: { eq: '非(s≤m)' } },
    { templateId: 'contradiction_end', slots: {} },
    { templateId: 'case_decl', slots: { P: 's²<2' } },
    { templateId: 'cite_theorem', slots: { thm: 'sup_upper_bound', args: 's, A', claim: '是上界(s, A)' } },
    { templateId: 'note_calc', slots: { eq: '非(是上界(s, A))' } },
    { templateId: 'contradiction_end', slots: {} },
    { templateId: 'choose_witness', slots: { var: 'r', expr: 's' } },
    { templateId: 'conclude_stmt', slots: { stmt: 's≥0 且 s²=2' } },
  ],
  mistakes: [
    {
      steps: [
        { templateId: 'let_def', slots: { var: 'A', expr: '{x:Real | x≥0 且 x²≤2}' } },
        { templateId: 'note_calc', slots: { eq: '属于(1, A)' } },
        { templateId: 'cite_theorem', slots: { thm: 'supremum_principle', args: 'A, 2', claim: '∃s:Real, 为上确界(s, A)' } },
      ],
      expectCodes: ['E2_PRECONDITION_MISSING'],
      note: '非空尚未确立（有上界虽有注记但非空未证）就引用确界原理',
    },
  ],
});
