import { describe, it, expect } from 'vitest';
import { gt, vr, num } from '../../src/statement';
import { mkLedger } from './helpers';
import { applyConstruct, applyDecl } from '../../src/v2/decl';
import { applyNotice } from '../../src/v2/notice';
import { tableAuditor } from '../../src/v2/auditor';
import { stmtKey } from '../../src/v2/auditor';

describe('applyNotice', () => {
  it('默认：保持黄', () => {
    let st = mkLedger();
    st = applyDecl(st, 'N1', [], gt(num('1'), num('0'))).state ?? st;
    const r = applyNotice(st, { implies: () => ({ verdict: 'unknown' }), satisfiable: () => 'unknown' }, 'N1');
    expect(r.ok).toBe(true);
    expect(r.state!.props['N1']!.color).toBe('yellow');
  });
  it('CAD 有效 → 绿 + cad-verified 角标', () => {
    let st = mkLedger();
    st = applyDecl(st, 'N1', [], gt(num('1'), num('0'))).state ?? st;
    const au = tableAuditor({ [` ⟹ ${stmtKey(gt(num('1'), num('0')))}`]: 'holds' });
    const r = applyNotice(st, au, 'N1');
    expect(r.state!.props['N1']!.color).toBe('green');
    expect(r.state!.props['N1']!.badge).toBe('cad-verified');
  });
  it('CAD 给出反例 → 保持黄 + 警告含 q=-1', () => {
    let st = mkLedger();
    st = applyConstruct(st, { name: 'q', sort: 'Real', kind: 'new' }).state ?? st;
    st = applyDecl(st, 'N1', [], gt(vr('q', 'Real'), num('0'))).state ?? st;
    const au = tableAuditor({ [` ⟹ ${stmtKey(gt(vr('q', 'Real'), num('0')))}`]: { verdict: 'fails', counterexample: { assignments: { q: '-1' } } } });
    const r = applyNotice(st, au, 'N1');
    expect(r.state!.props['N1']!.color).toBe('yellow');
    expect(r.feedback[0]!.message).toContain('q=-1');
  });
});
