import { describe, it, expect } from 'vitest';
import { gt, vr, num, fa, ex, le, andS } from '../../src/statement';
import { mkLedger, noAuditor } from './helpers';
import { tableAuditor } from '../../src/v2/auditor';
import { parseDeclStep } from '../../src/v2/statements';
import { applyDecl } from '../../src/v2/decl';
import { abortBranch, closeBranchWith } from '../../src/v2/ledger';
import { applyTranslate, applyRefute } from '../../src/v2/refute';

const cfg = {
  conditionGroups: [[gt(vr('x', 'Real'), num('0'))]],
  conclusionGroups: [],
  allowedTheoremFns: [],
};

function withT() {
  let st = mkLedger(cfg);
  st = applyDecl(st, 'T', [], gt(vr('x', 'Real'), num('0'))).state ?? st;
  return st;
}

// 交接⑥（终审 T9）：目标带 formal 形参——闭包形 tForm=∀x.x>0 与反设两侧（闭包/裸）都形状失配，
// 否定审计必须回退到两侧裸形比对才能放行。简报测试稿的 withT() 目标无形参（其两条与上方
// 「经典否定通过 / 非否定」形状重复、改前即绿，钉不住回退路径），故按简报测试名描述的场景
// 构造 formal 形参目标，真正钉住「回退是双裸比较」。
function withTFormal() {
  let st = mkLedger(cfg);
  st = applyDecl(st, 'T', [{ name: 'x', sort: 'Real', kind: 'formal' }], gt(vr('x', 'Real'), num('0'))).state ?? st;
  return st;
}

describe('applyTranslate 直译', () => {
  it('与条件组一致 → 绿', () => {
    const r = applyTranslate(withT(), noAuditor, 'T');
    expect(r.ok).toBe(true);
    expect(r.state!.props['T']!.color).toBe('green');
  });
  it('不一致 → E6_COND_NOT_RECAP，消息含条件组结构', () => {
    let st = withT();
    st = applyDecl(st, 'W', [], gt(vr('y', 'Real'), num('1'))).state ?? st;
    const r = applyTranslate(st, noAuditor, 'W');
    expect(r.ok).toBe(false);
    expect(r.feedback[0]!.code).toBe('E6_COND_NOT_RECAP');
  });
});

describe('applyRefute 反证', () => {
  it('经典否定通过 → p 蓝、新变量激活、目标记录', () => {
    let st = withT();
    // T = x>0；¬T = x≤0（无量词）——用不含新变量的 p 演示；再测含 *x0 的量词翻转
    st = applyDecl(st, 'S', [], le(vr('x', 'Real'), num('0'))).state ?? st;
    const r = applyRefute(st, noAuditor, 'T', 'S');
    expect(r.ok).toBe(true);
    expect(r.state!.props['S']!.color).toBe('blue');
    expect(r.state!.branch).not.toBeNull();
    expect(r.state!.refutationTarget).toBe('T');
  });
  it('量词翻转：∀ℕ n,x0≥n 是 ∃x0∀n(x<n) 之外形（¬∀→∃）', () => {
    let st = withT();
    st = applyDecl(st, 'T2', [], fa('x', 'Real', ex('n', 'Nat', gt(vr('x', 'Real'), vr('n', 'Nat'))))).state ?? st;
    st = applyDecl(st, 'S2', [{ name: 'x0', sort: 'Real', kind: 'new' }], fa('n', 'Nat', le(vr('x0', 'Real'), vr('n', 'Nat')))).state ?? st;
    const r = applyRefute(st, noAuditor, 'T2', 'S2');
    expect(r.ok).toBe(true);
    expect(r.state!.vars['x0']!.active).toBe(true);
    expect(r.state!.vars['x0']!.activatedBy).toBe('S2');
  });
  it('非否定 → E6_REFUTE_NOT_NEGATION', () => {
    let st = withT();
    st = applyDecl(st, 'S', [], gt(vr('x', 'Real'), num('1'))).state ?? st;
    const r = applyRefute(st, noAuditor, 'T', 'S');
    expect(r.ok).toBe(false);
    expect(r.feedback[0]!.code).toBe('E6_REFUTE_NOT_NEGATION');
  });
  it('重复开反证 → E6_BRANCH_EXISTS（Review Focus #4）', () => {
    let st = withT();
    st = applyDecl(st, 'S', [], le(vr('x', 'Real'), num('0'))).state ?? st;
    st = applyRefute(st, noAuditor, 'T', 'S').state ?? st;
    const r = applyRefute(st, noAuditor, 'T', 'S');
    expect(r.ok).toBe(false);
    expect(r.feedback[0]!.code).toBe('E6_BRANCH_EXISTS');
  });
  it('内联声明：inlineDecl 文本先声明再审计', () => {
    let st = withT();
    const r = applyRefute(st, noAuditor, 'T', 'S', 'lem S = (ℝ x) x≤0');
    expect(r.ok).toBe(true);
  });
  // 移枝覆盖（Review Fix round 1）：反设与 *x0 都在开枝前声明，若 refute.ts 不把它们
  // 补登进 branch.propIds/newVars，回滚将删不掉「反设命题与新变量」——以下两条实证该失效模式
  it('放弃反证：abortBranch 删除反设命题与新变量，目标保持原色', () => {
    let st = withT();
    st = applyDecl(st, 'T2', [], fa('x', 'Real', ex('n', 'Nat', gt(vr('x', 'Real'), vr('n', 'Nat'))))).state ?? st;
    st = applyDecl(st, 'S2', [{ name: 'x0', sort: 'Real', kind: 'new' }], fa('n', 'Nat', le(vr('x0', 'Real'), vr('n', 'Nat')))).state ?? st;
    const before = st.props['T2']!.color;
    st = applyRefute(st, noAuditor, 'T2', 'S2').state ?? st;
    const back = abortBranch(st);
    expect(back.branch).toBeNull();
    expect(back.props['S2']).toBeUndefined();
    expect(back.vars['x0']).toBeUndefined();
    expect(back.props['T2']).toBeDefined();
    expect(back.props['T2']!.color).toBe(before);
  });
  it('矛盾收尾：closeBranchWith 回滚反设命题与新变量，目标置绿', () => {
    let st = withT();
    st = applyDecl(st, 'T2', [], fa('x', 'Real', ex('n', 'Nat', gt(vr('x', 'Real'), vr('n', 'Nat'))))).state ?? st;
    st = applyDecl(st, 'S2', [{ name: 'x0', sort: 'Real', kind: 'new' }], fa('n', 'Nat', le(vr('x0', 'Real'), vr('n', 'Nat')))).state ?? st;
    st = applyRefute(st, noAuditor, 'T2', 'S2').state ?? st;
    const closed = closeBranchWith(st);
    expect(closed.branch).toBeNull();
    expect(closed.props['S2']).toBeUndefined();
    expect(closed.vars['x0']).toBeUndefined();
    expect(closed.props['T2']).toBeDefined();
    expect(closed.props['T2']!.color).toBe('green');
  });
  // —— 交接⑥（终审 T9）：否定审计回退必须双裸比较（两侧声明公式本体）——
  it('回退双裸比较：目标带 formal 形参、反设同形参开形互否 → 通过（闭包形 ∃/∀ 折叠下原本失配）', () => {
    // T=(ℝ x) x>0；S=(ℝ x) x≤0。闭包侧 tForm=∀x.x>0、nForm=∀x.x≤0：¬∀x.x>0 归一为 ∃x.x≤0，
    // 与 ∀x.x≤0 形状失配（∃ vs ∀）——只比闭包/混合形时正确否定被拒；回退比裸形 x>0 vs x≤0 才互否。
    let st = withTFormal();
    st = applyDecl(st, 'S', [{ name: 'x', sort: 'Real', kind: 'formal' }], le(vr('x', 'Real'), num('0'))).state ?? st;
    const r = applyRefute(st, noAuditor, 'T', 'S');
    expect(r.ok).toBe(true);
  });
  it('双裸比较仍拒绝不互否：x>1 与 x>0', () => {
    // 防「双裸回退放水」：裸形 x>1 与 x>0 不互否，闭包形亦不互否 → 必须拒（终审 T9：
    // 比 ¬t 更强的反设不得借回退混入反证分支）
    let st = withTFormal();
    st = applyDecl(st, 'S2', [{ name: 'x', sort: 'Real', kind: 'formal' }], gt(vr('x', 'Real'), num('1'))).state ?? st;
    const r = applyRefute(st, noAuditor, 'T', 'S2');
    expect(r.ok).toBe(false);
    expect(r.feedback[0]!.code).toBe('E6_REFUTE_NOT_NEGATION');
  });
  it('回退形参表守卫：sort 不一致的双裸互否不放行（终审 #3：T=(ℝ x:Real) x>0 vs S=(ℤ x:Int) x≤0）', () => {
    // 两侧均带形参时须逐对 sort/kind 一致才准入裸形比对：α 等价忽略变元排序，sort 不比
    // 则 ℤ 域反设被放行，分枝内全称消取得 1≤0 → 假命题染绿（不健全绿链）。
    // 闭包形在此场景恒失配（∀x:Real 与 ∀x:Int 的 binder sort 不等，¬ 归一后 ∃/∀ 也失配），
    // 故本例恰好钉住回退路径的守卫。
    let st = withTFormal();
    st = applyDecl(st, 'SZ', [{ name: 'x', sort: 'Int', kind: 'formal' }], le(vr('x', 'Int'), num('0'))).state ?? st;
    const r = applyRefute(st, noAuditor, 'T', 'SZ');
    expect(r.ok).toBe(false);
    expect(r.feedback[0]!.code).toBe('E6_REFUTE_NOT_NEGATION');
  });
  // 裁决 #20：带界量词的 ∃ 合取化——反设检查走学生文本（parseDeclStep），钉机械否定对合取形的正确性。
  // 修复前 `∃ℝ x>0, x**2=2` 解析为前件形 exists x, x>0 ⟹ x²=2（恒真式），其经典否定是 ∀x, x>0 ∩ x²≠2，
  // 学生写下的正确反设 ∀x, x≤0 ∪ x²≠2 被判「不是否定」而拒。
  it('裁决 #20：T = ∃ℝ x>0, x**2=2 的经典否定是 ∀ℝ x, x≤0 ∪ x**2≠2（¬∃x, x>0 ∩ x²=2 = ∀x, x≤0 ∨ x²≠2）→ 通过', () => {
    const emptyCfg = { conditionGroups: [], conclusionGroups: [], allowedTheoremFns: [] };
    const declText = (text: string) => {
      const d = parseDeclStep(text, {});
      expect(d.ok, `${text}: ${d.ok ? '' : d.reason}`).toBe(true);
      return d.ok ? d.value : null;
    };
    const t = declText('lem T = ∃ℝ x>0, x**2=2');
    const s = declText('lem S = ∀ℝ x, x≤0 ∪ x**2≠2');
    if (t === null || s === null) return;
    let st = mkLedger(emptyCfg);
    st = applyDecl(st, 'T', t.params, t.formula).state ?? st;
    st = applyDecl(st, 'S', s.params, s.formula).state ?? st;
    const r = applyRefute(st, noAuditor, 'T', 'S');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state!.props['S']!.color).toBe('blue');
    expect(r.state!.refutationTarget).toBe('T');
    // 对照：旧前件形的否定写法 ∀x, x>0 ∩ x²≠2 不是 T 的否定（它断言一切 x>0——比 ¬T 强）
    const w = declText('lem W = ∀ℝ x, x>0 ∩ x**2≠2');
    if (w === null) return;
    let st2 = mkLedger(emptyCfg);
    st2 = applyDecl(st2, 'T', t.params, t.formula).state ?? st2;
    st2 = applyDecl(st2, 'W', w.params, w.formula).state ?? st2;
    const r2 = applyRefute(st2, noAuditor, 'T', 'W');
    expect(r2.ok).toBe(false);
    expect(r2.feedback[0]!.code).toBe('E6_REFUTE_NOT_NEGATION');
  });
});
