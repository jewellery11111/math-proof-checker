// 证毕（spec §6.8）：条件关 → 结论关
import type { ErrorCode } from '../feedback';
import { fb } from '../feedback';
import { v2Msg } from './messages';
import type { LedgerState } from './types';
import type { Sort } from '../types';
import { assertedForm } from './types';
import { alphaEqualSym } from '../matcher';
import type { HandlerResult } from './decl';

function err(code: ErrorCode, vars: Record<string, string>): HandlerResult {
  return { state: null, feedback: [fb.error(code, v2Msg(code, vars))], ok: false };
}

export function applyQed(st: LedgerState): HandlerResult {
  const greens = Object.values(st.props).filter((p) => p.color === 'green').map((p) => assertedForm(p));
  // 条件关
  for (let i = 0; i < st.cfg.conditionGroups.length; i++) {
    const group = st.cfg.conditionGroups[i]!;
    const hit = group.some((m) => greens.some((g) => alphaEqualSym(g, m)));
    if (!hit) return err('E7_QED_CONDITION_MISSING', { group: String(i + 1) });
  }
  // 结论关
  const conclHit = st.cfg.conclusionGroups.some((group) =>
    group.some((m) => greens.some((g) => alphaEqualSym(g, m))),
  );
  if (!conclHit) return err('E7_QED_CONCLUSION_MISSING', {});
  return { state: st, feedback: [fb.ok('OK_PROVED', v2Msg('OK_PROVED', {}))], ok: true };
}
