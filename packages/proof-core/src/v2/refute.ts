// 翻译-直译 / 翻译-反证（spec §6.4–§6.5）
import type { ErrorCode } from '../feedback';
import { fb } from '../feedback';
import { v2Msg } from './messages';
import type { LedgerState } from './types';
import type { Sort } from '../types';
import { assertedForm } from './types';
import { openBranch, setColor, activateVar, branchError, abortBranch, envOfState } from './ledger';
import { negationPair } from './audit';
import { alphaEqualSym } from '../matcher';
import { applyDecl, type HandlerResult } from './decl';
import { parseDeclStep } from './statements';
import type { SemanticAuditor } from './auditor';

function err(code: ErrorCode, vars: Record<string, string>): HandlerResult {
  return { state: null, feedback: [fb.error(code, v2Msg(code, vars))], ok: false };
}

/** 等价：结构一致，或 CAD 双向 holds（stub 下退化为结构） */
function equivalent(st: LedgerState, auditor: SemanticAuditor, formula: ReturnType<typeof assertedForm>, member: ReturnType<typeof assertedForm>): boolean {
  if (alphaEqualSym(formula, member)) return true;
  // 契约 v2：sortEnv 取账本；等价双向送审（formula ⟹ member / member ⟹ formula）空上下文
  const env = envOfState(st);
  const f = auditor.implies(env, [], [formula], member);
  const b = auditor.implies(env, [], [member], formula);
  return f.verdict === 'holds' && b.verdict === 'holds';
}

export function applyTranslate(st: LedgerState, auditor: SemanticAuditor, conclusion: string): HandlerResult {
  const p = st.props[conclusion];
  if (p === undefined) return err('E5_UNKNOWN_PROP', { id: conclusion });
  if (p.color === 'green') return { state: st, feedback: [fb.warn('W_ALREADY_GREEN', '该命题已是绿色。')], ok: true };
  const target = assertedForm(p);
  const groups = st.cfg.conditionGroups;
  if (groups.length === 0) return err('E6_COND_NOT_RECAP', { reason: '本题没有已录条件命题，无需依题意。' });
  const matched = groups.some((group) => group.some((member) => equivalent(st, auditor, target, member)));
  if (!matched) {
    const shown = groups.map((g) => g.map((m) => m.kind).join(' ∧ ')).join(' 或 ');
    return err('E6_COND_NOT_RECAP', { reason: `与条件命题组比对不一致（条件组形状：${shown}）。请复现原命题或其等价形式。` });
  }
  const out = setColor(st, conclusion, 'green');
  return { state: out, feedback: [fb.ok('OK_STEP', `依题意成立，「${conclusion}」已标绿。`)], ok: true };
}

export function applyRefute(
  st: LedgerState,
  auditor: SemanticAuditor,   // 预留：经典否定亦可用 CAD 辅助翻转比对；plan 1 仅结构
  target: string,
  negate: string,
  inlineDecl?: string,
  env: Record<string, Sort> = {},
): HandlerResult {
  const be = branchError(st);
  if (be !== null) return err('E6_BRANCH_EXISTS', { reason: be });
  const tp = st.props[target];
  if (tp === undefined) return err('E5_UNKNOWN_PROP', { id: target });
  // 1. 开枝（此后声明都进分枝作用域）
  let out = openBranch(st, target);
  // 2. 声明 p（内联或已有）
  if (inlineDecl !== undefined) {
    const d = parseDeclStep(inlineDecl, env);
    if (!d.ok) { const back = abortBranch(out); void back; return { state: null, feedback: [fb.error('E0_PARSE_ERROR', d.reason)], ok: false }; }
    const dr = applyDecl(out, d.value.name, d.value.params, d.value.formula);
    if (!dr.ok || dr.state === null) { abortBranch(out); return dr; }
    out = dr.state;
  } else if (out.props[negate] === undefined) {
    abortBranch(out);
    return err('E5_UNKNOWN_PROP', { id: negate });
  }
  // 3. 否命题审计（经典否定，第三轮裁决一.2）
  // 简报笔误订正：断言闭包把内联声明的形参折叠成 ∀（`lem S = (ℝ x) x≤0` → ∀x.x≤0），
  // 而目标的形参自由时（如 T=x>0）经典否定是自由变元形式 x≤0——仅比对闭包形式时
  // 简报自带的内联声明测试必败。故闭包形式不匹配时回退用声明的公式本体比对
  // （new 变量的 ∃ 折叠仍由闭包形式承担，量词翻转场景不受影响）。
  // 终审 T9（交接⑥）：回退必须是**双裸比较**（两侧声明公式本体 tRaw/nRaw），
  // 不能只把 n 侧裸化（tForm vs nRaw 的混合形）——目标带 formal 形参时 tForm=∀x.P 的
  // 否定归一为 ∃x.¬P，与 nRaw 形状恒失配，正确否定被误拒；混合形也锚不住逐点互否，
  // 会放行比 ¬t 更强的反设（裸形对裸形才两侧对称锚定）。反设与目标同形参开形互否
  // （T=(ℝ x) x>0、S=(ℝ x) x≤0）由此放行——refute.test.ts 回归锁两条。
  const tForm = assertedForm(out.props[target]!);
  const nEntry = out.props[negate]!;
  const nForm = assertedForm(nEntry);
  const tRaw = out.props[target]!.formula;
  // 终审 #3：双裸回退放行前加形参表守卫——两侧均带形参时长度相等且逐对 sort/kind 一致
  //（名字不要求同——双裸比对本就按各自名字 α 结构比），不满足 → 维持拒绝。否则
  // T=(ℝ x:Real) x>0 与 S=(ℤ x:Int) x≤0 的裸形互否被放行（matcher 的 α 等价忽略排序，
  // 闭包形又因 ∃/∀ 折叠恒失配），分枝内全称消取得 1≤0 → 假命题染绿。
  // 单侧无形参的自由变元混合形（refute.test.ts「内联声明」回归钉）沿用既有放行行为。
  const tParams = out.props[target]!.params;
  const nParams = nEntry.params;
  const paramsAligned =
    tParams.length === 0 || nParams.length === 0
    || (tParams.length === nParams.length
      && tParams.every((p1, i) => {
        const p2 = nParams[i]!;
        return p1.sort === p2.sort && p1.kind === p2.kind;
      }));
  if (!negationPair(tForm, nForm) && !(paramsAligned && negationPair(tRaw, nEntry.formula))) {
    abortBranch(out);
    return err('E6_REFUTE_NOT_NEGATION', { negate, target, hint: `正确的经典否定形如：${JSON.stringify(nForm).slice(0, 80)}…` });
  }
  // 3.5 反设命题与其新建变量移入分枝作用域（声明确实发生在开枝前）
  if (out.branch !== null) {
    const np = out.props[negate]!;
    out = { ...out, branch: {
      ...out.branch,
      propIds: [...out.branch.propIds, negate],
      newVars: [...out.branch.newVars, ...np.params.filter((q) => q.kind === 'new').map((q) => q.name)],
    } };
  }
  // 4. p 蓝 + 新变量激活（activateVar 自动进分枝回滚表）
  out = setColor(out, negate, 'blue');
  for (const prm of out.props[negate]!.params) {
    if (prm.kind === 'new') out = activateVar(out, prm.name, negate);
  }
  return { state: out, feedback: [fb.ok('OK_STEP', `反证成立：「${negate}」为「${target}」的经典否定，已标蓝进入反证分支。`)], ok: true };
}
