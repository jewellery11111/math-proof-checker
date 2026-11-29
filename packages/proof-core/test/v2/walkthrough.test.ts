import { describe, it, expect } from 'vitest';
import { ex, fa, ge, le, gt, vr, num, bin } from '../../src/statement';
import { parseFormula } from '../../src/v2/parse';
import { initLedger } from '../../src/v2/types';
import type { LedgerState, LedgerStep } from '../../src/v2/types';
import { createLedgerChecker } from '../../src/v2/engine';
import { tableAuditor } from '../../src/v2/auditor';
import { stmtKey } from '../../src/v2/auditor';
import { canonQuant } from '../../src/v2/audit';
import type { Stmt } from '../../src/types';

const P = (text: string) => {
  const r = parseFormula(text, { x0: 'Real', s: 'Real', m: 'Nat', ℕ: 'RSet' });
  if (!r.ok) throw new Error(text + ': ' + r.reason);
  return r.value.formula;
};

// 键协议 v2：ctx 段 = establishedFacts（canon 后闭包）键序列；ps/结论段 = judge 送审的**原始断言闭包**
// （formal→∀、new→∃；未经 canonQuant）
const KCtx = (s: Stmt): string => stmtKey(canonQuant(s));

function aud() {
  const m1 = ex('m', 'Nat', gt(vr('m', 'Nat'), bin('minus', vr('s', 'Real'), num('1'))));
  const j1 = ex('m', 'Nat', gt(bin('plus', vr('m', 'Nat'), num('1')), vr('s', 'Real')));
  const S = ex('x0', 'Real', fa('n', 'Nat', ge(vr('x0', 'Real'), vr('n', 'Nat'))));
  const U = fa('t', 'Nat', le(vr('t', 'Nat'), vr('x0', 'Real')));
  // 简报允许的 TableAuditor 补键兜底：步骤 10 声明 J1 时 m 已在账本（步骤 8 由 M1 新建），
  // `lem J1 = (ℕ *m) m+1>s` 的 *m 解析为 ref 参数（保持自由、不折 ∃）——judge 实际送审的
  // 结论闭包是自由变元形式 m+1>s，上方简报原键（∃m 包装）永不命中，按实际闭包补键
  const j1Free = gt(bin('plus', vr('m', 'Nat'), num('1')), vr('s', 'Real'));
  // 步骤 10 判决时 establishedFacts（st.order 序）= [S, N1, U, s.p, s.r, M1]，全为蓝/黄
  const N1 = P('1∈ℕ');
  const sp = P('∀ℝ t, t∈ℕ ⟶ t≤s');           // s.p（sup 输出，A=set ℕ）
  const sr = P('∀ℝ b>0, ∃ℝ t, t∈ℕ ∩ t>s-b');  // s.r
  const ctx10 = [S, N1, U, sp, sr, m1].map(KCtx).join(' ∩ ');
  // 步骤 6 判决时 establishedFacts = [S, N1]（T/U 尚灰；该步结构通道先命中，此键仅兜底）
  const ctx6 = [S, N1].map(KCtx).join(' ∩ ');
  return tableAuditor({
    [`${ctx6} ‖ ${stmtKey(S)} ⟹ ${stmtKey(U)}`]: 'holds',    // 步骤 6 的 CAD 兜底（结构通道若先命中则不经过）
    [`${ctx10} ‖ ${stmtKey(m1)} ⟹ ${stmtKey(j1)}`]: 'holds',  // 步骤 10：m>s-1 ⟹ m+1>s（简报原键，实际闭包为下行 ref 形）
    [`${ctx10} ‖ ${stmtKey(m1)} ⟹ ${stmtKey(j1Free)}`]: 'holds',  // 步骤 10 补键：J1 的 *m 为 ref → 结论闭包 m+1>s 自由形式
  });
}

// 走查例 1（spec §10 表）：逐步执行并断言
it('走查例 1：用确界原理证明阿基米德性质（账本级全程）', () => {
  const checker = createLedgerChecker(aud());
  let st: LedgerState = initLedger({
    conditionGroups: [],
    conclusionGroups: [[P('∀ℝ x, ∃ℕ n, x<n')]],
    allowedTheoremFns: ['sup'],
  });
  const run = (step: LedgerStep): LedgerState => {
    const r = checker.step(st, step);
    if (!r.ok) throw new Error(`步骤失败：${step.kind} ${JSON.stringify(r.feedback)}`);
    st = r.state!;
    return st;
  };
  // 1. 结论命题 T（灰）
  run({ kind: 'decl', text: 'lem T = (ℝ x) ∃ℕ n, x<n' });
  expect(st.props['T']!.color).toBe('gray');
  // 2. 反设命题 S（含 *x0）
  run({ kind: 'decl', text: 'lem S = (ℝ *x0) ∀ℕ n, x0≥n' });
  // 3. 翻译-反证 → S 蓝、x0 激活
  run({ kind: 'refute', target: 'T', negate: 'S' });
  expect(st.props['S']!.color).toBe('blue');
  expect(st.vars['x0']!.active).toBe(true);
  // 4. 注意语句 N1：1∈ℕ（黄）
  run({ kind: 'decl', text: 'lem N1 = 1∈ℕ' });
  run({ kind: 'notice', prop: 'N1' });
  expect(st.props['N1']!.color).toBe('yellow');
  // 5-6. U（M 绑定 x0）与 S⟹U（结构：改名+对称）
  run({ kind: 'decl', text: 'lem U = (ℝ *M=x0) ∀ℕ t, t≤M' });
  run({ kind: 'judge', premises: ['S'], conclusion: 'U' });
  expect(st.props['U']!.color).toBe('blue');
  // 7. 确界原理函数：s.p/s.r 继承 U 蓝
  run({ kind: 'theoremFn', fn: 'sup', args: ['set ℕ'], outVar: 's', premises: ['U', 'N1'] });
  expect(st.vars['s']!.active).toBe(true);
  expect(st.props['s.p']!.color).toBe('blue');
  // 8-9. M1 与 s.r ⟹ M1（全称消去 b:=1 + 存在消去一致——结构通道）
  run({ kind: 'decl', text: 'lem M1 = (ℕ *m) m>s-1' });
  run({ kind: 'judge', premises: ['s.r'], conclusion: 'M1' });
  expect(st.props['M1']!.color).toBe('blue');
  expect(st.vars['m']!.active).toBe(true);
  // 10. J1=(m+1>s)：CAD（TableAuditor 命中）
  run({ kind: 'decl', text: 'lem J1 = (ℕ *m) m+1>s' });
  run({ kind: 'judge', premises: ['M1'], conclusion: 'J1' });
  expect(st.props['J1']!.color).toBe('blue');
  // 11. J2=(m+1≤s)：结构（s→p 全称消去于 t:=m+1，守卫消解 m+1∈ℕ）
  run({ kind: 'decl', text: 'lem J2 = m+1≤s' });
  run({ kind: 'judge', premises: ['s.p'], conclusion: 'J2' });
  expect(st.props['J2']!.color).toBe('blue');
  // 12. 矛盾语句：J1(m+1>s) 与 J2(m+1≤s)（le 原位翻转互否）→ T 绿，分枝回滚
  run({ kind: 'contradiction', left: 'J1', right: 'J2', qed: 'T' });
  expect(st.props['T']!.color).toBe('green');
  expect(st.props['S']).toBeUndefined();
  expect(st.props['J2']).toBeUndefined();
  // 13. 证毕
  const r = checker.step(st, { kind: 'qed' });
  expect(r.ok).toBe(true);
  expect(r.feedback[0]!.code).toBe('OK_PROVED');
});
