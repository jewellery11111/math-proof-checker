// 判断语句（spec §6.3）：灰前提可参与审计但含灰支不染色；矛盾检测先行；三层路由
import type { Feedback, ErrorCode } from '../feedback';
import { fb } from '../feedback';
import { v2Msg } from './messages';
import type { LedgerState, PropColor, PropBadge } from './types';
import { assertedForm } from './types';
import { recordEdge, setColor, activateVar, envOfState } from './ledger';
import { establishedFacts, matchEstablished, negationPair, supLeastMatch, canonQuant, type EstablishedFact } from './audit';
import { conjuncts } from '../matcher';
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
  const ctxStmts = ctxFacts.map((f) => f.stmt);
  const targetParts = conjuncts(target);
  // §7.5 部分判定（CAD 计划）：结构未命中且结论可拆多个合取支 → 每支独立问 (context ∧ p) ⟹ 支。
  // 染色精确规则（本分支落地）：
  //  - 任一支 fails → 拒绝（E5_AUDIT_FAILED），反例取该支的；
  //  - 全部支 unknown → 拒绝（E5_NOT_AUDITABLE）——与单支整条 unknown 的行为一致；
  //  - 混合 holds/unknown（或全 holds）→ 通过（边记录、正常染色）：
  //    · 前提全非灰 → 按 p 侧优先级染色（与现行为一致）；存在 unknown 支 → 加 `unverified-link`
  //      角标（升绿时带上；结论已绿不再升级时保留原绿加角标），全部支 holds → 不加角标；
  //    · 前提含灰支 → 边记录、不染色、不加角标（与单支「含灰支不染色」一致）；
  //  - 单支（无 ∧）不走此分支 → 走下方原三层路由，行为与现版本完全一致（回归保障）。
  if (structMatch === null && targetParts.length > 1) {
    const verdicts = targetParts.map((part) => ({
      part, r: auditor.implies(envOfState(st), ctxStmts, pForms, part),
    }));
    const failed = verdicts.find((v) => v.r.verdict === 'fails');
    if (failed !== undefined) {
      const cexF = failed.r.counterexample;
      const cexStr = cexF === undefined ? '' : `，例如取 {${Object.entries(cexF.assignments).map(([k, v]) => `${k}=${v}`).join(', ')}} 时前真后假`;
      return err('E5_AUDIT_FAILED', { cex: cexStr, premises: premises.join(')∩('), conclusion });
    }
    if (verdicts.every((v) => v.r.verdict === 'unknown')) return err('E5_NOT_AUDITABLE', {});
    // 通过：边入账（§7.5：边记录、正常染色；unknown 支以角标记为未验证环节）
    let out = recordEdge(st, { premises, conclusion });
    const colors = premises.map((id) => st.props[id]!.color);
    const hasGray = colors.includes('gray');
    if (!hasGray) {
      const pBest = colors.reduce((a, b) => (COLOR_RANK[b!] > COLOR_RANK[a!] ? b : a), 'gray' as PropColor);
      const cur = st.props[conclusion]!.color;
      const someUnknown = verdicts.some((v) => v.r.verdict === 'unknown');
      // §7.5（spec §10 例 2 步骤 3 同款）：全部支 holds 且原黄/灰的结论升绿 + `cad-verified`
      // 角标——前提色只作下限，CAD 验证本身把黄/灰抬到绿（黄前提 Iₙ.init 经 Z3 判 N 绿）。
      // 有 unknown 支时 `unverified-link` 优先（角标语义：链上存在未验证环节）。
      const best: PropColor = !someUnknown && COLOR_RANK[pBest] < COLOR_RANK.green ? 'green' : pBest;
      const badge: PropBadge = someUnknown
        ? 'unverified-link'
        : best === 'green' && COLOR_RANK[cur] <= COLOR_RANK.yellow ? 'cad-verified' : null;
      if (COLOR_RANK[best] > COLOR_RANK[cur]) out = setColor(out, conclusion, best, badge);
      else if (badge !== null && COLOR_RANK[cur] >= COLOR_RANK.green) out = setColor(out, conclusion, cur, badge);
    }
    // 承载命题变非灰时激活其 * 新变量（spec §3.2 变量表规则）——与下方单支路由同款处理
    if (out.props[conclusion]!.color !== 'gray') {
      for (const prm of out.props[conclusion]!.params) {
        const ve = out.vars[prm.name];
        if (prm.kind === 'new' && ve !== undefined && !ve.active) out = activateVar(out, prm.name, conclusion);
      }
    }
    const feedback = [fb.ok('OK_STEP', `推导成立（部分支由 CAD 验证）：(${premises.join(')∩(')})⟹(${conclusion})。`)];
    return { state: out, feedback, ok: true, usedPropIds: [...premises] };
  }
  let verdict: 'structural' | 'cad-holds' | 'cad-fails' | 'unknown';
  let cex: CexDetail | undefined;
  if (structMatch !== null) verdict = 'structural';
  else {
    // 终审 I4：CAD 蕴含以「上下文 ∧ 前提 ⟹ 结论」送审；context = establishedFacts 全体（含与 premises 相同的命题）
    // 单支（无 ∧）：整条询问——行为与 §7.5 之前完全一致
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
    const pBest = colors.reduce((a, b) => (COLOR_RANK[b!] > COLOR_RANK[a!] ? b : a), 'gray' as PropColor);
    const cur = st.props[conclusion]!.color;
    // §7.5 单支同款（spec §10 例 2 步骤 3「N 绿 + CAD已验证」）：CAD 判定成立（cad-holds）且
    // 原黄/灰 → 升绿 + `cad-verified` 角标；结构通道（structural）染色与现行为一致；
    // 前提蓝（优先级高于绿）时不升绿也不加角标（升绿才带 CAD 角标，蓝由前提承载）。
    const cadVerified = verdict === 'cad-holds';
    const best: PropColor = cadVerified && COLOR_RANK[pBest] < COLOR_RANK.green ? 'green' : pBest;
    const badge: PropBadge =
      cadVerified && best === 'green' && COLOR_RANK[cur] <= COLOR_RANK.yellow ? 'cad-verified' : null;
    if (COLOR_RANK[best] > COLOR_RANK[cur]) out = setColor(out, conclusion, best, badge);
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
