// E6: 用闭区间套定理证明确界原理（二分构造）
import { fa, imp, andS, ex, atom, vr } from '@proof/core';
import { defineExercise } from './define';

export const eqCoverToSup = defineExercise({
  id: 'eq-cover-to-sup',
  title: '用闭区间套定理证明确界原理',
  statement: fa('A', 'RSet', imp(
    andS(atom('非空', vr('A', 'RSet')), ex('M', 'Real', atom('是上界', vr('M', 'Real'), vr('A', 'RSet')))),
    ex('s', 'Real', atom('为上确界', vr('s', 'Real'), vr('A', 'RSet'))),
  )),
  whitelistTheoremIds: ['nested_intervals'],
  templateIds: [
    'take_any', 'assume_stmt', 'choose_witness', 'let_def', 'claim_stmt', 'suffices',
    'conclude_stmt', 'cite_theorem', 'obtain_exists', 'note_calc', 'assume_not',
    'contradiction_end', 'cases_stmt', 'case_decl', 'qed_step', 'let_recursive',
  ],
  hints: [
    '取 a₁∈A、上界 b₁=M，反复二分 [aₙ,bₙ]：若中点是上界就取左半，否则取右半，保持「bₙ 是上界、aₙ 不是上界」。',
    '得到闭区间套 Iₙ=[aₙ,bₙ]，用闭区间套定理取公共点 c。',
    '证明 c 是上界且任何上界 M2≥c（由 aₙ 趋于 c 且 M2 大于每个 aₙ），故 c 为上确界。',
  ],
  referenceSteps: [
    { templateId: 'take_any', slots: { var: 'A', sort: 'RSet' } },
    { templateId: 'assume_stmt', slots: { stmt: '非空(A) 且 ∃M:Real, 是上界(M, A)' } },
    { templateId: 'claim_stmt', slots: { stmt: '∃x:Real, 属于(x, A)' } },
    { templateId: 'note_calc', slots: { eq: '∃x:Real, 属于(x, A)' } },
    { templateId: 'obtain_exists', slots: { var: 'a₁', stmt: '属于(a₁, A)' } },
    { templateId: 'claim_stmt', slots: { stmt: '∃M:Real, 是上界(M, A)' } },
    { templateId: 'note_calc', slots: { eq: '∃M:Real, 是上界(M, A)' } },
    { templateId: 'obtain_exists', slots: { var: 'M', stmt: '是上界(M, A)' } },
    { templateId: 'let_recursive', slots: { var: 'b', sort: 'Seq', init: 'b₁=M', step: 'bₙ₊₁=(a₁+bₙ)/2 若它是上界，否则 bₙ' } },
    { templateId: 'let_recursive', slots: { var: 'a2', sort: 'Seq', init: 'a2₁=a₁', step: 'a2ₙ₊₁=取另一半的左端点' } },
    { templateId: 'let_recursive', slots: { var: 'I', sort: 'IntSeq', init: 'I₁=[a₁, M]', step: 'Iₙ₊₁=[a2ₙ₊₁, bₙ₊₁]（取含无穷多元素？否——取保持性质的那一半）' } },
    { templateId: 'note_calc', slots: { eq: '为闭区间套(I)' } },
    { templateId: 'cite_theorem', slots: { thm: 'nested_intervals', args: 'I', claim: '∃c:Real, ∀n:Nat, 属于(c, I 的第 n 项)' } },
    { templateId: 'obtain_exists', slots: { var: 'c', stmt: '∀n:Nat, 属于(c, I 的第 n 项)' } },
    { templateId: 'claim_stmt', slots: { stmt: '是上界(c, A)' } },
    { templateId: 'note_calc', slots: { eq: '是上界(c, A)' } },
    { templateId: 'claim_stmt', slots: { stmt: '为上确界(c, A)' } },
    { templateId: 'suffices', slots: { stmt: '是上界(c, A) 且 ∀M2:Real, (是上界(M2, A) → c≤M2)' } },
    { templateId: 'conclude_stmt', slots: { stmt: '是上界(c, A)' } },
    { templateId: 'claim_stmt', slots: { stmt: '∀M2:Real, (是上界(M2, A) → c≤M2)' } },
    { templateId: 'take_any', slots: { var: 'M2', sort: 'Real', cond: '是上界(M2, A)' } },
    { templateId: 'note_calc', slots: { eq: 'c≤M2' } },
    { templateId: 'conclude_stmt', slots: { stmt: '是上界(c, A) 且 ∀M2:Real, (是上界(M2, A) → c≤M2)' } },
    { templateId: 'choose_witness', slots: { var: 's', expr: 'c' } },
    { templateId: 'conclude_stmt', slots: { stmt: '为上确界(c, A)' } },
  ],
  mistakes: [
    {
      steps: [
        { templateId: 'take_any', slots: { var: 'A', sort: 'RSet' } },
        { templateId: 'assume_stmt', slots: { stmt: '非空(A) 且 ∃M:Real, 是上界(M, A)' } },
        { templateId: 'cite_theorem', slots: { thm: 'nested_intervals', args: 'I', claim: '∃c:Real, ∀n:Nat, 属于(c, I 的第 n 项)' } },
      ],
      expectCodes: ['E2_PRECONDITION_MISSING'],
      note: '未构造区间列、未确立「为闭区间套(I)」就引用闭区间套定理',
    },
  ],
});
