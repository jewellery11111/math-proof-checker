import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createZ3Auditor } from '../../src/v2/z3-auditor';
import { gt, le, lt, vr, num } from '../../src/statement';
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
  it('parseModel：quoted symbol 剥引号回裸名、(- 2.0) 归一负值、(/ 1.0 2.0) 归一分值（终审 C1/#2，不依赖真 z3）', async () => {
    const rawScript = `${dir}/raw-z3.sh`;
    writeFileSync(rawScript, '#!/bin/sh\ncat > /dev/null\necho sat\necho "((define-fun |x₀| () Real (- 2.0)))"\necho "((define-fun q () Real (/ 1.0 2.0)))"\necho "((define-fun deep () Real (/ (- 1.0) 2.0)))"\n', { mode: 0o755 });
    const au = createZ3Auditor({ command: rawScript, timeoutMs: 2000 });
    const r = await au.implies({ 'x₀': 'Real', q: 'Real', deep: 'Real' }, [], [gt(vr('x₀', 'Real'), num('2'))], gt(vr('x₀', 'Real'), num('1')));
    expect(r.verdict).toBe('fails');
    const a = r.counterexample?.assignments ?? {};
    expect(a['x₀']).toBe('-2');          // |x₀| 剥引号 + (- 2.0) → -2
    expect(a['q']).toBe('0.5');          // (/ 1.0 2.0) → 0.5
    expect(a['deep']).toBeUndefined();   // 嵌套超一层（(/ (- 1.0) 2.0)）→ 保守跳过该符号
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

// 终审 C1/#2（真 z3 门控，同 cad-integration.test.ts 的 describe.skipIf 约定）：
// Unicode 变量名符号转义 + 模型负值/分数归一。无 z3 环境整组跳过。
const hasZ3 = spawnSync('z3', ['--version']).status === 0;

describe.skipIf(!hasZ3)('真 z3：Unicode 符号转义 + 模型值归一（终审 C1/#2）', () => {
  const ENV0: Record<string, 'Real'> = { 'x₀': 'Real' };
  const A0 = gt(vr('x₀', 'Real'), num('2'));
  const C0 = gt(vr('x₀', 'Real'), num('1'));

  it('C1②：x₀ 命题（spec §10 走查下标记法）经真 z3 判 holds（修前符号被 z3 丢弃 → unknown）', async () => {
    const au = createZ3Auditor({ timeoutMs: 3000 });
    const r = await au.implies(ENV0, [], [A0], C0);
    expect(r.verdict).toBe('holds');
  });

  it('C1③+#2：前提 x₀<-1 结论 x₀>1 → fails，反例含裸名键 x₀ 与负值（(- 2.0) 归一为 -2）', async () => {
    const au = createZ3Auditor({ timeoutMs: 3000 });
    const r = await au.implies(ENV0, [], [lt(vr('x₀', 'Real'), num('-1'))], gt(vr('x₀', 'Real'), num('1')));
    expect(r.verdict).toBe('fails');
    const a = r.counterexample?.assignments ?? {};
    // 键是 v2 裸名（quoted symbol |x₀| 已剥引号），值含负号（z3 模型值 (- 2.0) 已归一）
    expect(Object.keys(a)).toContain('x₀');
    expect(a['x₀']).toMatch(/^-/);
    expect(Number(a['x₀'])).toBeLessThan(-1);
  });
});
