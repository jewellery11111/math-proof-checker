// E3: 用闭区间套定理证明致密性定理（Bolzano–Weierstrass）
import { fa, imp, ex, andS, atom, vr } from '@proof/core';
import { defineExercise } from './define';

export const eqNestedToBw = defineExercise({
  id: 'eq-nested-to-bw',
  title: '用闭区间套定理证明致密性定理',
  statement: fa('a', 'Seq', imp(
    atom('有界数列', vr('a', 'Seq')),
    ex('b', 'Seq', andS(atom('是子列', vr('b', 'Seq'), vr('a', 'Seq')), atom('收敛', vr('b', 'Seq')))),
  )),
  whitelistTheoremIds: ['nested_intervals'],
  templateIds: [
    'take_any', 'assume_stmt', 'choose_witness', 'let_def', 'claim_stmt', 'suffices',
    'conclude_stmt', 'cite_theorem', 'obtain_exists', 'note_calc', 'assume_not',
    'contradiction_end', 'cases_stmt', 'case_decl', 'qed_step', 'let_recursive',
  ],
  hints: [
    '把 a 的界所在的闭区间反复二分，每次取含无穷多项的那一半，得到一列闭区间 Iₖ。',
    '对 Iₖ 用闭区间套定理得到公共点 c。',
    '依次取位于 Iₖ 中的项 a_{mₖ}（mₖ 递增），则子列 bₖ=a_{mₖ} 收敛于 c。',
  ],
  referenceSteps: [
    { templateId: 'take_any', slots: { var: 'a', sort: 'Seq' } },
    { templateId: 'assume_stmt', slots: { stmt: '有界数列(a)' } },
    { templateId: 'let_recursive', slots: { var: 'I', sort: 'IntSeq', init: 'I₁=[−M,M]（M 为 a 的一个界）', step: 'Iₙ₊₁=Iₙ 中含无穷多项 aₙ 的那一半' } },
    { templateId: 'note_calc', slots: { eq: '为闭区间套(I)' } },
    { templateId: 'cite_theorem', slots: { thm: 'nested_intervals', args: 'I', claim: '∃c:Real, ∀n:Nat, 属于(c, I 的第 n 项)' } },
    { templateId: 'obtain_exists', slots: { var: 'c', stmt: '∀n:Nat, 属于(c, I 的第 n 项)' } },
    { templateId: 'let_recursive', slots: { var: 'm', sort: 'Seq', init: 'm₁=1', step: 'mₖ₊₁=大于 mₖ 且 a_{mₖ₊₁}∈I 的第 k+1 项 的最小下标' } },
    { templateId: 'choose_witness', slots: { var: 'b', expr: '' } },
    { templateId: 'note_calc', slots: { eq: '是子列(b, a) 且 收敛(b)' } },
  ],
  mistakes: [
    {
      steps: [
        { templateId: 'take_any', slots: { var: 'a', sort: 'Seq' } },
        { templateId: 'assume_stmt', slots: { stmt: '有界数列(a)' } },
        { templateId: 'cite_theorem', slots: { thm: 'cauchy_criterion', args: 'a', claim: '收敛(a)' } },
      ],
      expectCodes: ['E2_THEOREM_NOT_ALLOWED'],
      note: '本题只允许闭区间套定理，引用柯西准则被拒',
    },
  ],
});
