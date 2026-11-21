import type { LedgerConfig, LedgerState, PropColor, PropEntry } from '../../src/v2/types';
import { initLedger } from '../../src/v2/types';
import { gt, vr } from '../../src/statement';

// 注：stubAuditor / noAuditor 临时移除（v2/auditor 属 Task 6，届时恢复导出）。
export const emptyCfg: LedgerConfig = { conditionGroups: [], conclusionGroups: [], allowedTheoremFns: [] };

export function mkLedger(cfg: Partial<LedgerConfig> = {}): LedgerState {
  return initLedger({ ...emptyCfg, ...cfg });
}

export function num0() { return { kind: 'num' as const, value: '0' }; }

export function prop(id: string, color: PropColor = 'gray', formula = gt(vr('a', 'Real'), num0())): PropEntry {
  return { id, params: [], formula, color, badge: null, source: 'declared' };
}
