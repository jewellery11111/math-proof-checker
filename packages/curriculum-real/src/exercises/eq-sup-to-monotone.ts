// E1: 用确界原理证明单调有界定理（计划 Task 15 完整数据，槽位为调用形式）
import { fa, imp, andS, atom, vr } from '@proof/core';
import type { Stmt } from '@proof/core';
import { defineExercise } from './define';

const S = (name: string): Stmt => vr(name, 'Seq') as unknown as Stmt;
void S;

export const eqSupToMonotone = defineExercise({
  id: 'eq-sup-to-monotone',
  title: '用确界原理证明单调有界定理',
  statement: fa('a', 'Seq', imp(
    andS(atom('单调递增', vr('a', 'Seq')), atom('有上界的数列', vr('a', 'Seq'))),
    atom('收敛', vr('a', 'Seq')),
  )),
  whitelistTheoremIds: [
    'supremum_principle', 'range_nonempty', 'seq_bound_to_range_bound', 'sup_upper_bound',
    'sup_least', 'sup_lt_not_bound', 'range_le_upper', 'range_mem_index', 'monotone_le',
  ],
  templateIds: [
    'take_any', 'assume_stmt', 'choose_witness', 'let_def', 'claim_stmt', 'suffices',
    'conclude_stmt', 'cite_theorem', 'obtain_exists', 'note_calc', 'assume_not',
    'contradiction_end', 'cases_stmt', 'case_decl', 'qed_step', 'let_range', 'obtain_sup',
  ],
  hints: [
    '先取定数列 a 并假设其单调递增有上界，再记 A 为 a 的取值集合。',
    '对 A 用确界原理得到上确界 s；收敛的定义是 ∃L,∀ε>0,∃N,∀n≥N: |aₙ−L|<ε。',
    '关键一步：证 ∃n₀, a_{n₀}>s−ε。可反设 ∀n, aₙ≤s−ε，再由「小于上确界者不是上界」导出矛盾；之后用单调性把 a_{n₀} 的性质传给所有 n≥n₀。',
  ],
  referenceSteps: [
    { templateId: 'take_any', slots: { var: 'a', sort: 'Seq' } },
    { templateId: 'assume_stmt', slots: { stmt: '单调递增(a) 且 有上界的数列(a)' } },
    { templateId: 'let_range', slots: { A: 'A', seq: 'a' } },
    { templateId: 'cite_theorem', slots: { thm: 'range_nonempty', args: 'a', claim: '非空(A)' } },
    { templateId: 'cite_theorem', slots: { thm: 'seq_bound_to_range_bound', args: 'a', claim: '∃M:Real, 是上界(M, A)' } },
    { templateId: 'obtain_exists', slots: { var: 'M', stmt: '是上界(M, A)' } },
    { templateId: 'cite_theorem', slots: { thm: 'supremum_principle', args: 'A, M', claim: '∃s:Real, 为上确界(s, A)' } },
    { templateId: 'obtain_sup', slots: { s: 's', A: 'A' } },
    { templateId: 'suffices', slots: { stmt: '∃L:Real, ∀ε:Real, (ε>0 → ∃N:Nat, ∀n:Nat, (n≥N → |aₙ−L|<ε))' } },
    { templateId: 'choose_witness', slots: { var: 'L', expr: 's' } },
    { templateId: 'take_any', slots: { var: 'ε', sort: 'Real', cond: 'ε>0' } },
    { templateId: 'claim_stmt', slots: { stmt: '∃n₀:Nat, a_{n₀}>s−ε' } },
    { templateId: 'assume_not', slots: { stmt: '∀n:Nat, aₙ≤s−ε' } },
    { templateId: 'note_calc', slots: { eq: 's−ε<s' } },
    { templateId: 'cite_theorem', slots: { thm: 'sup_lt_not_bound', args: 's, A, s−ε', claim: '∃x:Real, (属于(x, A) 且 x>s−ε)' } },
    { templateId: 'obtain_exists', slots: { var: 'a₀', stmt: '属于(a₀, A) 且 a₀>s−ε' } },
    { templateId: 'cite_theorem', slots: { thm: 'range_mem_index', args: 'a, a₀', claim: '∃n:Nat, a_{n}=a₀' } },
    { templateId: 'obtain_exists', slots: { var: 'n₀', stmt: 'a_{n₀}=a₀' } },
    { templateId: 'note_calc', slots: { eq: 'a_{n₀}>s−ε' } },
    { templateId: 'contradiction_end', slots: {} },
    { templateId: 'cite_theorem', slots: { thm: 'sup_upper_bound', args: 's, A', claim: '是上界(s, A)' } },
    { templateId: 'cite_theorem', slots: { thm: 'range_le_upper', args: 'a, s', claim: '∀n:Nat, aₙ≤s' } },
    { templateId: 'claim_stmt', slots: { stmt: '∀n:Nat, (n≥n₀ → |aₙ−s|<ε)' } },
    { templateId: 'take_any', slots: { var: 'n', sort: 'Nat', cond: 'n≥n₀' } },
    { templateId: 'cite_theorem', slots: { thm: 'monotone_le', args: 'a, n₀, n', claim: 'a_{n₀}≤aₙ' } },
    { templateId: 'note_calc', slots: { eq: '|aₙ−s|<ε' } },
    { templateId: 'choose_witness', slots: { var: 'N', expr: 'n₀' } },
    { templateId: 'conclude_stmt', slots: { stmt: '∀n:Nat, (n≥n₀ → |aₙ−s|<ε)' } },
  ],
  mistakes: [
    {
      steps: [
        { templateId: 'take_any', slots: { var: 'a', sort: 'Seq' } },
        { templateId: 'assume_stmt', slots: { stmt: '单调递增(a) 且 有上界的数列(a)' } },
        { templateId: 'let_range', slots: { A: 'A', seq: 'a' } },
        { templateId: 'cite_theorem', slots: { thm: 'supremum_principle', args: 'A, M', claim: '∃s:Real, 为上确界(s, A)' } },
      ],
      expectCodes: ['E2_PRECONDITION_MISSING'],
      note: '未先确立 非空/上界 就引用确界原理',
    },
    {
      steps: [
        { templateId: 'take_any', slots: { var: 'a', sort: 'Seq' } },
        { templateId: 'assume_stmt', slots: { stmt: '单调递增(a) 且 有上界的数列(a)' } },
        { templateId: 'cite_theorem', slots: { thm: 'cauchy_criterion', args: 'a', claim: '收敛(a)' } },
      ],
      expectCodes: ['E2_THEOREM_NOT_ALLOWED'],
      note: '引用白名单外的柯西准则',
    },
  ],
});
