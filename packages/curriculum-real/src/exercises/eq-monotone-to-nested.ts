// E2: 用单调有界定理证明闭区间套定理
import { fa, imp, ex, atom, vr, ap } from '@proof/core';
import { defineExercise } from './define';

export const eqMonotoneToNested = defineExercise({
  id: 'eq-monotone-to-nested',
  title: '用单调有界定理证明闭区间套定理',
  statement: fa('I', 'IntSeq', imp(
    atom('为闭区间套', vr('I', 'IntSeq')),
    ex('c', 'Real', fa('n', 'Nat', atom('属于', vr('c', 'Real'), ap(vr('I', 'IntSeq'), vr('n', 'Nat'))))),
  )),
  whitelistTheoremIds: ['monotone_convergence', 'monotone_convergence_dec'],
  templateIds: [
    'take_any', 'assume_stmt', 'choose_witness', 'let_def', 'claim_stmt', 'suffices',
    'conclude_stmt', 'cite_theorem', 'obtain_exists', 'note_calc', 'assume_not',
    'contradiction_end', 'cases_stmt', 'case_decl', 'qed_step', 'let_recursive',
  ],
  hints: [
    '记 aₙ 为第 n 个闭区间的左端点、bₙ 为右端点；由区间套定义，a 递增、b 递减且 aₙ≤bₙ。',
    '对 a 用单调有界定理（递增半边），对 b 用递减半边，得到公共极限 L。',
    '由 aₙ≤L≤bₙ 对一切 n 成立，故 L 属于每个闭区间。',
  ],
  referenceSteps: [
    { templateId: 'take_any', slots: { var: 'I', sort: 'IntSeq' } },
    { templateId: 'assume_stmt', slots: { stmt: '为闭区间套(I)' } },
    { templateId: 'let_recursive', slots: { var: 'a', sort: 'Seq', init: 'a₁=I 的第 1 项左端点', step: 'aₙ₊₁=I 的第 n+1 项左端点' } },
    { templateId: 'let_recursive', slots: { var: 'b', sort: 'Seq', init: 'b₁=I 的第 1 项右端点', step: 'bₙ₊₁=I 的第 n+1 项右端点' } },
    { templateId: 'note_calc', slots: { eq: '单调递增(a)' } },
    { templateId: 'note_calc', slots: { eq: '有上界的数列(a)' } },
    { templateId: 'note_calc', slots: { eq: '单调递减(b)' } },
    { templateId: 'note_calc', slots: { eq: '有下界的数列(b)' } },
    { templateId: 'cite_theorem', slots: { thm: 'monotone_convergence', args: 'a', claim: '收敛(a)' } },
    { templateId: 'cite_theorem', slots: { thm: 'monotone_convergence_dec', args: 'b', claim: '收敛(b)' } },
    { templateId: 'obtain_exists', slots: { var: 'L', stmt: '∀ε:Real, (ε>0 → ∃N:Nat, ∀n:Nat, (n≥N → |aₙ−L|<ε))' } },
    { templateId: 'note_calc', slots: { eq: '∀n:Nat, aₙ≤L' } },
    { templateId: 'note_calc', slots: { eq: '∀n:Nat, L≤bₙ' } },
    { templateId: 'claim_stmt', slots: { stmt: '∀n:Nat, 属于(L, I 的第 n 项)' } },
    { templateId: 'note_calc', slots: { eq: '∀n:Nat, 属于(L, I 的第 n 项)' } },
    { templateId: 'choose_witness', slots: { var: 'c', expr: 'L' } },
    { templateId: 'note_calc', slots: { eq: '∀n:Nat, 属于(c, I 的第 n 项)' } },
  ],
  mistakes: [
    {
      steps: [
        { templateId: 'take_any', slots: { var: 'I', sort: 'IntSeq' } },
        { templateId: 'assume_stmt', slots: { stmt: '为闭区间套(I)' } },
        { templateId: 'let_recursive', slots: { var: 'a', sort: 'Seq', init: 'x', step: 'y' } },
        { templateId: 'note_calc', slots: { eq: '单调递增(a)' } },
        { templateId: 'cite_theorem', slots: { thm: 'monotone_convergence', args: 'a', claim: '收敛(a)' } },
      ],
      expectCodes: ['E2_PRECONDITION_MISSING'],
      note: '只证了单调未证有上界（缺「有上界的数列(a)」）',
    },
  ],
});
