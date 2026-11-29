// 矛盾语句（spec §6.6）与放弃反证（增补操作）
import type { ErrorCode } from '../feedback';
import { fb } from '../feedback';
import { v2Msg } from './messages';
import type { LedgerState } from './types';
import type { Sort } from '../types';
import { assertedForm } from './types';
import { closeBranchWith, abortBranch, branchError, setColor } from './ledger';
import { negationPair } from './audit';
import type { HandlerResult } from './decl';

function err(code: ErrorCode, vars: Record<string, string>): HandlerResult {
  return { state: null, feedback: [fb.error(code, v2Msg(code, vars))], ok: false };
}

export function applyContradiction(st: LedgerState, left: string, right: string, qed: string): HandlerResult {
  // ① 用过反证
  if (st.branch === null || st.refutationTarget === null) {
    return err('E6_CONTRA_NOT_USED', { reason: '本句之前必须先使用「翻译-反证」。' });
  }
  // ② qed 是反证 q 空位命题
  if (qed !== st.refutationTarget) {
    return err('E6_CONTRA_TARGET_MISMATCH', { expected: st.refutationTarget, given: qed });
  }
  // ③ 两侧非灰（黄允许）
  const lp = st.props[left]; const rp = st.props[right];
  if (lp === undefined || rp === undefined) {
    return err('E5_UNKNOWN_PROP', { id: lp === undefined ? left : right });
  }
  if (lp.color === 'gray' || rp.color === 'gray') {
    return err('E6_CONTRA_GRAY', { gray: lp.color === 'gray' ? left : right });
  }
  // ④ 经典否定互斥
  if (!negationPair(assertedForm(lp), assertedForm(rp))) {
    return err('E6_CONTRA_NOT_NEGATION', { left, right });
  }
  // 通过：关枝（qed 改绿并入），含黄侧 → 黄 + 角标（裁决三.3 试运行）
  const hasYellow = lp.color === 'yellow' || rp.color === 'yellow';
  let out = closeBranchWith(st);
  if (hasYellow) out = setColor(out, qed, 'yellow', 'unverified-link');
  return { state: out, feedback: [fb.ok('OK_STEP', `「${left}」与「${right}」矛盾，故「${qed}」成立。`)], ok: true };
}

export function applyAbort(st: LedgerState): HandlerResult {
  if (branchError(st) === null && st.branch === null) return err('E6_NO_BRANCH', {});
  const out = abortBranch(st);
  return { state: out, feedback: [fb.ok('OK_STEP', '已放弃反证，分支内命题与激活变量全部作废。')], ok: true };
}
