import { describe, it, expect } from 'vitest';
import { mkLedger, noAuditor } from './helpers';
import { applyDecl, applyConstruct } from '../../src/v2/decl';
import { applyNotice } from '../../src/v2/notice';
import { applyTheoremFn, applyJudgedFn } from '../../src/v2/theoremfn';
import { setColor, activateVar } from '../../src/v2/ledger';
import { parseDeclStep } from '../../src/v2/statements';
import { atom, vr, num, fa, ex, ge, le, gt, lt, eqS, andS, imp, bin } from '../../src/statement';
import { substStmt } from '../../src/matcher';
import type { Term } from '../../src/types';

const limOf = (seq: Term, rhs: Term) => eqS({ kind: 'apply', f: { kind: 'const', name: 'lim', sort: 'RSet' }, arg: seq }, rhs);

function supScenario() {
  let st = mkLedger({ conditionGroups: [], conclusionGroups: [], allowedTheoremFns: ['sup'] });
  // S：(ℝ *x0) ∀ℕ n, x0≥n → 蓝 → x0 激活
  st = applyDecl(st, 'S', [{ name: 'x0', sort: 'Real', kind: 'new' }], fa('n', 'Nat', ge(vr('x0', 'Real'), vr('n', 'Nat')))).state ?? st;
  st = setColor(st, 'S', 'blue');
  st = activateVar(st, 'x0', 'S');
  // 简报笔误订正：bound 参数的合法性要求名字已在现有变量（decl.ts checkVarParams）——
  // 先裸构造 M（立即激活），U 的 *M=x0 才能过检
  st = applyConstruct(st, { name: 'M', sort: 'Real', kind: 'new' }).state ?? st;
  // U：(ℝ *M=x0) ∀ℕ t, t≤M —— M 绑定代入后为 ∀ℕ t, t≤x0
  st = applyDecl(st, 'U', [{ name: 'M', sort: 'Real', kind: 'bound', initTerm: vr('x0', 'Real') }],
    substStmt(fa('t', 'Nat', le(vr('t', 'Nat'), vr('M', 'Real'))), { M: vr('x0', 'Real') })).state ?? st;
  // 用例 ① 的期望色「U 蓝 > N1 黄 → 蓝」要求条件①的承载者非灰——灰承载会触发含灰支不染色（输出灰）
  st = setColor(st, 'U', 'blue');
  // N1：1∈ℕ 注意语句 → 黄
  st = applyDecl(st, 'N1', [], atom('in', num('1'), vr('ℕ', 'RSet'))).state ?? st;
  st = applyNotice(st, noAuditor, 'N1').state ?? st;
  return st;
}

describe('applyTheoremFn 四道关卡', () => {
  it('① 全通过：s 激活，s.p 继承条件命题色（U 蓝 > N1 黄 → 蓝）；集合参数输出成员形式', () => {
    const r = applyTheoremFn(supScenario(), noAuditor, 'sup', ['set ℕ'], 's', ['U', 'N1']);
    expect(r.ok).toBe(true);
    const st = r.state!;
    expect(st.vars['s']!.active).toBe(true);
    expect(st.props['s.p']!.color).toBe('blue');
    expect(st.props['s.p']!.owner).toBe('s');
    expect(st.props['s.r']!.color).toBe('blue');
    // 裁决 #10：集合参数保持成员形式 s.p=∀ℝ t, t∈ℕ ⟶ t≤s
    expect(st.props['s.p']!.formula).toEqual(
      fa('t', 'Real', imp(atom('in', vr('t', 'Real'), vr('ℕ', 'RSet')), le(vr('t', 'Real'), vr('s', 'Real')))),
    );
  });
  it('①b 前提顺序 [黄,蓝]：条件由蓝承载 → 输出仍继承蓝（fix round 1）', () => {
    // 修复前该断言为 yellow：前提关按引用顺序取首个非灰命中，条件①（有上界）实由蓝 U 承载，
    // 却记了排在前面的黄 N1——违反"多条件取优先级最高（蓝>绿>黄）"
    const r = applyTheoremFn(supScenario(), noAuditor, 'sup', ['set ℕ'], 's', ['N1', 'U']);
    expect(r.ok).toBe(true);
    expect(r.state!.props['s.p']!.color).toBe('blue');
    expect(r.state!.props['s.r']!.color).toBe('blue');
  });
  it('② 白名单外 → E2_THEOREM_NOT_ALLOWED', () => {
    const st = supScenario();
    const stripped = { ...st, cfg: { ...st.cfg, allowedTheoremFns: [] } };
    const r = applyTheoremFn(stripped, noAuditor, 'sup', ['set ℕ'], 's', ['U', 'N1']);
    expect(r.feedback[0]!.code).toBe('E2_THEOREM_NOT_ALLOWED');
  });
  it('③ 前提缺失（少给一条）→ E2_PRECONDITION_MISSING', () => {
    const r = applyTheoremFn(supScenario(), noAuditor, 'sup', ['set ℕ'], 's', ['N1']);
    expect(r.ok).toBe(false);
    expect(r.feedback[0]!.code).toBe('E2_PRECONDITION_MISSING');
  });
  it('④ arc 无独立条件命题 → 输出绿，公式 a*n>M', () => {
    let st = mkLedger({ conditionGroups: [], conclusionGroups: [], allowedTheoremFns: ['arc'] });
    st = applyConstruct(st, { name: 'M', sort: 'Real', kind: 'new' }).state ?? st;
    const r = applyTheoremFn(st, noAuditor, 'arc', ['2', 'M'], 'n', []);
    expect(r.ok).toBe(true);
    expect(r.state!.props['n.r']!.color).toBe('green');
    // 简报笔误订正：2*n 是算术项——解析为 binop times，不是谓词原子（statement.ts 无 times 谓词）
    expect(r.state!.props['n.r']!.formula).toEqual(atom('gt', { kind: 'binop', op: 'times', left: num('2'), right: vr('n', 'Nat') }, vr('M', 'Real')));
  });
  it('⑦ 灰前提方案（2026-12-02 裁决）：全灰所给命题可过前提关，输出保持灰', () => {
    // 实验台场景：lem 声明（U/N1）后未注意（灰），直接引用 sup——匹配放行，产物 s→p∩r 为灰
    let st = supScenario();
    st = setColor(st, 'U', 'gray');
    st = setColor(st, 'N1', 'gray');
    const r = applyTheoremFn(st, noAuditor, 'sup', ['set ℕ'], 's', ['U', 'N1']);
    expect(r.ok).toBe(true);
    expect(r.state!.props['s.p']!.color).toBe('gray');
    expect(r.state!.props['s.r']!.color).toBe('gray');
    expect(r.state!.vars['s']!.active).toBe(true);
  });
  it('⑧ 含灰支不染色：条件①蓝承载、条件②仅灰承载 → 输出灰（不借蓝染强）', () => {
    let st = supScenario();
    st = setColor(st, 'N1', 'gray');  // U 蓝（承载条件①有上界），N1 灰（承载条件②非空）
    const r = applyTheoremFn(st, noAuditor, 'sup', ['set ℕ'], 's', ['U', 'N1']);
    expect(r.ok).toBe(true);
    expect(r.state!.props['s.p']!.color).toBe('gray');
    expect(r.state!.props['s.r']!.color).toBe('gray');
  });
  it('⑧b 冗余灰不拖累：条件①由蓝 U 独立承载，灰命题仅重复承载 → 输出仍蓝', () => {
    let st = supScenario();
    // B2 灰、断言内容与 U 绑定后相同（∀ℕ t, t≤x0）——灰不是承重者，不触发含灰支不染色
    st = applyDecl(st, 'B2', [], fa('t', 'Nat', le(vr('t', 'Nat'), vr('x0', 'Real')))).state ?? st;
    const r = applyTheoremFn(st, noAuditor, 'sup', ['set ℕ'], 's', ['U', 'N1', 'B2']);
    expect(r.ok).toBe(true);
    expect(r.state!.props['s.p']!.color).toBe('blue');
    expect(r.state!.props['s.r']!.color).toBe('blue');
  });
  // 兜底构造（审查 Important #1）：条件②（∀n, aₙ≤aₙ₊₁）无任何单条所给命题能独立承载——
  // F1 的实例化后卫 aₙ∈ℕ 须由 F2 消解（规则 6 守卫递归，经 GUARD_DEPTH_MAX 控深），
  // F1 单条自检必败、F2 单条不含条件本体，仅 [F1,F2] 并集命中——正是"拼合成立"的兜底路径
  function fallbackScenario() {
    let st = mkLedger({ conditionGroups: [], conclusionGroups: [], allowedTheoremFns: ['mono_bounded'] });
    st = applyConstruct(st, { name: 'aₙ', sort: 'Seq', kind: 'new' }).state ?? st;
    st = applyConstruct(st, { name: 'aₙ₊₁', sort: 'Seq', kind: 'new' }).state ?? st;
    st = applyDecl(st, 'F1', [], fa('k', 'Real', imp(
      atom('in', vr('aₙ', 'Seq'), vr('ℕ', 'RSet')),
      fa('n', 'Real', imp(atom('in', vr('n', 'Real'), vr('ℕ', 'RSet')), le(vr('aₙ', 'Seq'), vr('aₙ₊₁', 'Seq')))),
    ))).state ?? st;
    st = applyDecl(st, 'F2', [], atom('in', vr('aₙ', 'Seq'), vr('ℕ', 'RSet'))).state ?? st;
    st = applyDecl(st, 'UB', [], ex('M', 'Real', fa('n', 'Nat', le(vr('aₙ', 'Seq'), vr('M', 'Real'))))).state ?? st;
    st = setColor(st, 'UB', 'blue');  // 条件①（有上界）由蓝 UB 独立承载
    return st;
  }
  it('⑩ 拼合兜底含灰：条件②仅并集承载且池内含灰 → 输出灰', () => {
    let st = fallbackScenario();
    st = setColor(st, 'F1', 'gray');
    st = setColor(st, 'F2', 'yellow');
    const r = applyTheoremFn(st, noAuditor, 'mono_bounded', ['aₙ'], 'L', ['UB', 'F1', 'F2']);
    expect(r.ok).toBe(true);
    expect(r.state!.props['L.r']!.color).toBe('gray');
  });
  it('⑪ 拼合兜底全非灰：兜底取全体最高色（UB 蓝 → 输出蓝，保守记强色零回归）', () => {
    let st = fallbackScenario();
    st = setColor(st, 'F1', 'yellow');
    st = setColor(st, 'F2', 'yellow');
    const r = applyTheoremFn(st, noAuditor, 'mono_bounded', ['aₙ'], 'L', ['UB', 'F1', 'F2']);
    expect(r.ok).toBe(true);
    expect(r.state!.props['L.r']!.color).toBe('blue');
  });
  // 数列默认非空（2026-12-03 裁决 #9）：构造 seq aₙ 后引用 sup 无须非空命题——数列按定义
  // 对一切指标有项。背景规则不计色：输出色由其余条件的承载色决定；集合参数仍须见证。
  // 上界命题用**指标形式**（∀ℕ n, aₙ≤M，裁决 #10：数列参数模板二分）
  function seqSupScenario() {
    let st = mkLedger({ conditionGroups: [], conclusionGroups: [], allowedTheoremFns: ['sup'] });
    st = applyConstruct(st, { name: 'aₙ', sort: 'Seq', kind: 'new' }).state ?? st;
    st = applyDecl(st, 'B', [], ex('M', 'Real', fa('n', 'Nat', le(vr('aₙ', 'Seq'), vr('M', 'Real'))))).state ?? st;
    return st;
  }
  it('⑫ 数列默认非空：仅 [B 蓝] → 通过且输出蓝（结构满足不计色），s.p/s.r 为指标形式（裁决 #14）', () => {
    let st = seqSupScenario();
    st = setColor(st, 'B', 'blue');
    const r = applyTheoremFn(st, noAuditor, 'sup', ['seq aₙ'], 's', ['B']);
    expect(r.ok).toBe(true);
    expect(r.state!.props['s.p']!.color).toBe('blue');
    expect(r.state!.props['s.r']!.color).toBe('blue');
    // 裁决 #14：输出亦按参数排序二分（推翻 #10「输出不二分」）——数列参数 s.p 为指标形式 ∀ℕ n, aₙ≤s；
    // sup_least 背景规则的 boundShape 已认指标形（audit.ts），「s≤任一上界」下游不断链
    expect(r.state!.props['s.p']!.formula).toEqual(
      fa('n', 'Nat', le(vr('aₙ', 'Seq'), vr('s', 'Real'))),
    );
    // s.r = ∀ℝ b>0, ∃ℕ n, aₙ>s-b：`∀ℝ b>0` 解析为前件形 implies(b>0, …)，按实际 AST 断言
    expect(r.state!.props['s.r']!.formula).toEqual(
      fa('b', 'Real', imp(
        gt(vr('b', 'Real'), num('0')),
        ex('n', 'Nat', gt(vr('aₙ', 'Seq'), bin('minus', vr('s', 'Real'), vr('b', 'Real')))),
      )),
    );
  });
  it('⑬ 数列默认非空不救色：仅 [B 灰] → 通过且输出灰（结构满足不影响含灰支不染色）', () => {
    const st = seqSupScenario();  // B 未染色即灰
    const r = applyTheoremFn(st, noAuditor, 'sup', ['seq aₙ'], 's', ['B']);
    expect(r.ok).toBe(true);
    expect(r.state!.props['s.p']!.color).toBe('gray');
    expect(r.state!.props['s.r']!.color).toBe('gray');
  });
  it('⑭ set ℕ 且条件①无承载 → E2（第 1 条先行失配；真非空边界见 ⑭b）', () => {
    let st = seqSupScenario();
    st = setColor(st, 'B', 'blue');
    const r = applyTheoremFn(st, noAuditor, 'sup', ['set ℕ'], 's', ['B']);
    expect(r.ok).toBe(false);
    expect(r.feedback[0]!.code).toBe('E2_PRECONDITION_MISSING');
  });
  it('⑭b 集合真边界：U 蓝承载条件①、不给 ℕ 见证 → E2 第 2 条（集合非空仍须见证）', () => {
    // N1 在账本但不在所给前提——前提关只看所给命题池；若 seq_nonempty 对内建数集泄漏放行，
    // 本用例会 ok:true 变红
    const r = applyTheoremFn(supScenario(), noAuditor, 'sup', ['set ℕ'], 's', ['U']);
    expect(r.ok).toBe(false);
    expect(r.feedback[0]!.code).toBe('E2_PRECONDITION_MISSING');
    expect(r.feedback[0]!.message).toContain('第 2 条');
  });
  it('⑭c 区间列不默认：IntSeq 变量 + 上界命题 → E2 第 2 条（IntSeq 释名闭区间列，可能为空）', () => {
    let st = mkLedger({ conditionGroups: [], conclusionGroups: [], allowedTheoremFns: ['sup'] });
    st = applyConstruct(st, { name: 'Iₙ', sort: 'IntSeq', kind: 'new' }).state ?? st;
    st = applyDecl(st, 'BI', [], ex('M', 'Real', fa('t', 'Real', imp(atom('in', vr('t', 'Real'), vr('Iₙ', 'IntSeq')), le(vr('t', 'Real'), vr('M', 'Real')))))).state ?? st;
    st = setColor(st, 'BI', 'blue');
    const r = applyTheoremFn(st, noAuditor, 'sup', ['Iₙ'], 's', ['BI']);
    expect(r.ok).toBe(false);
    expect(r.feedback[0]!.code).toBe('E2_PRECONDITION_MISSING');
    expect(r.feedback[0]!.message).toContain('第 2 条');
  });
  it('⑮ 显式非空命题照常计色：[B 蓝, C 黄] → 输出仍蓝（承载优先，结构满足兜底）', () => {
    let st = seqSupScenario();
    st = setColor(st, 'B', 'blue');
    st = applyDecl(st, 'C', [], ex('t', 'Real', atom('in', vr('t', 'Real'), vr('aₙ', 'Seq')))).state ?? st;
    st = setColor(st, 'C', 'yellow');
    const r = applyTheoremFn(st, noAuditor, 'sup', ['seq aₙ'], 's', ['B', 'C']);
    expect(r.ok).toBe(true);
    expect(r.state!.props['s.p']!.color).toBe('blue');
  });
  it('⑯ inf 数列镜像：[B₂ 蓝（下有界，指标形式）] → 通过且输出蓝（指标形式输出，裁决 #14）', () => {
    // inf 与 sup 同构二分（条件：裁决 #10；输出：裁决 #14）——防复制粘贴错向的镜像钉
    let st = mkLedger({ conditionGroups: [], conclusionGroups: [], allowedTheoremFns: ['inf'] });
    st = applyConstruct(st, { name: 'aₙ', sort: 'Seq', kind: 'new' }).state ?? st;
    st = applyDecl(st, 'B2', [], ex('M', 'Real', fa('n', 'Nat', ge(vr('aₙ', 'Seq'), vr('M', 'Real'))))).state ?? st;
    st = setColor(st, 'B2', 'blue');
    const r = applyTheoremFn(st, noAuditor, 'inf', ['seq aₙ'], 's', ['B2']);
    expect(r.ok).toBe(true);
    expect(r.state!.props['s.p']!.color).toBe('blue');
    expect(r.state!.props['s.p']!.formula).toEqual(
      fa('n', 'Nat', ge(vr('aₙ', 'Seq'), vr('s', 'Real'))),
    );
    // s.r = ∀ℝ b>0, ∃ℕ n, aₙ<s+b（镜像：方向 < 与 +）
    expect(r.state!.props['s.r']!.formula).toEqual(
      fa('b', 'Real', imp(
        gt(vr('b', 'Real'), num('0')),
        ex('n', 'Nat', lt(vr('aₙ', 'Seq'), bin('plus', vr('s', 'Real'), vr('b', 'Real')))),
      )),
    );
  });
  it('⒘ B1 ℕ* 归一（裁决 #11）：上界写作 ∃ℝ M, ∀ℕ* n, aₙ≤M（蓝）→ 前提关放行，s.p/s.r 蓝', () => {
    // 修复前：canonQuant 漏 NatPos，∀ℕ* n 原样保留 sort NatPos，与模板 ∀ℕ n 在 matcher 因排序不同判不等 → E2
    let st = mkLedger({ conditionGroups: [], conclusionGroups: [], allowedTheoremFns: ['sup'] });
    st = applyConstruct(st, { name: 'aₙ', sort: 'Seq', kind: 'new' }).state ?? st;
    st = applyDecl(st, 'B', [], ex('M', 'Real', fa('n', 'NatPos', le(vr('aₙ', 'Seq'), vr('M', 'Real'))))).state ?? st;
    st = setColor(st, 'B', 'blue');
    const r = applyTheoremFn(st, noAuditor, 'sup', ['seq aₙ'], 's', ['B']);
    expect(r.ok).toBe(true);
    expect(r.state!.props['s.p']!.color).toBe('blue');
    expect(r.state!.props['s.r']!.color).toBe('blue');
  });
  it('⒚ 裁决 #14 下游①（探针 p8）：数列 sup 的 s.p（指标形）作 mono_bounded 的有界条件 → ok，L.r 蓝', () => {
    // 修复前 s.p 是成员形式 ∀t, t∈aₙ ⟶ t≤s：mono_bounded 条件① ∃ℝ M, ∀ℕ n, aₙ≤M 要靠规则 7 把见证 s
    // 代入得 ∀ℕ n, aₙ≤s，成员形代不出（aₙ 被当作集合）——指标形输出在数列场景才有下游
    let st = mkLedger({ conditionGroups: [], conclusionGroups: [], allowedTheoremFns: ['sup', 'mono_bounded'] });
    st = applyConstruct(st, { name: 'aₙ', sort: 'Seq', kind: 'new' }).state ?? st;
    // B = (ℝ *M) ∀ℕ n, aₙ≤M（断言闭包 ∃M, ∀ℕ n, aₙ≤M）→ 蓝
    st = applyDecl(st, 'B', [{ name: 'M', sort: 'Real', kind: 'new' }], fa('n', 'Nat', le(vr('aₙ', 'Seq'), vr('M', 'Real')))).state ?? st;
    st = setColor(st, 'B', 'blue');
    const sup = applyTheoremFn(st, noAuditor, 'sup', ['seq aₙ'], 's', ['B']);
    expect(sup.ok).toBe(true);
    if (!sup.ok) return;
    st = sup.state!;
    expect(st.props['s.p']!.formula).toEqual(fa('n', 'Nat', le(vr('aₙ', 'Seq'), vr('s', 'Real'))));
    // MB = ∀ℕ n, aₙ≤aₙ₊₁（递增）→ 蓝；aₙ₊₁ 按 parse 后继下标约定取 aₙ 的排序（非账本变量）
    st = applyDecl(st, 'MB', [], fa('n', 'Nat', le(vr('aₙ', 'Seq'), vr('aₙ₊₁', 'Seq')))).state ?? st;
    st = setColor(st, 'MB', 'blue');
    const r = applyTheoremFn(st, noAuditor, 'mono_bounded', ['aₙ'], 'L', ['s.p', 'MB']);
    expect(r.ok).toBe(true);
    expect(r.state!.props['L.r']!.color).toBe('blue');
  });
});

describe('applyJudgedFn 判定型', () => {
  function judgedScenario() {
    let st = mkLedger({ conditionGroups: [], conclusionGroups: [], allowedTheoremFns: ['conv_bounded'] });
    st = applyConstruct(st, { name: 'aₙ', sort: 'Seq', kind: 'new' }).state ?? st;
    st = applyDecl(st, 'Q', [], ex('a', 'Real', limOf(vr('aₙ', 'Seq'), vr('a', 'Real')))).state ?? st;
    st = setColor(st, 'Q', 'green');
    st = applyDecl(st, 'P', [], ex('M', 'Real', ex('m', 'Real', fa('n', 'Nat', andS(le(vr('m', 'Real'), vr('aₙ', 'Seq')), le(vr('aₙ', 'Seq'), vr('M', 'Real'))))))).state ?? st;
    return st;
  }
  it('⑤ conv_bounded：前提 Q 绿 → 结论 P 继承绿并记边', () => {
    const r = applyJudgedFn(judgedScenario(), noAuditor, 'conv_bounded', 'P', 'Q', ['aₙ']);
    expect(r.ok).toBe(true);
    const st = r.state!;
    expect(st.props['P']!.color).toBe('green');
    expect(st.edges.some((e) => e.premises.includes('Q') && e.conclusion === 'P')).toBe(true);
  });
  it('⑥ 前提侧不匹配 → E2_PRECONDITION_MISSING', () => {
    let st2 = mkLedger({ conditionGroups: [], conclusionGroups: [], allowedTheoremFns: ['conv_bounded'] });
    st2 = applyConstruct(st2, { name: 'aₙ', sort: 'Seq', kind: 'new' }).state ?? st2;
    st2 = applyDecl(st2, 'Q2', [], gt(vr('aₙ', 'Seq'), num('0'))).state ?? st2;
    st2 = setColor(st2, 'Q2', 'green');
    st2 = applyDecl(st2, 'P', [], ex('M', 'Real', ex('m', 'Real', fa('n', 'Nat', andS(le(vr('m', 'Real'), vr('aₙ', 'Seq')), le(vr('aₙ', 'Seq'), vr('M', 'Real'))))))).state ?? st2;
    const r = applyJudgedFn(st2, noAuditor, 'conv_bounded', 'P', 'Q2', ['aₙ']);
    expect(r.ok).toBe(false);
    expect(r.feedback[0]!.code).toBe('E2_PRECONDITION_MISSING');
  });
  it('⑨ 灰前提方案（2026-12-02 裁决）：灰前提通过判定，结论保持灰并记边', () => {
    // 注：P 原本即灰，颜色断言区分不了"保持"与"强制灰"——本用例钉 ok+记边；
    // 不升不降的色语义由 ⑨b（绿保持）与 ⑨c（黄保持）钉全
    let st = judgedScenario();
    st = setColor(st, 'Q', 'gray');  // 实验台式剥灰：前提未确立
    const r = applyJudgedFn(st, noAuditor, 'conv_bounded', 'P', 'Q', ['aₙ']);
    expect(r.ok).toBe(true);
    expect(r.state!.props['P']!.color).toBe('gray');
    expect(r.state!.edges.some((e) => e.premises.includes('Q') && e.conclusion === 'P')).toBe(true);
  });
  it('⑨c 灰前提不升级：结论原为黄 → 保持黄（不得借判定流程染强）', () => {
    let st = judgedScenario();
    st = setColor(st, 'P', 'yellow');
    st = setColor(st, 'Q', 'gray');
    const r = applyJudgedFn(st, noAuditor, 'conv_bounded', 'P', 'Q', ['aₙ']);
    expect(r.ok).toBe(true);
    expect(r.state!.props['P']!.color).toBe('yellow');
  });
  it('⑨b 灰前提不降级：结论已绿 → 保持绿（含灰支不染色 + 只升级不降级）', () => {
    let st = judgedScenario();
    st = setColor(st, 'P', 'green');
    st = setColor(st, 'Q', 'gray');
    const r = applyJudgedFn(st, noAuditor, 'conv_bounded', 'P', 'Q', ['aₙ']);
    expect(r.ok).toBe(true);
    expect(r.state!.props['P']!.color).toBe('green');
  });
  it('⒙ B4+B5（裁决 #12/#13）：Cauchy 条件文本声明通过（aₘ 不再未知变量）且 cauchy 判定 ok', () => {
    // 修复前：学生写 `aₘ` 报「未知变量」，Cauchy 条件在 UI 写不出。cauchy 是判定型纯模板匹配，
    // 不需要 CAD → noAuditor。Q（结论侧，收敛）用 statement builders；P（前提侧，Cauchy 条件）
    // 用学生文本经 parseDeclStep 解析（env 含 aₙ:Seq）再 applyDecl
    let st = mkLedger({ conditionGroups: [], conclusionGroups: [], allowedTheoremFns: ['cauchy'] });
    st = applyConstruct(st, { name: 'aₙ', sort: 'Seq', kind: 'new' }).state ?? st;
    st = applyDecl(st, 'Q', [], ex('a', 'Real', limOf(vr('aₙ', 'Seq'), vr('a', 'Real')))).state ?? st;
    st = setColor(st, 'Q', 'green');
    const d = parseDeclStep('lem P = ∀ℝ ε>0, ∃ℕ N, ∀ℕ n, ∀ℕ m, n>N ∩ m>N ⟶ abs(aₙ-aₘ)<ε', { aₙ: 'Seq' });
    expect(d.ok).toBe(true);
    if (!d.ok) return;
    const decl = applyDecl(st, 'P', d.value.params, d.value.formula);
    expect(decl.ok).toBe(true);
    if (!decl.ok) return;
    st = decl.state!;
    const r = applyJudgedFn(st, noAuditor, 'cauchy', 'Q', 'P', ['aₙ']);
    expect(r.ok).toBe(true);
    expect(r.state!.props['Q']!.color).toBe('green');
    expect(r.state!.edges.some((e) => e.premises.includes('P') && e.conclusion === 'Q')).toBe(true);
  });
});
