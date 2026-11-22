import { describe, it, expect } from 'vitest';
import { gt, le, vr } from '../../src/statement';
import { mkLedger, noAuditor } from './helpers';
import { tableAuditor, stmtKey, stubAuditor } from '../../src/v2/auditor';
import { judge } from '../../src/v2/judge';
import { declareProp } from '../../src/v2/ledger';
import { parseFormula } from '../../src/v2/parse';
import type { LedgerState, PropColor, PropEntry } from '../../src/v2/types';
import type { Sort } from '../../src/types';

const ENV: Record<string, Sort> = { x: 'Real', y: 'Real', s: 'Real', x0: 'Real', m: 'Real' };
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
  it('2. 全称消去：U ⟹ x0≥m+1（对称实例化，ℕ 约定归一）', () => {
    const st = mk({ U: { text: '∀ℕ t, t≤x0', color: 'blue' }, Q: { text: 'x0≥m+1', color: 'gray' } });
    const r = judge(st, noAuditor, ['U'], 'Q');
    expect(r.ok).toBe(true);
    expect(r.state!.props['Q']!.color).toBe('blue');
    expect(r.state!.edges[0]!.premises).toEqual(['U']);
  });
  it('3. 含灰支：CAD holds 只记边不染色', () => {
    const st = mk({ G: { text: 'x>5', color: 'gray' }, F: { text: 'x>2', color: 'green' }, Q: { text: 'x>3', color: 'gray' } });
    const au = tableAuditor({ [`${stmtKey(P('x>5'))} ∩ ${stmtKey(P('x>2'))} ⟹ ${stmtKey(P('x>3'))}`]: 'holds' });
    const r = judge(st, au, ['G', 'F'], 'Q');
    expect(r.ok).toBe(true);
    expect(r.state!.props['Q']!.color).toBe('gray');
    expect(r.state!.edges.length).toBe(1);
  });
  it('4. 全绿前提 CAD holds → 优先级染色（绿>黄）', () => {
    const st = mk({ F: { text: 'x>2', color: 'green' }, Y: { text: 'y>1', color: 'yellow' }, Q: { text: 'x+y>3', color: 'gray' } });
    const au = tableAuditor({ [`${stmtKey(P('x>2'))} ∩ ${stmtKey(P('y>1'))} ⟹ ${stmtKey(P('x+y>3'))}`]: 'holds' });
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
    const au = tableAuditor({}, { [`${stmtKey(P('x>5'))} ∩ ${stmtKey(P('x<1'))}`]: 'unsat' });
    const r = judge(st, au, ['A', 'B'], 'Q');
    expect(r.feedback[0]!.code).toBe('E5_PREMISE_CONTRADICTION');
  });
  it('9. CAD 反例 → E5_AUDIT_FAILED 且消息含数值', () => {
    const st = mk({ F: { text: 'x>2', color: 'green' }, Q: { text: 'x>9', color: 'gray' } });
    const au = tableAuditor({ [`${stmtKey(P('x>2'))} ⟹ ${stmtKey(P('x>9'))}`]: { verdict: 'fails', counterexample: { assignments: { x: '0.5' } } } });
    const r = judge(st, au, ['F'], 'Q');
    expect(r.feedback[0]!.code).toBe('E5_AUDIT_FAILED');
    expect(r.feedback[0]!.message).toContain('x=0.5');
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
    const au = tableAuditor({}, { [`${stmtKey(P('x>5 ∩ x<1'))}`]: 'unsat' });
    const r = judge(st, au, ['W'], 'Y');
    expect(r.feedback[0]!.code).toBe('E5_PREMISE_CONTRADICTION');
  });
});
