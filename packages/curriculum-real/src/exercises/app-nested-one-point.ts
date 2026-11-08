// E11: 闭区间套的公共点至多一个（长度趋于 0 的套）
import { fa, imp, andS, eqS, atom, vr, ap } from '@proof/core';
import { defineExercise } from './define';

export const appNestedOnePoint = defineExercise({
  id: 'app-nested-one-point',
  title: '用闭区间套定理证明公共点至多一个',
  statement: fa('I', 'IntSeq', fa('c₁', 'Real', fa('c₂', 'Real', imp(
    andS(
      atom('为闭区间套', vr('I', 'IntSeq')),
      fa('n', 'Nat', andS(atom('属于', vr('c₁', 'Real'), ap(vr('I', 'IntSeq'), vr('n', 'Nat'))), atom('属于', vr('c₂', 'Real'), ap(vr('I', 'IntSeq'), vr('n', 'Nat'))))),
    ),
    eqS(vr('c₁', 'Real'), vr('c₂', 'Real')),
  )))),
  whitelistTheoremIds: ['nested_intervals'],
  templateIds: [
    'take_any', 'assume_stmt', 'choose_witness', 'let_def', 'claim_stmt', 'suffices',
    'conclude_stmt', 'cite_theorem', 'obtain_exists', 'note_calc', 'assume_not',
    'contradiction_end', 'cases_stmt', 'case_decl', 'qed_step', 'let_recursive',
  ],
  hints: [
    '反设 c₁≠c₂，则 d=|c₁−c₂|>0。',
    '区间长度趋于 0，故存在 N 使第 N 个区间长度小于 d。',
    '但 c₁、c₂ 都在第 N 个区间中，两点距离不超过区间长度，得出 |c₁−c₂|<|c₁−c₂| 的矛盾。',
  ],
  referenceSteps: [
    { templateId: 'take_any', slots: { var: 'I', sort: 'IntSeq' } },
    { templateId: 'take_any', slots: { var: 'c₁', sort: 'Real' } },
    { templateId: 'take_any', slots: { var: 'c₂', sort: 'Real' } },
    { templateId: 'assume_stmt', slots: { stmt: '为闭区间套(I) 且 ∀n:Nat, (属于(c₁, I 的第 n 项) 且 属于(c₂, I 的第 n 项))' } },
    { templateId: 'assume_not', slots: { stmt: '非(c₁=c₂)' } },
    { templateId: 'note_calc', slots: { eq: '0<|c₁−c₂|' } },
    { templateId: 'note_calc', slots: { eq: '∃N:Nat, 区间长小于(I, N, |c₁−c₂|)' } },
    { templateId: 'obtain_exists', slots: { var: 'N', stmt: '区间长小于(I, N, |c₁−c₂|)' } },
    { templateId: 'note_calc', slots: { eq: 'c₁=c₂' } },
    { templateId: 'contradiction_end', slots: {} },
    { templateId: 'conclude_stmt', slots: { stmt: 'c₁=c₂' } },
  ],
  mistakes: [
    {
      steps: [
        { templateId: 'take_any', slots: { var: 'I', sort: 'IntSeq' } },
        { templateId: 'take_any', slots: { var: 'c₁', sort: 'Real' } },
        { templateId: 'take_any', slots: { var: 'c₂', sort: 'Real' } },
        { templateId: 'assume_stmt', slots: { stmt: '为闭区间套(I) 且 ∀n:Nat, (属于(c₁, I 的第 n 项) 且 属于(c₂, I 的第 n 项))' } },
        { templateId: 'assume_not', slots: { stmt: '非(c₁=c₂)' } },
        { templateId: 'note_calc', slots: { eq: '0<|c₁−c₂|' } },
        { templateId: 'contradiction_end', slots: {} },
      ],
      expectCodes: ['E3_NOTHING_TO_CONCLUDE'],
      note: '只证了距离为正，尚未导出与套性质冲突的事实就宣告矛盾',
    },
  ],
});
