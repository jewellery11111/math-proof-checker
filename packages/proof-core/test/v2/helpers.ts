import type { LedgerConfig, LedgerState } from '../../src/v2/types';
import { initLedger } from '../../src/v2/types';
import { stubAuditor } from '../../src/v2/auditor';
import type { SemanticAuditor } from '../../src/v2/auditor';

export const emptyCfg: LedgerConfig = { conditionGroups: [], conclusionGroups: [], allowedTheoremFns: [] };

export function mkLedger(cfg: Partial<LedgerConfig> = {}): LedgerState {
  return initLedger({ ...emptyCfg, ...cfg });
}

export const noAuditor: SemanticAuditor = stubAuditor;
