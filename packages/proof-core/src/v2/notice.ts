// 注意语句（spec §6.7）：不审计直接黄；后台 CAD 有效则升绿（第三轮裁决一.4）
import { fb } from '../feedback';
import { v2Msg } from './messages';
import type { LedgerState } from './types';
import type { Sort } from '../types';
import { assertedForm } from './types';
import { setColor } from './ledger';
import { conjuncts } from '../matcher';
import type { HandlerResult } from './decl';
import type { SemanticAuditor } from './auditor';

export function applyNotice(st: LedgerState, auditor: SemanticAuditor, prop: string): HandlerResult {
  const p = st.props[prop];
  if (p === undefined) return { state: null, feedback: [fb.error('E5_UNKNOWN_PROP' as never, v2Msg('E5_UNKNOWN_PROP', { id: prop }))], ok: false };
  const target = assertedForm(p);
  const parts = conjuncts(target);
  const verdicts = parts.map((c) => auditor.implies([], c));
  if (verdicts.every((v) => v.verdict === 'holds')) {
    const out = setColor(st, prop, 'green', 'cad-verified');
    return { state: out, feedback: [fb.ok('OK_STEP', `注意到「${prop}」成立（CAD 已验证）。`)], ok: true };
  }
  const failed = verdicts.find((v) => v.verdict === 'fails');
  if (failed !== undefined && failed.counterexample !== undefined) {
    const cex = Object.entries(failed.counterexample.assignments).map(([k, v]) => `${k}=${v}`).join(', ');
    const out = setColor(st, prop, 'yellow');
    return { state: out, feedback: [fb.warn('W_NOTICE_FALSE' as never, v2Msg('W_NOTICE_FALSE', { cex }))], ok: true };
  }
  const out = setColor(st, prop, 'yellow');
  return { state: out, feedback: [fb.warn('W_NOTICE_YELLOW' as never, v2Msg('W_NOTICE_YELLOW', { id: prop }))], ok: true };
}
