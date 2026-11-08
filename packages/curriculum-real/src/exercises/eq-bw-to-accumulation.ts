// E4: 用致密性定理证明聚点定理
import { fa, imp, andS, atom, vr } from '@proof/core';
import { defineExercise } from './define';

export const eqBwToAccumulation = defineExercise({
  id: 'eq-bw-to-accumulation',
  title: '用致密性定理证明聚点定理',
  statement: fa('S', 'RSet', imp(
    andS(atom('有界', vr('S', 'RSet')), atom('是无穷集', vr('S', 'RSet'))),
    atom('有聚点', vr('S', 'RSet')),
  )),
  whitelistTheoremIds: ['bolzano_weierstrass'],
  templateIds: [
    'take_any', 'assume_stmt', 'choose_witness', 'let_def', 'claim_stmt', 'suffices',
    'conclude_stmt', 'cite_theorem', 'obtain_exists', 'note_calc', 'assume_not',
    'contradiction_end', 'cases_stmt', 'case_decl', 'qed_step', 'let_recursive',
  ],
  hints: [
    '由 S 是无穷集，可从 S 中逐个取出互不相同的点构成数列 a（递归定义）。',
    'S 有界保证 a 是有界数列，用致密性定理得到收敛子列 b，记其极限为 L。',
    '证明 L 是 S 的聚点：对任意 ε>0，子列中充分接近 L 的项仍在 S 中且不等于 L。',
  ],
  referenceSteps: [
    { templateId: 'take_any', slots: { var: 'S', sort: 'RSet' } },
    { templateId: 'assume_stmt', slots: { stmt: '有界(S) 且 是无穷集(S)' } },
    { templateId: 'let_recursive', slots: { var: 'a', sort: 'Seq', init: 'a₁∈S', step: 'aₙ₊₁∈S 且 aₙ₊₁≠a₁,…,aₙ（由 S 是无穷集可取）' } },
    { templateId: 'note_calc', slots: { eq: '有界数列(a)' } },
    { templateId: 'cite_theorem', slots: { thm: 'bolzano_weierstrass', args: 'a', claim: '∃b:Seq, (是子列(b, a) 且 收敛(b))' } },
    { templateId: 'obtain_exists', slots: { var: 'b', stmt: '是子列(b, a) 且 收敛(b)' } },
    { templateId: 'obtain_exists', slots: { var: 'L', stmt: '∀ε:Real, (ε>0 → ∃N:Nat, ∀n:Nat, (n≥N → |bₙ−L|<ε))' } },
    { templateId: 'claim_stmt', slots: { stmt: '有聚点(S)' } },
    { templateId: 'suffices', slots: { stmt: '∃c:Real, ∀ε:Real, (ε>0 → ∃x:Real, (属于(x, S) 且 (0<|x−c| 且 |x−c|<ε)))' } },
    { templateId: 'choose_witness', slots: { var: 'c', expr: 'L' } },
    { templateId: 'take_any', slots: { var: 'ε', sort: 'Real', cond: 'ε>0' } },
    { templateId: 'note_calc', slots: { eq: '∃x:Real, (属于(x, S) 且 (0<|x−L| 且 |x−L|<ε))' } },
    { templateId: 'conclude_stmt', slots: { stmt: '有聚点(S)' } },
  ],
  mistakes: [
    {
      steps: [
        { templateId: 'take_any', slots: { var: 'S', sort: 'RSet' } },
        { templateId: 'assume_stmt', slots: { stmt: '有界(S) 且 是无穷集(S)' } },
        { templateId: 'cite_theorem', slots: { thm: 'bolzano_weierstrass', args: 'S', claim: '有聚点(S)' } },
      ],
      expectCodes: ['E2_PRECONDITION_MISSING'],
      note: '致密性定理作用于数列而非点集，前提「有界数列(S)」不满足',
    },
  ],
});
