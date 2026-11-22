// v2 引擎总装：十种步骤的解析与分发（spec §6）
import type { Feedback } from '../feedback';
import { fb } from '../feedback';
import type { LedgerState, LedgerStep } from './types';
import type { Sort } from '../types';
import {
  parseDeclStep, parseConstructStep, parseRefuteStep, parseContradictionStep, parseNoticeStep, parseTheoremFnStep,
} from './statements';
import { THEOREM_FNS, THEOREM_ZH } from './theorems';
import { applyDecl, applyConstruct, type HandlerResult } from './decl';
import { judge } from './judge';
import { applyTranslate, applyRefute } from './refute';
import { applyContradiction, applyAbort } from './contradiction';
import { applyNotice } from './notice';
import { applyTheoremFn, applyJudgedFn } from './theoremfn';
import { applyQed } from './qed';
import type { SemanticAuditor } from './auditor';

export interface LedgerCheckResult {
  state: LedgerState | null;
  feedback: Feedback[];
  ok: boolean;
  usedPropIds?: string[];
}

export function createLedgerChecker(auditor: SemanticAuditor): {
  step(st: LedgerState, step: LedgerStep): LedgerCheckResult;
} {
  const parseFail = (reason: string): LedgerCheckResult =>
    ({ state: null, feedback: [fb.error('E0_PARSE_ERROR', reason)], ok: false });
  const envOfState = (w: LedgerState): Record<string, Sort> =>
    Object.fromEntries(Object.values(w.vars).map((v) => [v.name, v.sort]));
  const wrap = (r: HandlerResult): LedgerCheckResult => ({ ...r, usedPropIds: undefined });

  const dispatch = (st: LedgerState, step: LedgerStep): LedgerCheckResult => {
    switch (step.kind) {
      case 'decl': {
        const d = parseDeclStep(step.text, envOfState(st));
        if (!d.ok) return parseFail(d.reason);
        return wrap(applyDecl(st, d.value.name, d.value.params, d.value.formula));
      }
      case 'construct': {
        // 控制器裁决（T4 审查提醒）：传 env——construct 尾项可能引用账本变量
        const c = parseConstructStep(step.text, envOfState(st));
        if (!c.ok) return parseFail(c.reason);
        return wrap(applyConstruct(st, c.value.decl, c.value.init, c.value.cond));
      }
      case 'judge': {
        // 结构化步骤：不解析文本，直接调 judge
        return judge(st, auditor, step.premises, step.conclusion);
      }
      case 'translate':
        return applyTranslate(st, auditor, step.conclusion);
      case 'refute': {
        return applyRefute(st, auditor, step.target, step.negate, step.inlineDecl, envOfState(st));
      }
      case 'contradiction': {
        const c = parseContradictionStep(`(${step.left})与(${step.right})矛盾，故(${step.qed})成立`);
        if (!c.ok) return parseFail(c.reason);
        return wrap(applyContradiction(st, c.value.left, c.value.right, c.value.qed));
      }
      case 'notice': {
        return wrap(applyNotice(st, auditor, step.prop));
      }
      case 'theoremFn': {
        // 判定型判定：fn 在 THEOREM_FNS 中 outSort === null → applyJudgedFn；
        // 结构化步骤直接带 premises/conclusion 字段即可（见 LedgerStep 定义）
        return isJudged(step) === true
          ? wrap(applyJudgedFn(st, auditor, step.fn, step.conclusion ?? '', step.premises[0] ?? '', step.args))
          : wrap(applyTheoremFn(st, auditor, step.fn, step.args, step.outVar, step.premises));
      }
      case 'qed': return wrap(applyQed(st));
      case 'abortRefutation': return wrap(applyAbort(st));
    }
  };

  return {
    step(st: LedgerState, step: LedgerStep): LedgerCheckResult {
      // 控制器裁决（T12 ③）：tpl/parseFormula 可能抛未捕获 Error——分发层统一 try/catch 兜底，
      // 任何 handler 异常都转为 E0_PARSE_ERROR 反馈，不得让引擎把异常抛给界面
      try {
        return dispatch(st, step);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        return { state: null, feedback: [fb.error('E0_PARSE_ERROR', msg)], ok: false };
      }
    },
  };
}

function isJudged(step: Extract<LedgerStep, { kind: 'theoremFn' }>): boolean {
  // 由 registry 决定：outSort === null 即判定型
  const def = THEOREM_FNS[THEOREM_ZH[step.fn] ?? step.fn];
  return def !== undefined && def.outSort === null;
}
