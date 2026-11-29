// 反馈错误码与中文消息表（spec §6.1 / 计划 Task 6）

export type ErrorCode =
  | 'E0_PARSE_ERROR'
  | 'E0_UNKNOWN_TEMPLATE'
  | 'E1_UNINTRODUCED_VAR'
  | 'E1_NOT_FORALL_GOAL'
  | 'E1_NOT_IMPLIES_GOAL'
  | 'E1_QUANTIFIER_ORDER'
  | 'E1_DUP_VAR'
  | 'E1_EXISTS_EXTRA'
  | 'E2_THEOREM_NOT_ALLOWED'
  | 'E2_PRECONDITION_MISSING'
  | 'E2_CLAIM_MISMATCH'
  | 'E3_CASE_DECL_MISSING'
  | 'E3_GOAL_MISMATCH'
  | 'E3_ALREADY_COMPLETE'
  | 'E3_NOT_EXHAUSTIVE'
  | 'E3_PREMATURE_QED'
  | 'E3_NOTHING_TO_CONCLUDE'
  | 'W_REDUNDANT'
  | 'E4_UNVERIFIED_CONTENT'
  | 'OK_STEP'
  | 'OK_GOAL_DISCHARGED'
  | 'OK_MILESTONE_COMPLETE'
  // —— v2 码收编（交接④，additive：只追加，v1 既有成员不动）——
  // v2 声明/定理函数关（templates 见 v2/messages.ts）
  | 'E1_DUP_PROP'
  | 'E1_VAR_INACTIVE'
  | 'E1_VAR_SORT'
  | 'E2_FN_ARG_BAD'
  // E5 判断/推导审计
  | 'E5_UNKNOWN_PROP'
  | 'E5_SELF_REFERENCE'
  | 'E5_PREMISE_CONTRADICTION'
  | 'E5_AUDIT_FAILED'
  | 'E5_NOT_AUDITABLE'
  // E6 直译/反证/矛盾
  | 'E6_COND_NOT_RECAP'
  | 'E6_BRANCH_EXISTS'
  | 'E6_REFUTE_NOT_NEGATION'
  | 'E6_CONTRA_NOT_USED'
  | 'E6_CONTRA_TARGET_MISMATCH'
  | 'E6_CONTRA_GRAY'
  | 'E6_CONTRA_NOT_NEGATION'
  | 'E6_NO_BRANCH'
  // E7 证毕
  | 'E7_QED_CONDITION_MISSING'
  | 'E7_QED_CONCLUSION_MISSING'
  | 'OK_PROVED'
  // 注意语句 / 已绿提示
  | 'W_NOTICE_YELLOW'
  | 'W_NOTICE_FALSE'
  | 'W_NOTICE_FALSE_NOCEX'
  | 'W_ALREADY_GREEN';

export type Severity = 'error' | 'warning' | 'info' | 'success';

export interface Feedback {
  code: ErrorCode;
  severity: Severity;
  message: string;
  slot?: string;
  hint?: string;
}

export const fb = {
  error(code: ErrorCode, message: string, opts?: Partial<Pick<Feedback, 'slot' | 'hint'>>): Feedback {
    return { code, severity: 'error', message, ...opts };
  },
  warn(code: ErrorCode, message: string, opts?: Partial<Pick<Feedback, 'slot' | 'hint'>>): Feedback {
    return { code, severity: 'warning', message, ...opts };
  },
  info(code: ErrorCode, message: string, opts?: Partial<Pick<Feedback, 'slot' | 'hint'>>): Feedback {
    return { code, severity: 'info', message, ...opts };
  },
  ok(code: ErrorCode, message: string, opts?: Partial<Pick<Feedback, 'slot' | 'hint'>>): Feedback {
    return { code, severity: 'success', message, ...opts };
  },
};

const TEMPLATES: Partial<Record<ErrorCode, string>> = {
  E0_PARSE_ERROR: '无法解析槽位「{slot}」中的内容：{reason}',
  E0_UNKNOWN_TEMPLATE: '未知的句式「{id}」，请从句式列表中选择。',
  E1_UNINTRODUCED_VAR: '变量「{name}」尚未引入。请先用『取任意 / 假设 / 选择 / 记』引入它。',
  E1_NOT_FORALL_GOAL: '当前目标是「{goal}」，不是全称命题，不能用『取任意』。',
  E1_NOT_IMPLIES_GOAL: '当前目标是「{goal}」，不是「若…则…」型命题，不能用『假设』。',
  E1_QUANTIFIER_ORDER: '当前目标要求引入类型为「{expected}」的变量，而不是「{given}」。请检查量词顺序。',
  E1_DUP_VAR: '变量「{name}」已存在，请换一个名字，避免遮蔽。',
  E1_EXISTS_EXTRA: '对存在命题（∃）应使用『选择』给出具体例子，而不是『取任意』。',
  E2_THEOREM_NOT_ALLOWED: '本题只允许使用：{allowed}。「{thm}」不在本题白名单中。',
  E2_PRECONDITION_MISSING: '引用「{thm}」前需先确立前提：{missing}。可先用『我们断言』逐步证明它们。',
  E2_CLAIM_MISMATCH: '『{given}』与「{thm}」的结论不符。该定理此处应给出：{expected}',
  E3_CASE_DECL_MISSING: '分情况讨论后，须先声明『情况 ({expected})』再继续。',
  E3_GOAL_MISMATCH: '『只需证』的内容应与当前目标「{goal}」一致（定义展开除外）。',
  E3_ALREADY_COMPLETE: '证明已完成，没有待证目标。',
  E3_NOT_EXHAUSTIVE: '无法确认两种情况穷尽（{reason}）。请使用形如「x<c 或 x≥c」的三分形式，或先证明「P 或 Q」。',
  E3_PREMATURE_QED: '还有未完成的目标「{goal}」，不能『证毕』。',
  E3_NOTHING_TO_CONCLUDE: '结论「{given}」目前无法从已确立的事实或当前目标中得出。',
  W_REDUNDANT: '{reason}',
  E4_UNVERIFIED_CONTENT: '此内容未做数值验证：{given}',
  OK_STEP: '本句成立。',
  OK_GOAL_DISCHARGED: '目标「{goal}」已完成。',
  OK_MILESTONE_COMPLETE: '证明完成！所有目标都已证毕。',
};

export function mkMsg(code: ErrorCode, vars: Record<string, string>): string {
  const tpl = TEMPLATES[code];
  if (tpl === undefined) return code;
  const needed = [...tpl.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!);
  if (needed.some((k) => vars[k] === undefined)) return code;
  return tpl.replace(/\{(\w+)\}/g, (_, k: string) => vars[k] ?? '?');
}
