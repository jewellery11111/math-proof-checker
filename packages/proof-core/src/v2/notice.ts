// 注意语句（spec §6.7）：不审计直接黄；后台 CAD 有效则升绿（第三轮裁决一.4）
import type { ErrorCode } from '../feedback';
import { fb } from '../feedback';
import { v2Msg } from './messages';
import type { LedgerState, PropBadge, PropColor } from './types';
import type { Sort } from '../types';
import { assertedForm } from './types';
import { setColor, envOfState } from './ledger';
import { conjuncts } from '../matcher';
import type { HandlerResult } from './decl';
import type { SemanticAuditor } from './auditor';

// 终审 I7：notice 只升级不降级——灰0 < 黄1 < 绿2 < 蓝3，当前色不低于目标色时不改色
const COLOR_RANK: Record<PropColor, number> = { gray: 0, yellow: 1, green: 2, blue: 3 };

export function applyNotice(st: LedgerState, auditor: SemanticAuditor, prop: string): HandlerResult {
  const p = st.props[prop];
  if (p === undefined) return { state: null, feedback: [fb.error('E5_UNKNOWN_PROP', v2Msg('E5_UNKNOWN_PROP', { id: prop }))], ok: false };
  const target = assertedForm(p);
  const parts = conjuncts(target);
  // 有效性检查（真有效性，fix round 1）：空前提 ⟹ c——只证 c 逻辑有效（域声明下 ¬c 不可
  // 满足）。premises 传 [c] 的旧写法让脚本断言 c∧¬c → 恒 unsat → 任何可翻译命题落 notice 即
  // 绿 + cad-verified、与真假无关（Plan 1 T3 遗留健全性洞，Task 8 验收门审查发现）；
  // env 取账本登记排序（契约 v2——sortEnv 线程）
  const verdicts = parts.map((c) => auditor.implies(envOfState(st), [], [], c));
  const raise = (color: PropColor, badge: PropBadge = null): LedgerState =>
    COLOR_RANK[p.color] >= COLOR_RANK[color] ? st : setColor(st, prop, color, badge);
  if (verdicts.every((v) => v.verdict === 'holds')) {
    const out = raise('green', 'cad-verified');
    return { state: out, feedback: [fb.ok('OK_STEP', `注意到「${prop}」成立（CAD 已验证）。`)], ok: true };
  }
  const failed = verdicts.find((v) => v.verdict === 'fails');
  if (failed !== undefined) {
    const out = raise('yellow');
    if (failed.counterexample !== undefined) {
      const cex = Object.entries(failed.counterexample.assignments).map(([k, v]) => `${k}=${v}`).join(', ');
      return { state: out, feedback: [fb.warn('W_NOTICE_FALSE', v2Msg('W_NOTICE_FALSE', { cex }))], ok: true };
    }
    // 终审 M1：CAD 判 fails 但无数值反例时不再复用「CAD 无法判定」文案
    return { state: out, feedback: [fb.warn('W_NOTICE_FALSE_NOCEX', v2Msg('W_NOTICE_FALSE_NOCEX', {}))], ok: true };
  }
  const out = raise('yellow');
  return { state: out, feedback: [fb.warn('W_NOTICE_YELLOW', v2Msg('W_NOTICE_YELLOW', { id: prop }))], ok: true };
}
