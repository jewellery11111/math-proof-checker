import { describe, it, expect } from 'vitest';
import { gt, le, vr, ex, fa, atom, bin, imp, num } from '../../src/statement';
import { mkLedger, noAuditor } from './helpers';
import { tableAuditor, stmtKey, stubAuditor } from '../../src/v2/auditor';
import { judge } from '../../src/v2/judge';
import { declareProp, setColor, envOfState } from '../../src/v2/ledger';
import { parseFormula } from '../../src/v2/parse';
import { parseDeclStep } from '../../src/v2/statements';
import { applyConstruct, applyDecl } from '../../src/v2/decl';
import { applyTheoremFn } from '../../src/v2/theoremfn';
import type { LedgerState, PropColor, PropEntry } from '../../src/v2/types';
import type { Sort } from '../../src/types';

// 键协议 v2（CAD 计划）：implies 键 = `${ctxKeys.join(' ∩ ')} ‖ ${psKeys.join(' ∩ ')} ⟹ ${cKey}`；
// satisfiable 键 = ps 键串（judge 把上下文拼进 ps：[...establishedFacts(stmt), ...pForms]）。
// ctx 段 = establishedFacts(st) 全体（含与 premises 相同的命题）按 establishedFacts 顺序，
// 与实现传参逐字同序（implies 传 ctxStmts = ctxFacts.map(f => f.stmt)，canon 后）。

// 终审 I3（修复波联动）：m 语义上是 ℕ 见证（走查例 1 同款）——trivialGuard 收窄后
// 全称消去用例的被代项 m+1 需要 ℕ 族排序上下文
const ENV: Record<string, Sort> = { x: 'Real', y: 'Real', s: 'Real', x0: 'Real', m: 'Nat' };
const P = (text: string): PropEntry['formula'] => {
  const r = parseFormula(text, ENV);
  if (!r.ok) throw new Error(`${text}: ${r.reason}`);
  return r.value.formula;
};

function mk(defs: Record<string, { text: string; color: PropColor }>): LedgerState {
  let st = mkLedger();
  for (const [id, d] of Object.entries(defs)) {
    st = declareProp(st, { id, params: [], formula: P(d.text), color: d.color, badge: null, source: 'declared' });
  }
  return st;
}

describe('判断语句审计（第三轮裁决 #2）', () => {
  it('1. 结构一致（重申）→ 通过并回显所用命题', () => {
    const st = mk({ F: { text: 'x>2', color: 'green' }, Q: { text: 'x>2', color: 'gray' } });
    const r = judge(st, noAuditor, ['F'], 'Q');
    expect(r.ok).toBe(true);
    expect(r.usedPropIds).toContain('F');
    expect(r.state!.props['Q']!.color).toBe('green');
  });
  it('1b. 裁决 #19：前提的 ∩ 交换写法走结构通道——F = x>2 ∩ y>1（绿）⟹ Q = y>1 ∩ x>2 → 「一致」、Q 绿；对照：换序后内容不同仍不可审计', () => {
    // 修复前：alphaEqualSym 按位比对 and 各支 → 结构不中 → 结论多支走 CAD（stub unknown）→ E5_NOT_AUDITABLE
    const st = mk({ F: { text: 'x>2 ∩ y>1', color: 'green' }, Q: { text: 'y>1 ∩ x>2', color: 'gray' } });
    const r = judge(st, noAuditor, ['F'], 'Q');
    expect(r.ok).toBe(true);
    expect(r.usedPropIds).toContain('F');
    expect(r.state!.props['Q']!.color).toBe('green');
    expect(r.state!.edges[0]!.premises).toEqual(['F']);
    // 对照：无序只是置换，不是内容放宽——y>1 ∩ x>3 不被 x>2 ∩ y>1 承载
    const st2 = mk({ F: { text: 'x>2 ∩ y>1', color: 'green' }, Q: { text: 'y>1 ∩ x>3', color: 'gray' } });
    const r2 = judge(st2, noAuditor, ['F'], 'Q');
    expect(r2.ok).toBe(false);
    expect(r2.feedback[0]!.code).toBe('E5_NOT_AUDITABLE');
  });
  it('2. 全称消去：U ⟹ x0≥m+1（对称实例化，ℕ 约定归一）', () => {
    const st = mk({ U: { text: '∀ℕ t, t≤x0', color: 'blue' }, Q: { text: 'x0≥m+1', color: 'gray' } });
    const r = judge(st, noAuditor, ['U'], 'Q');
    expect(r.ok).toBe(true);
    expect(r.state!.props['Q']!.color).toBe('blue');
    expect(r.state!.edges[0]!.premises).toEqual(['U']);
  });
  it('3. 含灰支：CAD holds 只记边不染色', () => {
    const st = mk({ G: { text: 'x>5', color: 'gray' }, F: { text: 'x>2', color: 'green' }, Q: { text: 'x>3', color: 'gray' } });
    // ctx = establishedFacts([F(x>2)]，G 灰不计)；ps = [G(x>5), F(x>2)]
    const au = tableAuditor({ [`${stmtKey(P('x>2'))} ‖ ${stmtKey(P('x>5'))} ∩ ${stmtKey(P('x>2'))} ⟹ ${stmtKey(P('x>3'))}`]: 'holds' });
    const r = judge(st, au, ['G', 'F'], 'Q');
    expect(r.ok).toBe(true);
    expect(r.state!.props['Q']!.color).toBe('gray');
    expect(r.state!.edges.length).toBe(1);
  });
  it('4. 全绿前提 CAD holds → 优先级染色（绿>黄）', () => {
    const st = mk({ F: { text: 'x>2', color: 'green' }, Y: { text: 'y>1', color: 'yellow' }, Q: { text: 'x+y>3', color: 'gray' } });
    // ctx = establishedFacts([F, Y] 全体，均非灰)；ps = [F, Y]
    const au = tableAuditor({ [`${stmtKey(P('x>2'))} ∩ ${stmtKey(P('y>1'))} ‖ ${stmtKey(P('x>2'))} ∩ ${stmtKey(P('y>1'))} ⟹ ${stmtKey(P('x+y>3'))}`]: 'holds' });
    const r = judge(st, au, ['F', 'Y'], 'Q');
    expect(r.ok).toBe(true);
    expect(r.state!.props['Q']!.color).toBe('green');
  });
  it('5. 蓝+黄 → 蓝', () => {
    const st = mk({ B: { text: 'x>s', color: 'blue' }, Y: { text: 'y>0', color: 'yellow' }, Q: { text: 'x>s', color: 'gray' } });
    const r = judge(st, noAuditor, ['B', 'Y'], 'Q');
    expect(r.ok).toBe(true);
    expect(r.state!.props['Q']!.color).toBe('blue');
  });
  it('6. 自环 → E5_SELF_REFERENCE', () => {
    const st = mk({ P1: { text: 'x>2', color: 'gray' } });
    const r = judge(st, stubAuditor, ['P1'], 'P1');
    expect(r.feedback[0]!.code).toBe('E5_SELF_REFERENCE');
  });
  it('7. 前提互为经典否定 → E5_PREMISE_CONTRADICTION', () => {
    const st = mk({ A: { text: 'x>5', color: 'green' }, B: { text: 'x≤5', color: 'green' }, Q: { text: 'y>0', color: 'gray' } });
    const r = judge(st, stubAuditor, ['A', 'B'], 'Q');
    expect(r.feedback[0]!.code).toBe('E5_PREMISE_CONTRADICTION');
  });
  it('8. 前提 UNSAT（求解器域内）→ E5_PREMISE_CONTRADICTION', () => {
    const st = mk({ A: { text: 'x>5', color: 'green' }, B: { text: 'x<1', color: 'green' }, Q: { text: 'y>0', color: 'gray' } });
    // satisfiable 键 = judge 拼好的 ps 串：ctx([A,B]) + pForms([A,B]) → 四段
    const au = tableAuditor({}, { [`${stmtKey(P('x>5'))} ∩ ${stmtKey(P('x<1'))} ∩ ${stmtKey(P('x>5'))} ∩ ${stmtKey(P('x<1'))}`]: 'unsat' });
    const r = judge(st, au, ['A', 'B'], 'Q');
    expect(r.feedback[0]!.code).toBe('E5_PREMISE_CONTRADICTION');
  });
  it('9. CAD 反例 → E5_AUDIT_FAILED 且消息含数值', () => {
    const st = mk({ F: { text: 'x>2', color: 'green' }, Q: { text: 'x>9', color: 'gray' } });
    // ctx = establishedFacts([F])；ps = [F]
    const au = tableAuditor({ [`${stmtKey(P('x>2'))} ‖ ${stmtKey(P('x>2'))} ⟹ ${stmtKey(P('x>9'))}`]: { verdict: 'fails', counterexample: { assignments: { x: '0.5' } } } });
    const r = judge(st, au, ['F'], 'Q');
    expect(r.feedback[0]!.code).toBe('E5_AUDIT_FAILED');
    expect(r.feedback[0]!.message).toContain('x=0.5');
  });
  it('9b. CAD fails 但模型无可读赋值（assignments={}）→ 消息不含 "{}"（终审 #5）', () => {
    const st = mk({ F: { text: 'x>2', color: 'green' }, Q: { text: 'x>9', color: 'gray' } });
    const au = tableAuditor({ [`${stmtKey(P('x>2'))} ‖ ${stmtKey(P('x>2'))} ⟹ ${stmtKey(P('x>9'))}`]: { verdict: 'fails', counterexample: { assignments: {} } } });
    const r = judge(st, au, ['F'], 'Q');
    expect(r.feedback[0]!.code).toBe('E5_AUDIT_FAILED');
    expect(r.feedback[0]!.message).not.toContain('{}');
    expect(r.feedback[0]!.message).not.toContain('例如取');
  });
  it('10. 域外（stub unknown）→ E5_NOT_AUDITABLE，账本不变', () => {
    const st = mk({ F: { text: 'x>2', color: 'green' }, Q: { text: 'lim(x)=1', color: 'gray' } });
    const r = judge(st, stubAuditor, ['F'], 'Q');
    expect(r.ok).toBe(false);
    expect(r.feedback[0]!.code).toBe('E5_NOT_AUDITABLE');
    expect(r.state).toBeNull();
    expect(st.edges.length).toBe(0);
  });
  it('11. 只升级不降级：结论已绿，前提黄 → 保持绿', () => {
    const st = mk({ Y: { text: 'y>0', color: 'yellow' }, Q: { text: 'y>0', color: 'green' } });
    const r = judge(st, noAuditor, ['Y'], 'Q');
    expect(r.ok).toBe(true);
    expect(r.state!.props['Q']!.color).toBe('green');
  });
  it('12. 单前提自身 UNSAT → E5_PREMISE_CONTRADICTION（空真防护无条件，fix round 1）', () => {
    const st = mk({ W: { text: 'x>5 ∩ x<1', color: 'green' }, Y: { text: 'y>0', color: 'gray' } });
    // satisfiable 键 = ctx([W]) + pForms([W]) → 同键两段
    const au = tableAuditor({}, { [`${stmtKey(P('x>5 ∩ x<1'))} ∩ ${stmtKey(P('x>5 ∩ x<1'))}`]: 'unsat' });
    const r = judge(st, au, ['W'], 'Y');
    expect(r.feedback[0]!.code).toBe('E5_PREMISE_CONTRADICTION');
  });
});

// §7.5 部分判定（CAD 计划）：结论为合取时按支独立问 (context ∧ p) ⟹ 支。
describe('§7.5 部分判定（CAD 计划）', () => {
  it('两支中一支 CAD holds 一支 unknown → 通过、染色、加 unverified-link 角标', () => {
    const st = mk({ F: { text: 'x>2', color: 'green' }, Q1: { text: 'x>3', color: 'gray' }, Q2: { text: 'lim(x)=1', color: 'gray' }, Q: { text: 'x>3 ∩ lim(x)=1', color: 'gray' } });
    // 键协议 v2：ctx([F(x>2)]) ‖ ps([F(x>2)]) ⟹ 支(x>3)；另一支 lim(x)=1 查表缺失 → unknown
    const key1 = `${stmtKey(P('x>2'))} ‖ ${stmtKey(P('x>2'))} ⟹ ${stmtKey(P('x>3'))}`;
    const au = tableAuditor({ [key1]: 'holds' });
    const r = judge(st, au, ['F'], 'Q');
    expect(r.ok).toBe(true);
    expect(r.state!.props['Q']!.color).toBe('green');
    expect(r.state!.props['Q']!.badge).toBe('unverified-link');
  });
  it('单支 unknown → 整条拒绝（行为不变，回归钉）', () => {
    const st = mk({ F: { text: 'x>2', color: 'green' }, Q: { text: 'lim(x)=1', color: 'gray' } });
    const r = judge(st, stubAuditor, ['F'], 'Q');
    expect(r.feedback[0]!.code).toBe('E5_NOT_AUDITABLE');
  });
});

// 终审 I3：in(_, 内建数集) 守卫收窄后的健全性——ℕ 限定的全称不得实例化到 ℝ 排序候选。
// 独立 describe + 独立 env（m 为 'Real'）：与模块 ENV（m:'Nat'）的正例语义有意相对。
describe('I3 守卫收窄健全性（终审修复波）', () => {
  const ENV_REAL_M: Record<string, Sort> = { ...ENV, m: 'Real' };
  const PReal = (text: string): PropEntry['formula'] => {
    const r = parseFormula(text, ENV_REAL_M);
    if (!r.ok) throw new Error(`${text}: ${r.reason}`);
    return r.value.formula;
  };
  it('∀ℕ t,t≤x0（蓝）⟹ x0≥m+1（m 为 ℝ）：守卫不剥、结构不中、CAD 键不给 → E5_NOT_AUDITABLE', () => {
    let st = mkLedger();
    st = declareProp(st, { id: 'U2', params: [], formula: PReal('∀ℕ t, t≤x0'), color: 'blue', badge: null, source: 'declared' });
    st = declareProp(st, { id: 'Q2', params: [], formula: PReal('x0≥m+1'), color: 'gray', badge: null, source: 'declared' });
    const r = judge(st, noAuditor, ['U2'], 'Q2');
    expect(r.ok).toBe(false);
    expect(r.feedback[0]!.code).toBe('E5_NOT_AUDITABLE');
    expect(r.state).toBeNull();
    expect(st.edges.length).toBe(0);
  });
});

// 裁决 #14 输出二分（探针 p8 下游③）：数列 sup 的 s.r 改为指标形 ∀ℝ b>0, ∃ℕ n, aₙ>s-b 后，学生最自然的
// 声明 lem M1 = (ℕ *n) aₙ>s-1 可经结构通道由 s.r 推出（规则 6 全称消去 b:=1，守卫 1>0 数值平凡真）。
// 修复前 s.r 为成员形式 ∃t, t∈aₙ ∩ t>s-b，与 ∃n, aₙ>s-1 结构不同，结构通道走不到。
describe('裁决 #14：数列 sup 输出二分，s.r 指标形下游（结构通道）', () => {
  it('⒛ s.r ⟹ lem M1 = (ℕ *n) aₙ>s-1：judge 结构通道命中，M1 蓝、n 激活', () => {
    let st = mkLedger({ conditionGroups: [], conclusionGroups: [], allowedTheoremFns: ['sup'] });
    st = applyConstruct(st, { name: 'aₙ', sort: 'Seq', kind: 'new' }).state ?? st;
    st = applyDecl(st, 'B', [], ex('M', 'Real', fa('n', 'Nat', le(vr('aₙ', 'Seq'), vr('M', 'Real'))))).state ?? st;
    st = setColor(st, 'B', 'blue');
    const sup = applyTheoremFn(st, noAuditor, 'sup', ['seq aₙ'], 's', ['B']);
    expect(sup.ok).toBe(true);
    if (!sup.ok) return;
    st = sup.state!;
    // typed 形 (ℕ *n)（Ruling P3）：声明组新变量，断言闭包折成 ∃n:Nat, aₙ>s-1——
    // 走 engine 同款解析路径（parseDeclStep + 账本 env）
    const d = parseDeclStep('lem M1 = (ℕ *n) aₙ>s-1', envOfState(st));
    expect(d.ok).toBe(true);
    if (!d.ok) return;
    const decl = applyDecl(st, 'M1', d.value.params, d.value.formula);
    expect(decl.ok).toBe(true);
    if (!decl.ok) return;
    st = decl.state!;
    const r = judge(st, noAuditor, ['s.r'], 'M1');
    expect(r.ok).toBe(true);
    expect(r.usedPropIds).toContain('s.r');
    expect(r.state!.props['M1']!.color).toBe('blue');
    expect(r.state!.vars['n']!.active).toBe(true);
  });
  it('⒛b 审查修复（Ruling P5）：bound 非实数值项的两条探针均被拒——MB ⟹ s≤aₙ₊₁、∀ℕ n,aₙ≤n ⟹ s≤n → E5_NOT_AUDITABLE', () => {
    // 同 ⒚ 的真实状态：sup 后 MB = ∀ℕ n, aₙ≤aₙ₊₁ 蓝（单调递增条件，mono_bounded 流程里与 s.p 并存）。
    // 修复前：MB 经 canon 后结论首参是 Seq 变量 aₙ，boundShape 把它当成「aₙ 以 aₙ₊₁ 为上界」，
    // judge(['MB'],'Q1') 对 Q1 = s≤aₙ₊₁ 给出 ok（「本步用到：MB、s.p」）——背景规则假阳性
    let st = mkLedger({ conditionGroups: [], conclusionGroups: [], allowedTheoremFns: ['sup'] });
    st = applyConstruct(st, { name: 'aₙ', sort: 'Seq', kind: 'new' }).state ?? st;
    st = applyDecl(st, 'B', [], ex('M', 'Real', fa('n', 'Nat', le(vr('aₙ', 'Seq'), vr('M', 'Real'))))).state ?? st;
    st = setColor(st, 'B', 'blue');
    const sup = applyTheoremFn(st, noAuditor, 'sup', ['seq aₙ'], 's', ['B']);
    expect(sup.ok).toBe(true);
    if (!sup.ok) return;
    st = sup.state!;
    st = applyDecl(st, 'MB', [], fa('n', 'Nat', le(vr('aₙ', 'Seq'), vr('aₙ₊₁', 'Seq')))).state ?? st;
    st = setColor(st, 'MB', 'blue');
    // 探针①：s≤aₙ₊₁（aₙ₊₁ 按后继下标约定解析为 Seq）
    const q1 = parseDeclStep('lem Q1 = s≤aₙ₊₁', envOfState(st));
    expect(q1.ok).toBe(true);
    if (!q1.ok) return;
    st = applyDecl(st, 'Q1', q1.value.params, q1.value.formula).state ?? st;
    const r1 = judge(st, noAuditor, ['MB'], 'Q1');
    expect(r1.ok).toBe(false);
    expect(r1.feedback[0]!.code).toBe('E5_NOT_AUDITABLE');
    // 探针②：W = ∀ℕ n, aₙ≤n ⟹ s≤n（n 自由）。W 先声明（n 作量词变量），再构造 ℕ n 供 Q2 引用
    st = applyDecl(st, 'W', [], fa('n', 'Nat', le(vr('aₙ', 'Seq'), vr('n', 'Nat')))).state ?? st;
    st = setColor(st, 'W', 'blue');
    st = applyConstruct(st, { name: 'n', sort: 'Nat', kind: 'new' }).state ?? st;
    const q2 = parseDeclStep('lem Q2 = s≤n', envOfState(st));
    expect(q2.ok).toBe(true);
    if (!q2.ok) return;
    st = applyDecl(st, 'Q2', q2.value.params, q2.value.formula).state ?? st;
    const r2 = judge(st, noAuditor, ['W'], 'Q2');
    expect(r2.ok).toBe(false);
    expect(r2.feedback[0]!.code).toBe('E5_NOT_AUDITABLE');
  });
});

// 裁决 #17 B（T3 遗留收口，账级）：sup_least 背景规则对 boundShape 旧两支（成员支/ℕ 哨兵支）的 bound 不设限——
// 恒真式 ∀t, t∈A ⟹ t≤t+1 被提取为「A 以 t+1 为上界」，与学生结论 s≤t+1（t 自由）配对 → 假阳性。
// 修复前：judge(['U'], 'Q') 对 Q = s≤t+1 给出 ok（「本步用到：U、s.p」）。函数级钉见 audit.test「背景规则 sup_least」。
describe('裁决 #17 B：恒真式上界形不配 sup_least（账级）', () => {
  function supSetA() {
    let st = mkLedger({ conditionGroups: [], conclusionGroups: [], allowedTheoremFns: ['sup'] });
    st = applyConstruct(st, { name: 'A', sort: 'RSet', kind: 'new' }).state ?? st;
    st = applyConstruct(st, { name: 't', sort: 'Real', kind: 'new' }).state ?? st;
    // B = ∃ℝ M, ∀ℝ t, t∈A ⟹ t≤M（上界）、E = 1∈A（非空见证，规则 7 num 见证）→ 蓝
    st = applyDecl(st, 'B', [], ex('M', 'Real', fa('t', 'Real', imp(atom('in', vr('t', 'Real'), vr('A', 'RSet')), le(vr('t', 'Real'), vr('M', 'Real')))))).state ?? st;
    st = setColor(st, 'B', 'blue');
    st = applyDecl(st, 'E', [], atom('in', num('1'), vr('A', 'RSet'))).state ?? st;
    st = setColor(st, 'E', 'blue');
    const sup = applyTheoremFn(st, noAuditor, 'sup', ['set A'], 's', ['B', 'E']);
    expect(sup.ok).toBe(true);
    return sup.ok ? sup.state! : st;
  }
  it('⒜ U = ∀ℝ t, t∈A ⟹ t≤t+1（蓝，恒真式）⟹ Q = s≤t+1 → E5_NOT_AUDITABLE（修复前 ok：sup_least 假阳性）', () => {
    let st = supSetA();
    expect(st.props['s.p']!.formula).toEqual(fa('t', 'Real', imp(atom('in', vr('t', 'Real'), vr('A', 'RSet')), le(vr('t', 'Real'), vr('s', 'Real')))));
    st = applyDecl(st, 'U', [], fa('t', 'Real', imp(atom('in', vr('t', 'Real'), vr('A', 'RSet')), le(vr('t', 'Real'), bin('plus', vr('t', 'Real'), num('1'))))))!.state ?? st;
    st = setColor(st, 'U', 'blue');
    const q = parseDeclStep('lem Q = s≤t+1', envOfState(st));
    expect(q.ok).toBe(true);
    if (!q.ok) return;
    st = applyDecl(st, 'Q', q.value.params, q.value.formula).state ?? st;
    const r = judge(st, noAuditor, ['U'], 'Q');
    expect(r.ok).toBe(false);
    expect(r.feedback[0]!.code).toBe('E5_NOT_AUDITABLE');
  });
  it('⒝ 对照保留：U′ = ∀ℝ t, t∈A ⟹ t≤y（y 自由 Real）⟹ Q′ = s≤y → 结构命中（sup_least 合法用法）', () => {
    let st = supSetA();
    st = applyConstruct(st, { name: 'y', sort: 'Real', kind: 'new' }).state ?? st;
    st = applyDecl(st, 'U2', [], fa('t', 'Real', imp(atom('in', vr('t', 'Real'), vr('A', 'RSet')), le(vr('t', 'Real'), vr('y', 'Real'))))).state ?? st;
    st = setColor(st, 'U2', 'blue');
    const q = parseDeclStep('lem Q2 = s≤y', envOfState(st));
    expect(q.ok).toBe(true);
    if (!q.ok) return;
    st = applyDecl(st, 'Q2', q.value.params, q.value.formula).state ?? st;
    const r = judge(st, noAuditor, ['U2'], 'Q2');
    expect(r.ok).toBe(true);
    expect(r.usedPropIds).toContain('s.p');
    expect(r.state!.props['Q2']!.color).toBe('blue');
  });
});

// 裁决 #21（终审 I1b，账级）：规则 6 候选卫生——候选的自由变量不得与**事实体**的绑定器撞名（#18 的对偶）。
// 修复前：F = ∀ℝ v, ∃ℝ y, v<y（真）⟹ Q = ∃ℝ y, y<y（假）经结构通道「全称消去（v:=y）」通过——规则 6 取 target
// 自己的绑定变量 y 实例化 v，y 被事实体的 ∃y 捕获，得 ∃y, y<y ＝ Q 自身；judge 把假命题 Q 染蓝。
// 现实可达性低（须恰写「对角实例」形的假存在命题；可判定域内的假前提还会被 SAT 预检拦住），但修法极小。
// 修复后结构不中 → CAD：真前提 ⟹ 假结论 fails → E5_AUDIT_FAILED、不记边。函数级钉见 audit.test「规则 6 候选卫生」。
describe('裁决 #21：规则 6 候选卫生（账级）', () => {
  // 独立 env：模块级 ENV 含 y（量词变量不得与账本变量撞名），本组公式只用 v/y 两个绑定变量与账本变量 x
  const env: Record<string, Sort> = { x: 'Real' };
  const PQ = (text: string): PropEntry['formula'] => {
    const r = parseFormula(text, env);
    if (!r.ok) throw new Error(`${text}: ${r.reason}`);
    return r.value.formula;
  };
  function mkFQ(): LedgerState {
    let st = mkLedger();
    st = applyConstruct(st, { name: 'x', sort: 'Real', kind: 'new' }).state ?? st;
    st = declareProp(st, { id: 'F', params: [], formula: PQ('∀ℝ v, ∃ℝ y, v<y'), color: 'blue', badge: null, source: 'declared' });
    st = declareProp(st, { id: 'Q', params: [], formula: PQ('∃ℝ y, y<y'), color: 'gray', badge: null, source: 'declared' });
    return st;
  }
  it('⒞ F = ∀ℝ v, ∃ℝ y, v<y（蓝）⟹ Q = ∃ℝ y, y<y → E5_AUDIT_FAILED、不记边（修复前 ok：结构通道捕获命中、Q 染蓝）', () => {
    const st = mkFQ();
    // 键协议 v2：ctx = establishedFacts([F])（canon 后——Real 量词不归一，即原形）‖ ps = [F] ⟹ Q（canon 后＝原形）
    const kf = stmtKey(PQ('∀ℝ v, ∃ℝ y, v<y'));
    const kq = stmtKey(PQ('∃ℝ y, y<y'));
    const au = tableAuditor({ [`${kf} ‖ ${kf} ⟹ ${kq}`]: { verdict: 'fails', counterexample: { assignments: { y: '1' } } } });
    const r = judge(st, au, ['F'], 'Q');
    expect(r.ok).toBe(false);
    expect(r.feedback[0]!.code).toBe('E5_AUDIT_FAILED');
    expect(r.state).toBeNull();
    expect(st.edges.length).toBe(0);
    // 结构通道确已关闭（不依赖 CAD 判定）：桩审计器（恒 unknown）下同样拒绝——E5_NOT_AUDITABLE
    const r0 = judge(st, noAuditor, ['F'], 'Q');
    expect(r0.ok).toBe(false);
    expect(r0.feedback[0]!.code).toBe('E5_NOT_AUDITABLE');
  });
  it('⒟ 对照保留：同一 F ⟹ Q′ = ∃ℝ y, x<y（Real 候选 x 实例化 v）→ 结构通道「全称消去」命中，Q′ 蓝', () => {
    let st = mkFQ();
    st = declareProp(st, { id: 'Q2', params: [], formula: PQ('∃ℝ y, x<y'), color: 'gray', badge: null, source: 'declared' });
    const r = judge(st, noAuditor, ['F'], 'Q2');
    expect(r.ok).toBe(true);
    expect(r.usedPropIds).toContain('F');
    expect(r.state!.props['Q2']!.color).toBe('blue');
  });
});
