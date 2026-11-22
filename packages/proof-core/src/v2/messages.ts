// v2 反馈中文模板（不改 v1 feedback.ts 的表）
import { mkMsg } from '../feedback';
export { mkMsg };
export const V2_TEMPLATES: Record<string, string> = {
  E5_UNKNOWN_PROP: '命题「{id}」尚未声明。',
  E5_SELF_REFERENCE: '（{id}）⟹（{id}）是自环，不构成推导。',
  E5_PREMISE_CONTRADICTION: '{reason}',
  E5_AUDIT_FAILED: '推导不成立{cex}：({premises})⟹({conclusion})。',
  E5_NOT_AUDITABLE: '该推导无法审计（超出可判定域）。可将结论改用注意语句标黄，或改写命题。',
};
export function v2Msg(code: string, vars: Record<string, string>): string {
  const tpl = V2_TEMPLATES[code];
  if (tpl === undefined) return code;
  return tpl.replace(/\{(\w+)\}/g, (_, k: string) => vars[k] ?? '?');
}
