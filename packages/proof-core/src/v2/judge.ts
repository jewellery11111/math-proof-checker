// 判断语句（spec §6.3）：灰前提可参与审计但含灰支不染色；矛盾检测先行；三层路由
import type { Feedback, ErrorCode } from '../feedback';
import { fb } from '../feedback';
import { v2Msg } from './messages';
import type { LedgerState, PropColor } from './types';
import { assertedForm } from './types';
import { recordEdge, setColor, activateVar, envOfState } from './ledger';
import { establishedFacts, matchEstablished, negationPair, supLeastMatch, canonQuant, type EstablishedFact } from './audit';
import type { CexDetail, SemanticAuditor } from './auditor';

const COLOR_RANK: Record<PropColor, number> = { gray: 0, yellow: 1, green: 2, blue: 3 };

function err(code: ErrorCode, vars: Record<string, string>): { state: null; feedback: Feedback[]; ok: false } {
  return { state: null, feedback: [fb.error(code, v2Msg(code, vars))], ok: false };
}

export function judge(
  st: LedgerState,
  auditor: SemanticAuditor,
  premises: string[],
  conclusion: string,
): { state: LedgerState | null; feedback: Feedback[]; ok: boolean; usedPropIds?: string[] } {
  // 0. 存在性
  for (const id of [...premises, conclusion]) {
    if (st.props[id] === undefined) return err('E5_UNKNOWN_PROP', { id });
  }
  // 1. 自环
  if (premises.length === 1 && premises[0] === conclusion) return err('E5_SELF_REFERENCE', { id: conclusion });
  // 2. 前提矛盾检测（结构互否）
  const pForms = premises.map((id) => assertedForm(st.props[id]!));
  for (let i = 0; i < pForms.length; i++) {
    for (let j = i + 1; j < pForms.length; j++) {
      if (negationPair(pForms[i]!, pForms[j]!)) {
        return err('E5_PREMISE_CONTRADICTION', { reason: `前提「${premises[i]}」与「${premises[j]}」互为否定。` });
      }
    }
  }
  // 3. 前提 SAT 检测（求解器域内 UNSAT 视为矛盾——空真防护；无条件执行：
  //    单前提自相矛盾合取式（如 (x>5 ∩ x<1)）同样会经 implies 空真成立任意结论，fix round 1）
  //    终审 I4：前件 = 上下文 ∧ 前提（establishedFacts 全体拼进 ps——键只含此序列）
  if (auditor.satisfiable(envOfState(st), [...establishedFacts(st).map((f) => f.stmt), ...pForms]) === 'unsat') {
    return err('E5_PREMISE_CONTRADICTION', { reason: '前提联合不可满足（求解器判定 UNSAT）。' });
  }
  // 4. 三层路由
  // 结构通道在 ℕ 约定归一后比对；CAD 通道仍收原始断言闭包（键稳定）
  const ctxFacts: EstablishedFact[] = establishedFacts(st).map((f) => ({ ...f, stmt: canonQuant(f.stmt) }));
  const facts: EstablishedFact[] = [...ctxFacts, ...premises.map((id, i) => ({ propId: id, stmt: canonQuant(pForms[i]!) }))];
  const target = canonQuant(assertedForm(st.props[conclusion]!));
  const structMatch = matchEstablished(target, facts, st) ?? supLeastMatch(target, facts);
  let verdict: 'structural' | 'cad-holds' | 'cad-fails' | 'unknown';
  let cex: CexDetail | undefined;
  if (structMatch !== null) verdict = 'structural';
  else {
    // 终审 I4：CAD 蕴含以「上下文 ∧ 前提 ⟹ 结论」送审；context = establishedFacts 全体（含与 premises 相同的命题）
    const ctxStmts = ctxFacts.map((f) => f.stmt);
    const r = auditor.implies(envOfState(st), ctxStmts, pForms, target);
    if (r.verdict === 'holds') verdict = 'cad-holds';
    else if (r.verdict === 'fails') { verdict = 'cad-fails'; cex = r.counterexample; }
    else verdict = 'unknown';
  }
  if (verdict === 'cad-fails') {
    const cexStr = cex === undefined ? '' : `，例如取 {${Object.entries(cex.assignments).map(([k, v]) => `${k}=${v}`).join(', ')}} 时前真后假`;
    return err('E5_AUDIT_FAILED', { cex: cexStr, premises: premises.join(')∩('), conclusion });
  }
  if (verdict === 'unknown') return err('E5_NOT_AUDITABLE', {});
  // 5. 边入账（含灰支也计入——裁决：边记录、不染色）
  let out = recordEdge(st, { premises, conclusion });
  const colors = premises.map((id) => st.props[id]!.color);
  const hasGray = colors.includes('gray');
  const used = [...premises];
  if (structMatch !== null && !used.includes(structMatch.propId)) used.push(structMatch.propId);
  if (!hasGray) {
    const best = colors.reduce((a, b) => (COLOR_RANK[b!] > COLOR_RANK[a!] ? b : a), 'gray' as PropColor);
    const cur = st.props[conclusion]!.color;
    if (COLOR_RANK[best] > COLOR_RANK[cur]) out = setColor(out, conclusion, best);
  }
  // 承载命题变非灰时激活其 * 新变量（spec §3.2 变量表规则；§10 步骤 9「M1 蓝，m 激活」）——
  // 与 refute.ts 对反设命题的同款处理一致；已激活的变量不重绑 activatedBy（规则 8 见证归属不变）
  if (out.props[conclusion]!.color !== 'gray') {
    for (const prm of out.props[conclusion]!.params) {
      const ve = out.vars[prm.name];
      if (prm.kind === 'new' && ve !== undefined && !ve.active) out = activateVar(out, prm.name, conclusion);
    }
  }
  const feedback = [fb.ok('OK_STEP', `推导成立：(${premises.join(')∩(')})⟹(${conclusion})。本步用到：${used.join('、')}。`)];
  return { state: out, feedback, ok: true, usedPropIds: used };
}
