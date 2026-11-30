import { describe, it, expect } from 'vitest';
import { gt, vr, num } from '../../src/statement';
import { mkLedger } from './helpers';
import { applyConstruct, applyDecl } from '../../src/v2/decl';
import { applyNotice } from '../../src/v2/notice';
import { tableAuditor, stmtKey } from '../../src/v2/auditor';
import { setColor } from '../../src/v2/ledger';

// 键协议 v3（fix round 1）：notice 送审 implies(env, [], [], c)——**真有效性**（空前提只证 c，
// 旧 [c] 前提使脚本断言 c∧¬c 恒 unsat、任何可翻译命题落 notice 即绿）。键 = ` ‖  ⟹ key(c)`
// （空 ctx 段 ` ‖ ` + 空 ps 段 + ` ⟹ `；tableAuditor 需显式给 holds 键才绿，缺键 unknown 保持黄）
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
    const k0 = stmtKey(gt(num('1'), num('0')));
    const au = tableAuditor({ [` ‖  ⟹ ${k0}`]: 'holds' });   // 1>0 数值命题真逻辑有效（域内恒真）
    const r = applyNotice(st, au, 'N1');
    expect(r.state!.props['N1']!.color).toBe('green');
    expect(r.state!.props['N1']!.badge).toBe('cad-verified');
  });
  it('CAD 给出反例 → 保持黄 + 警告含 q=-1', () => {
    let st = mkLedger();
    st = applyConstruct(st, { name: 'q', sort: 'Real', kind: 'new' }).state ?? st;
    st = applyDecl(st, 'N1', [], gt(vr('q', 'Real'), num('0'))).state ?? st;
    const kq = stmtKey(gt(vr('q', 'Real'), num('0')));
    const au = tableAuditor({ [` ‖  ⟹ ${kq}`]: { verdict: 'fails', counterexample: { assignments: { q: '-1' } } } });
    const r = applyNotice(st, au, 'N1');
    expect(r.state!.props['N1']!.color).toBe('yellow');
    expect(r.feedback[0]!.message).toContain('q=-1');
  });
  it('只升级不降级（终审 I7）：已绿命题 notice（CAD fails）→ 保持绿不变黄', () => {
    let st = mkLedger();
    st = applyDecl(st, 'N1', [], gt(vr('q', 'Real'), num('0'))).state ?? st;
    st = setColor(st, 'N1', 'green');
    const kq2 = stmtKey(gt(vr('q', 'Real'), num('0')));
    const au = tableAuditor({ [` ‖  ⟹ ${kq2}`]: { verdict: 'fails', counterexample: { assignments: { q: '-1' } } } });
    const r = applyNotice(st, au, 'N1');
    expect(r.ok).toBe(true);
    expect(r.state!.props['N1']!.color).toBe('green');
  });
  it('CAD 判 fails 但无反例数值（终审 M1）→ 文案「无反例数值」，不再复用「无法判定」', () => {
    let st = mkLedger();
    st = applyDecl(st, 'N1', [], gt(vr('q', 'Real'), num('0'))).state ?? st;
    const kq3 = stmtKey(gt(vr('q', 'Real'), num('0')));
    const au = tableAuditor({ [` ‖  ⟹ ${kq3}`]: 'fails' });
    const r = applyNotice(st, au, 'N1');
    expect(r.ok).toBe(true);
    expect(r.state!.props['N1']!.color).toBe('yellow');
    expect(r.feedback[0]!.message).toContain('无反例数值');
    expect(r.feedback[0]!.message).not.toContain('无法判定');
  });
});
