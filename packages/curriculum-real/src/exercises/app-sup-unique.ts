// E9: 上确界的唯一性
import { fa, imp, andS, atom, vr, eqS } from '@proof/core';
import { defineExercise } from './define';

export const appSupUnique = defineExercise({
  id: 'app-sup-unique',
  title: '用确界原理的推论证明上确界的唯一性',
  statement: fa('A', 'RSet', fa('s₁', 'Real', fa('s₂', 'Real', imp(
    andS(atom('为上确界', vr('s₁', 'Real'), vr('A', 'RSet')), atom('为上确界', vr('s₂', 'Real'), vr('A', 'RSet'))),
    eqS(vr('s₁', 'Real'), vr('s₂', 'Real')),
  )))),
  whitelistTheoremIds: ['sup_upper_bound', 'sup_least', 'antisym'],
  templateIds: ['take_any', 'assume_stmt', 'cite_theorem', 'conclude_stmt', 'qed_step'],
  hints: [
    '分别引用「上确界是上界」得到 s₁ 与 s₂ 都是 A 的上界。',
    '对 s₂ 用「上确界不超过任何上界」（以 s₁ 为上界）得 s₂≤s₁；对称地得 s₁≤s₂。',
    '由反对称性得 s₁=s₂。',
  ],
  referenceSteps: [
    { templateId: 'take_any', slots: { var: 'A', sort: 'RSet' } },
    { templateId: 'take_any', slots: { var: 's₁', sort: 'Real' } },
    { templateId: 'take_any', slots: { var: 's₂', sort: 'Real' } },
    { templateId: 'assume_stmt', slots: { stmt: '为上确界(s₁, A) 且 为上确界(s₂, A)' } },
    { templateId: 'cite_theorem', slots: { thm: 'sup_upper_bound', args: 's₁, A', claim: '是上界(s₁, A)' } },
    { templateId: 'cite_theorem', slots: { thm: 'sup_least', args: 's₂, A, s₁', claim: 's₂≤s₁' } },
    { templateId: 'cite_theorem', slots: { thm: 'sup_upper_bound', args: 's₂, A', claim: '是上界(s₂, A)' } },
    { templateId: 'cite_theorem', slots: { thm: 'sup_least', args: 's₁, A, s₂', claim: 's₁≤s₂' } },
    { templateId: 'cite_theorem', slots: { thm: 'antisym', args: 's₂, s₁', claim: 's₂=s₁' } },
  ],
  mistakes: [
    {
      steps: [
        { templateId: 'take_any', slots: { var: 'A', sort: 'RSet' } },
        { templateId: 'take_any', slots: { var: 's₁', sort: 'Real' } },
        { templateId: 'take_any', slots: { var: 's₂', sort: 'Real' } },
        { templateId: 'assume_stmt', slots: { stmt: '为上确界(s₁, A) 且 为上确界(s₂, A)' } },
        { templateId: 'cite_theorem', slots: { thm: 'antisym', args: 's₂, s₁', claim: 's₂=s₁' } },
      ],
      expectCodes: ['E2_PRECONDITION_MISSING'],
      note: '尚未确立 s₂≤s₁ 与 s₁≤s₂ 就引用反对称性',
    },
  ],
});
