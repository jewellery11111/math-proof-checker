// v2 反馈中文模板（不改 v1 feedback.ts 的表）
import { mkMsg } from '../feedback';
export { mkMsg };
export const V2_TEMPLATES: Record<string, string> = {
  E1_DUP_PROP: '命题名「{name}」已被占用，请换一个名字。',
  E1_VAR_INACTIVE: '变量「{name}」当前不可用：{reason}',
  E1_VAR_SORT: '变量「{name}」的排序应为「{expected}」，而不是「{given}」。',
  // 控制器裁决（Task 8 遗留顺带补）：decl.ts 的 err() 走 v2Msg，缺这两条时界面显示裸码
  E1_DUP_VAR: '变量「{name}」已存在，请换一个名字，避免遮蔽。',
  E1_UNINTRODUCED_VAR: '变量「{name}」尚未引入。',
  // Task 12：定理函数参数无法解析/排序不符（白名单/前提缺失沿用 v1 的 E2_THEOREM_NOT_ALLOWED / E2_PRECONDITION_MISSING）
  E2_FN_ARG_BAD: '「{thm}」的参数不合法：{reason}',
  // 终审 I1：三类错误码此前无模板、界面对用户显示裸码（中文语义与 v1 feedback.ts 一致）
  E0_UNKNOWN_TEMPLATE: '未知的句式或定理「{id}」，请从列表中选择。',
  E2_THEOREM_NOT_ALLOWED: '本题只允许使用：{allowed}。「{thm}」不在本题白名单中。',
  E2_PRECONDITION_MISSING: '引用「{thm}」前需在所给前提中给出：{missing}。',
  E5_UNKNOWN_PROP: '命题「{id}」尚未声明。',
  E5_SELF_REFERENCE: '（{id}）⟹（{id}）是自环，不构成推导。',
  E5_PREMISE_CONTRADICTION: '{reason}',
  E5_AUDIT_FAILED: '推导不成立{cex}：({premises})⟹({conclusion})。',
  E5_NOT_AUDITABLE: '该推导无法审计（超出可判定域）。可将结论改用注意语句标黄，或改写命题。',
  E6_COND_NOT_RECAP: '「依题意」不通过：{reason}',
  E6_BRANCH_EXISTS: '{reason}',
  E6_REFUTE_NOT_NEGATION: '「{negate}」不是「{target}」的经典否定。{hint}',
  E6_CONTRA_NOT_USED: '{reason}',
  E6_CONTRA_TARGET_MISMATCH: '矛盾语句的「故」必须是反证目标「{expected}」，而不是「{given}」。',
  E6_CONTRA_GRAY: '「{gray}」仍是灰色（未确立），不能参与矛盾收尾。',
  E6_CONTRA_NOT_NEGATION: '「{left}」与「{right}」不互为经典否定。',
  E6_NO_BRANCH: '当前没有进行中的反证分支。',
  W_ALREADY_GREEN: '{reason}',
  W_NOTICE_YELLOW: '「{id}」保持黄色（未验证；CAD 无法判定）。',
  W_NOTICE_FALSE: '注意：该命题疑似不成立（反例：{cex}），已保持黄色——请检查后再使用。',
  // 终审 M1：CAD 判 fails 但求解器未给出反例数值时的无数值版文案
  W_NOTICE_FALSE_NOCEX: '注意：CAD 判定该命题不成立（无反例数值），已保持黄色——请检查后再使用。',
  // Task 13：证毕条件关/结论关与证明完成
  E7_QED_CONDITION_MISSING: '尚不能证毕：第 {group} 组题目条件还没有被「依题意」确立为绿。',
  E7_QED_CONCLUSION_MISSING: '尚不能证毕：还没有任何与题目结论等价的命题被证明为绿。',
  OK_PROVED: '证明完成！题目条件与结论均已确立。',
};
export function v2Msg(code: string, vars: Record<string, string>): string {
  const tpl = V2_TEMPLATES[code];
  if (tpl === undefined) return code;
  return tpl.replace(/\{(\w+)\}/g, (_, k: string) => vars[k] ?? '?');
}
