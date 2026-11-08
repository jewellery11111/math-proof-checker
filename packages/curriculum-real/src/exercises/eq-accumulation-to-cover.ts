// E5: 用聚点定理证明有限覆盖定理（Heine–Borel，闭区间版）
import { fa, imp, andS, le, atom, vr, itv, num } from '@proof/core';
import { defineExercise } from './define';

export const eqAccumulationToCover = defineExercise({
  id: 'eq-accumulation-to-cover',
  title: '用聚点定理证明有限覆盖定理',
  statement: fa('U', 'Cover', fa('a', 'Real', fa('b', 'Real', imp(
    andS(le(vr('a', 'Real'), vr('b', 'Real')), atom('是开覆盖', vr('U', 'Cover'), itv(vr('a', 'Real'), vr('b', 'Real')))),
    atom('有有限子覆盖', vr('U', 'Cover')),
  )))),
  whitelistTheoremIds: ['bolzano_weierstrass'],
  templateIds: [
    'take_any', 'assume_stmt', 'choose_witness', 'let_def', 'claim_stmt', 'suffices',
    'conclude_stmt', 'cite_theorem', 'obtain_exists', 'note_calc', 'assume_not',
    'contradiction_end', 'cases_stmt', 'case_decl', 'qed_step', 'let_recursive',
  ],
  hints: [
    '反设「U 无有限子覆盖」，递归构造 xₙ∈[a,b] 且 xₙ 不属于 U 前 n 个覆盖集的并。',
    'x 是有界数列，用致密性定理取收敛子列，其极限 L 仍在 [a,b] 中。',
    'L 被某个覆盖集 O_{k₀} 包住，开集含邻域使充分大的 xₙ 也落入 O_{k₀}，与构造矛盾。',
  ],
  referenceSteps: [
    { templateId: 'take_any', slots: { var: 'U', sort: 'Cover' } },
    { templateId: 'take_any', slots: { var: 'a', sort: 'Real' } },
    { templateId: 'take_any', slots: { var: 'b', sort: 'Real' } },
    { templateId: 'assume_stmt', slots: { stmt: 'a≤b' } },
    { templateId: 'assume_stmt', slots: { stmt: '是开覆盖(U, [a,b])' } },
    { templateId: 'assume_not', slots: { stmt: '非(有有限子覆盖(U))' } },
    { templateId: 'let_recursive', slots: { var: 'x', sort: 'Seq', init: 'x₁∈[a,b] 且不属于 U 的第 1 个覆盖集', step: 'xₙ₊₁∈[a,b] 且不属于 U 前 n+1 个覆盖集的并（由反设可取）' } },
    { templateId: 'note_calc', slots: { eq: '∀n:Nat, 非(属于前缀并(xₙ, U, n))' } },
    { templateId: 'note_calc', slots: { eq: '有界数列(x)' } },
    { templateId: 'cite_theorem', slots: { thm: 'bolzano_weierstrass', args: 'x', claim: '∃y:Seq, (是子列(y, x) 且 收敛(y))' } },
    { templateId: 'obtain_exists', slots: { var: 'y', stmt: '是子列(y, x) 且 收敛(y)' } },
    { templateId: 'obtain_exists', slots: { var: 'L', stmt: '∀ε:Real, (ε>0 → ∃N:Nat, ∀n:Nat, (n≥N → |yₙ−L|<ε))' } },
    { templateId: 'note_calc', slots: { eq: '属于(L, [a,b])' } },
    { templateId: 'claim_stmt', slots: { stmt: '∃k₀:Nat, 属于覆盖项(L, U, k₀)' } },
    { templateId: 'note_calc', slots: { eq: '∃k₀:Nat, 属于覆盖项(L, U, k₀)' } },
    { templateId: 'obtain_exists', slots: { var: 'k₀', stmt: '属于覆盖项(L, U, k₀)' } },
    { templateId: 'claim_stmt', slots: { stmt: '∃N:Nat, ∀n:Nat, (n≥N → 属于覆盖项(xₙ, U, k₀))' } },
    { templateId: 'note_calc', slots: { eq: '∃N:Nat, ∀n:Nat, (n≥N → 属于覆盖项(xₙ, U, k₀))' } },
    { templateId: 'obtain_exists', slots: { var: 'N', stmt: '∀n:Nat, (n≥N → 属于覆盖项(xₙ, U, k₀))' } },
    { templateId: 'note_calc', slots: { eq: '属于前缀并(x_{N}, U, N)' } },
    { templateId: 'contradiction_end', slots: {} },
  ],
  mistakes: [
    {
      steps: [
        { templateId: 'take_any', slots: { var: 'U', sort: 'Cover' } },
        { templateId: 'take_any', slots: { var: 'a', sort: 'Real' } },
        { templateId: 'take_any', slots: { var: 'b', sort: 'Real' } },
        { templateId: 'assume_stmt', slots: { stmt: 'a≤b' } },
        { templateId: 'assume_stmt', slots: { stmt: '是开覆盖(U, [a,b])' } },
        { templateId: 'assume_not', slots: { stmt: '有有限子覆盖(U)' } },
      ],
      expectCodes: ['E3_GOAL_MISMATCH'],
      note: '反设写成了原命题本身而非其否定',
    },
  ],
});

void num;
