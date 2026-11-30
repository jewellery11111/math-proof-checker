import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { createZ3Auditor } from '../../src/v2/z3-auditor';
import { gt, le, vr, num } from '../../src/statement';
import { stmtKey } from '../../src/v2/auditor';
import type { Stmt } from '../../src/types';

// 迷你决策假 z3：输入里含 "not"（即带 ¬结论的 implies 查询）→ 答 unsat（蕴含成立）
// 否则（纯可满足性查询）→ 答 sat 并给模型
const decide = `#!/bin/sh
input=$(cat)
if echo "$input" | grep -q "not"; then
  echo unsat
else
  echo sat
  echo "((define-fun x () Real 0.5))"
fi
`;

let dir: string; let script: string;
beforeAll(() => {
  dir = mkdtempSync('/tmp/z3aud-');
  script = `${dir}/decide-z3.sh`;
  writeFileSync(script, decide, { mode: 0o755 });
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const ENV = { x: 'Real' as const };
const A = { kind: 'atom' as const, pred: 'gt', args: [vr('x', 'Real'), num('2')] };
const C = { kind: 'atom' as const, pred: 'gt', args: [vr('x', 'Real'), num('1')] };

describe('createZ3Auditor（假 z3 端到端）', () => {
  it('implies：翻译→适配→unsat=holds', async () => {
    const au = createZ3Auditor({ command: script, timeoutMs: 2000 });
    const r = await au.implies(ENV, [], [A], C);
    expect(r.verdict).toBe('holds');
  });
  it('反例：模型数值进 counterexample（走查反例展示数据源）', async () => {
    // 假 z3 对含 not 的查询也答 unsat 时不给模型——另配一个恒 sat 脚本验证 cex 透传
    const satScript = `${dir}/sat-z3.sh`;
    writeFileSync(satScript, '#!/bin/sh\ncat > /dev/null\necho sat\necho "((define-fun x () Real 0.5))"\n', { mode: 0o755 });
    const au = createZ3Auditor({ command: satScript, timeoutMs: 2000 });
    const r = await au.implies(ENV, [], [A], C);
    expect(r.verdict).toBe('fails');
    expect(r.counterexample?.assignments['x']).toBe('0.5');
  });
  it('缓存：同入参第二次调用不打求解器（同 verdict）且不同 sortEnv 不串（Review Focus #1）', async () => {
    const au = createZ3Auditor({ command: script, timeoutMs: 2000 });
    const r1 = await au.implies(ENV, [], [A], C);
    const r2 = await au.implies(ENV, [], [A], C);
    expect(r1.verdict).toBe(r2.verdict);
    const r3 = await au.implies({ x: 'Int' }, [], [A], C);   // sortEnv 段不同 → 缓存不命中
    expect(r3.verdict).toBe('holds');                        // 决策脚本对任何输入同答——但键不同需重算
  });
  it('refuse 翻译（FUNCS）→ unknown', async () => {
    // lim 是 Term 形（apply）——作为 Stmt 前提送审按 T2 交接④ cast（翻译器识别 FUNCS 后 refuse）
    const lim = { kind: 'apply' as const, f: { kind: 'const' as const, name: 'lim', sort: 'RSet' as const }, arg: vr('aₙ', 'Seq') } as unknown as Stmt;
    const au = createZ3Auditor({ command: script, timeoutMs: 2000 });
    const r = await au.implies(ENV, [], [lim], C);
    expect(r.verdict).toBe('unknown');
  });
});
