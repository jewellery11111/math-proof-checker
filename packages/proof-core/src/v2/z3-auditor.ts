// Z3Auditor：翻译 → 适配 → 解析；缓存键含 sortEnv（Review Focus #1）；refuse → unknown（永不判绿方向）。
// 同步实现（spawnSync）：SemanticAuditor 契约与 judge/engine 全链路是同步的（judge 直接读
// r.verdict），若此处返回 Promise 则裁决静默失效（Promise.verdict === undefined）——故 z3 调用
// 在 imply/satisfiable 内同步阻塞，timeoutMs 兜底；测试里的 await 对同步返回值是无操作。
import type { Sort } from '../types';
import { stmtKey, type CexDetail, type SemanticAuditor, type Verdict } from './auditor';
import { createZ3RunnerSync, Z3UnavailableError, type Z3RunnerSync } from './z3-adapter';
import { translateAudit, extractIntervalDefs } from './smt-translate';

export interface Z3AuditorOptions { command?: string; args?: string[]; timeoutMs?: number; cacheSize?: number }

const CACHE_MAX = 500;

interface CacheEntry { verdict?: Verdict; counterexample?: CexDetail; sat?: 'sat' | 'unsat' | 'unknown' }

export function createZ3Auditor(opts: Z3AuditorOptions = {}): SemanticAuditor {
  const runner: Z3RunnerSync = createZ3RunnerSync({ command: opts.command, args: opts.args, timeoutMs: opts.timeoutMs });
  const cache = new Map<string, CacheEntry>();
  const envKey = (sortEnv: Record<string, Sort>): string =>
    Object.entries(sortEnv).map(([k, v]) => `${k}:${v}`).sort().join(', ');

  // cacheSize 超限全清（简单策略）：接近上限时整体 clear 后重填——不维护 LRU 访问序，换取 O(1)
  // 写入；整批命中集被清空的代价远低于每次查询打一遍 z3。cacheSize 参数保留以备 LRU 升级。
  const put = (key: string, entry: CacheEntry): void => {
    if (cache.size >= (opts.cacheSize ?? CACHE_MAX)) cache.clear();
    cache.set(key, entry);
  };

  function runZ3(script: string): { stdout: string; timedOut: boolean } | null {
    try { return runner.run(script); }
    catch (e) { if (e instanceof Z3UnavailableError) return null; throw e; }
  }
  const firstLine = (stdout: string): string => stdout.split('\n').find((l) => l.trim() !== '') ?? '';
  const parseSat = (stdout: string): 'sat' | 'unsat' | 'unknown' | null => {
    if (/^unsat/m.test(stdout)) return 'unsat';
    // 首个非空行判 sat（③）：假 z3 / 真 z3 的答案都在独立行，首行兜底防前导杂音
    const head = firstLine(stdout).trim();
    if (/^sat$/.test(head) || /\bsat\b/.test(head)) return 'sat';
    if (/^unknown/m.test(stdout)) return 'unknown';
    return null;
  };
  const parseModel = (stdout: string): Record<string, string> => {
    const out: Record<string, string> = {};
    // 形如 ((define-fun x () Real 0.5)) 的行——提取符号与值
    for (const m of stdout.matchAll(/\(define-fun\s+([\wₐ-ₜ₀-₉]+)\s+\(\)\s+\w+\s+([-0-9./]+)\s*\)/g)) {
      out[m[1]!] = m[2]!;
    }
    return out;
  };

  return {
    implies(sortEnv, context, premises, conclusion) {
      const key = `implies|${envKey(sortEnv)}|${context.map(stmtKey).join(' ∩ ')}|${premises.map(stmtKey).join(' ∩ ')}|${stmtKey(conclusion)}`;
      const hit = cache.get(key);
      if (hit?.verdict !== undefined) return { verdict: hit.verdict, counterexample: hit.counterexample };
      const tr = translateAudit({ sortEnv, defs: extractIntervalDefs(context), context, premises, conclusion });
      if (tr.kind === 'refuse') { put(key, { verdict: 'unknown' }); return { verdict: 'unknown' }; }
      const script = [
        ...tr.declarations,
        ...tr.assertions,
        '(check-sat)',
        '(get-model)',
        '(exit)',
      ].join('\n');
      const res = runZ3(script);
      if (res === null || res.timedOut) { put(key, { verdict: 'unknown' }); return { verdict: 'unknown' }; }
      const sat = parseSat(res.stdout);
      if (sat === 'unsat') { put(key, { verdict: 'holds' }); return { verdict: 'holds' }; }
      if (sat === 'sat') {
        const model = parseModel(res.stdout);
        // 反例只收 sortEnv 中变量的值（字符串直取）——量化骨架/辅助 Skolem 符号不进展示层
        const assignments: Record<string, string> = {};
        for (const [k, v] of Object.entries(model)) if (k in sortEnv) assignments[k] = v;
        const cex: CexDetail = { assignments };
        put(key, { verdict: 'fails', counterexample: cex });
        return { verdict: 'fails', counterexample: cex };
      }
      put(key, { verdict: 'unknown' });
      return { verdict: 'unknown' };
    },
    satisfiable(sortEnv, premises) {
      const key = `sat|${envKey(sortEnv)}|${premises.map(stmtKey).join(' ∩ ')}`;
      const hit = cache.get(key);
      if (hit?.sat !== undefined) return hit.sat;
      // defs 提取用 premises（②）：纯可满足性查询无 context，前提自身的指标区间定义照常展开
      const tr = translateAudit({ sortEnv, defs: extractIntervalDefs(premises), context: [], premises, conclusion: undefined });
      if (tr.kind === 'refuse') { put(key, { sat: 'unknown' }); return 'unknown'; }
      const script = [...tr.declarations, ...tr.assertions, '(check-sat)', '(exit)'].join('\n');
      const res = runZ3(script);
      if (res === null || res.timedOut) { put(key, { sat: 'unknown' }); return 'unknown'; }
      const sat = parseSat(res.stdout) ?? 'unknown';
      put(key, { sat });
      return sat;
    },
  };
}
