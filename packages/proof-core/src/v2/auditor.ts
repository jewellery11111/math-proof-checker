// 语义审计接口（spec §7.1）。Plan 1 只提供 stub/table；Z3 实现在 CAD 计划里挂同一接口。
// 接口 v2（终审 I4 + CAD 计划）：sortEnv 与 context 线程化——真实求解器需知道自由变量排序，
// 空真防护与蕴含判定都以「上下文 ∧ 前提」为前件（裁决一.1）
import type { Sort, Stmt } from '../types';

export type Verdict = 'holds' | 'fails' | 'unknown';
export interface CexDetail { assignments: Record<string, string> }
export interface SemanticAuditor {
  implies(sortEnv: Record<string, Sort>, context: Stmt[], premises: Stmt[], conclusion: Stmt): { verdict: Verdict; counterexample?: CexDetail };
  satisfiable(sortEnv: Record<string, Sort>, premises: Stmt[]): 'sat' | 'unsat' | 'unknown';
}

export const stubAuditor: SemanticAuditor = {
  implies: () => ({ verdict: 'unknown' }),
  satisfiable: () => 'unknown',
};

/** 规范化序列化：量词变量按绑定深度改名（α-稳定），∧/∨ 子键排序 */
export function stmtKey(s: Stmt): string {
  const go = (x: Stmt, env: Record<string, string>): string => {
    switch (x.kind) {
      case 'atom': {
        // 对称谓词（eq/ne）排序消交换歧义；非对称谓词（in/subset/lt/le/gt/ge）保持实参序——
        // 终审 M2：换序是不同命题，缓存键不得串
        const symmetric = x.pred === 'eq' || x.pred === 'ne';
        const args = x.args.map((t) => termKeyIn(t, env));
        return `${x.pred}(${(symmetric ? [...args].sort() : args).join(',')})`;
      }
      case 'and': case 'or': {
        const parts = x.parts.map((p) => go(p, env)).sort();
        return `${x.kind === 'and' ? '∧' : '∨'}[${parts.join(',')}]`;
      }
      case 'implies': return `→(${go(x.antecedent, env)},${go(x.consequent, env)})`;
      case 'not': return `¬(${go(x.inner, env)})`;
      case 'forall': case 'exists': {
        const name = `v${Object.keys(env).length}`;
        const inner = { ...env, [x.var]: name };
        return `${x.kind === 'forall' ? '∀' : '∃'}${x.sort}:${name}.${go(x.body, inner)}`;
      }
    }
  };
  const termKeyIn = (t: import('../types').Term, env: Record<string, string>): string => {
    switch (t.kind) {
      case 'var': return env[t.name] ?? t.name;
      case 'num': return t.value;
      case 'const': return t.name;
      case 'abs': return `|${termKeyIn(t.inner, env)}|`;
      case 'binop': return `(${termKeyIn(t.left, env)}${t.op}${termKeyIn(t.right, env)})`;
      case 'pow': return `(${termKeyIn(t.base, env)}**${termKeyIn(t.exp, env)})`;
      case 'rangeOf': return `rng(${termKeyIn(t.seq, env)})`;
      case 'interval': return `itv${t.clo ?? 'closed'}(${termKeyIn(t.lo, env)},${termKeyIn(t.hi, env)})`;
      case 'apply': return `ap(${termKeyIn(t.f, env)},${termKeyIn(t.arg, env)})`;
      case 'setComp': return `setc(${go(t.body, env)})`;
    }
  };
  return go(s, {});
}

export function tableAuditor(
  impliesMap: Record<string, Verdict | { verdict: 'fails'; counterexample: CexDetail }>,
  satMap: Record<string, 'sat' | 'unsat' | 'unknown'> = {},
): SemanticAuditor {
  // 键协议 v2：implies 键 = `${ctxKeys.join(' ∩ ')} ‖ ${psKeys.join(' ∩ ')} ⟹ ${cKey}`；
  // satisfiable 键 = ps 键串（上下文由调用方（judge）拼进 ps——键只含 ps 序列，与 judge 传参逐字一致）
  const ctxPart = (xs: Stmt[]): string => `${xs.map((p) => stmtKey(p)).join(' ∩ ')} ‖ `;
  return {
    implies: (sortEnv, ctx, ps, c) => {
      const v = impliesMap[`${ctxPart(ctx)}${ps.map((p) => stmtKey(p)).join(' ∩ ')} ⟹ ${stmtKey(c)}`];
      if (v === undefined) return { verdict: 'unknown' };
      return typeof v === 'string' ? { verdict: v } : v;
    },
    satisfiable: (_sortEnv, ps) => satMap[ps.map((p) => stmtKey(p)).join(' ∩ ')] ?? 'unknown',
  };
}
