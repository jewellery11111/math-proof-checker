import { describe, it, expect } from 'vitest';
import { mkLedger, noAuditor } from './helpers';
import { applyDecl, applyConstruct } from '../../src/v2/decl';
import { applyNotice } from '../../src/v2/notice';
import { applyTheoremFn, applyJudgedFn } from '../../src/v2/theoremfn';
import { THEOREM_FNS, tpl, type TheoremFnDef } from '../../src/v2/theorems';
import { setColor, activateVar, envOfState } from '../../src/v2/ledger';
import { parseDeclStep } from '../../src/v2/statements';
import { atom, vr, num, fa, ex, ge, le, gt, lt, eqS, andS, imp, bin } from '../../src/statement';
import { substStmt } from '../../src/matcher';
import type { Stmt, Term } from '../../src/types';

const limOf = (seq: Term, rhs: Term) => eqS({ kind: 'apply', f: { kind: 'const', name: 'lim', sort: 'RSet' }, arg: seq }, rhs);
// 数列常用项（裁决 #15 系列用例共用；两个 describe 都用到，故置模块作用域）
const aₙ = vr('aₙ', 'Seq');
const aNext = vr('aₙ₊₁', 'Seq');
const mB = vr('m', 'Real');
const M = vr('M', 'Real');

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
  // strictMono（裁决 #15 用例 ㉜）：条件②写严格版 aₙ<aₙ₊₁，须经 relaxVariants 的 lt 变体才被并集承载
  function fallbackScenario(strictMono = false) {
    let st = mkLedger({ conditionGroups: [], conclusionGroups: [], allowedTheoremFns: ['mono_bounded'] });
    st = applyConstruct(st, { name: 'aₙ', sort: 'Seq', kind: 'new' }).state ?? st;
    st = applyConstruct(st, { name: 'aₙ₊₁', sort: 'Seq', kind: 'new' }).state ?? st;
    st = applyDecl(st, 'F1', [], fa('k', 'Real', imp(
      atom('in', vr('aₙ', 'Seq'), vr('ℕ', 'RSet')),
      fa('n', 'Real', imp(atom('in', vr('n', 'Real'), vr('ℕ', 'RSet')), (strictMono ? lt : le)(vr('aₙ', 'Seq'), vr('aₙ₊₁', 'Seq')))),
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

  // ── 裁决 #15：条件变体（B2 ≤/≥ 正位置逐原子严格化 + B3 数列双形）──
  // 修复前：条件模板只认逐字同形——学生按教科书写严格上界 aₙ<M、严格递增 aₙ<aₙ₊₁、严格/混合有界、
  // 数列成员形式上界 ∀t∈aₙ ⟶ t≤M，一律 E2「第 n 条条件命题未在所给前提中给出」（提案探针 p2 B3/B5、p5/p6）
  /** seq aₙ + 一条所给命题 B（公式无参数，断言闭包即其自身） */
  function seqScenario(fn: string, formula: Stmt) {
    let st = mkLedger({ conditionGroups: [], conclusionGroups: [], allowedTheoremFns: [fn] });
    st = applyConstruct(st, { name: 'aₙ', sort: 'Seq', kind: 'new' }).state ?? st;
    st = applyDecl(st, 'B', [], formula).state ?? st;
    return st;
  }
  /** 学生文本路径（parseDeclStep，env 含 aₙ:Seq，与 ⒙ 同款）：成员形式等须走真实解析器 */
  function declText(st: ReturnType<typeof mkLedger>, name: string, text: string) {
    const d = parseDeclStep(`lem ${name} = ${text}`, { aₙ: 'Seq' });
    expect(d.ok).toBe(true);
    if (!d.ok) return st;
    const r = applyDecl(st, name, d.value.params, d.value.formula);
    expect(r.ok).toBe(true);
    return r.state ?? st;
  }
  it('㉑ B2 单原子严格：上界写作 ∃ℝ M, ∀ℕ n, aₙ<M（蓝）→ 前提关放行，s.p/s.r 蓝；输出仍是模板的 ≤ 版', () => {
    let st = seqScenario('sup', ex('M', 'Real', fa('n', 'Nat', lt(aₙ, M))));
    st = setColor(st, 'B', 'blue');
    const r = applyTheoremFn(st, noAuditor, 'sup', ['seq aₙ'], 's', ['B']);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state!.props['s.p']!.color).toBe('blue');
    expect(r.state!.props['s.r']!.color).toBe('blue');
    // 放宽只进前提侧：输出公式不随学生的写法变，仍是指标形 ≤（裁决 #14 的输出二分不变）
    expect(r.state!.props['s.p']!.formula).toEqual(fa('n', 'Nat', le(aₙ, vr('s', 'Real'))));
  });
  it('㉒ B2 双原子全严格：wei 条件写作 ∃M,m, ∀n, m<aₙ ∩ aₙ<M（蓝）→ ok，w.r 蓝', () => {
    let st = seqScenario('wei', ex('M', 'Real', ex('m', 'Real', fa('n', 'Nat', andS(lt(mB, aₙ), lt(aₙ, M))))));
    st = setColor(st, 'B', 'blue');
    const r = applyTheoremFn(st, noAuditor, 'wei', ['aₙ'], 'w', ['B']);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state!.props['w.r']!.color).toBe('blue');
    expect(r.state!.vars['w']!.active).toBe(true);
  });
  it('㉓ B2 逐原子（分水岭）：wei 混合形 m<aₙ ∩ aₙ≤M 与 m≤aₙ ∩ aₙ<M → 均 ok（「全严格」单变体覆盖不到）', () => {
    const bounded = (lo: Stmt, hi: Stmt) => ex('M', 'Real', ex('m', 'Real', fa('n', 'Nat', andS(lo, hi))));
    for (const f of [bounded(lt(mB, aₙ), le(aₙ, M)), bounded(le(mB, aₙ), lt(aₙ, M))]) {
      let st = seqScenario('wei', f);
      st = setColor(st, 'B', 'blue');
      const r = applyTheoremFn(st, noAuditor, 'wei', ['aₙ'], 'w', ['B']);
      expect(r.ok).toBe(true);
      if (!r.ok) continue;
      expect(r.state!.props['w.r']!.color).toBe('blue');
    }
  });
  it('㊷ 裁决 #19：wei 条件两支换序 ∃M,m, ∀n, aₙ≤M ∩ m≤aₙ（蓝）→ ok，w.r 蓝（∩/∪ 支无序匹配）', () => {
    // 修复前：模板 m≤aₙ ∩ aₙ≤M 与学生的 aₙ≤M ∩ m≤aₙ 在 alphaEqualSym 按位比对下不等 → E2 第 1 条
    let st = seqScenario('wei', ex('M', 'Real', ex('m', 'Real', fa('n', 'Nat', andS(le(aₙ, M), le(mB, aₙ))))));
    st = setColor(st, 'B', 'blue');
    const r = applyTheoremFn(st, noAuditor, 'wei', ['aₙ'], 'w', ['B']);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state!.props['w.r']!.color).toBe('blue');
    expect(r.state!.vars['w']!.active).toBe(true);
    // 对照：换序不是放宽——aₙ≤M ∩ aₙ≤M（下界支丢失）仍 E2 第 1 条
    const bad = applyTheoremFn(seqScenario('wei', ex('M', 'Real', ex('m', 'Real', fa('n', 'Nat', andS(le(aₙ, M), le(aₙ, M)))))), noAuditor, 'wei', ['aₙ'], 'w', ['B']);
    expect(bad.ok).toBe(false);
    expect(bad.feedback[0]!.message).toContain('第 1 条');
  });
  it('㉔ B2 ge→gt：inf 下界写作 ∃ℝ M, ∀ℕ n, aₙ>M（蓝）→ ok，s.p 蓝（指标形输出不变）；对照 sup 不认下界', () => {
    let st = seqScenario('inf', ex('M', 'Real', fa('n', 'Nat', gt(aₙ, M))));
    st = setColor(st, 'B', 'blue');
    const r = applyTheoremFn(st, noAuditor, 'inf', ['seq aₙ'], 's', ['B']);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state!.props['s.p']!.color).toBe('blue');
    expect(r.state!.props['s.p']!.formula).toEqual(fa('n', 'Nat', ge(aₙ, vr('s', 'Real'))));
    // 对照：严格化只把模板的 ≤ 换成 <，方向不翻——aₙ>M 对 sup 条件①仍 E2 第 1 条
    const r2 = applyTheoremFn(seqScenario('sup', ex('M', 'Real', fa('n', 'Nat', gt(aₙ, M)))), noAuditor, 'sup', ['seq aₙ'], 's', ['B']);
    expect(r2.ok).toBe(false);
    expect(r2.feedback[0]!.message).toContain('第 1 条');
  });
  it('㉕ B2 条件②：mono_bounded 单调条件写作 ∀ℕ n, aₙ<aₙ₊₁（严格递增）+ 有上界 → ok，L.r 蓝', () => {
    let st = mkLedger({ conditionGroups: [], conclusionGroups: [], allowedTheoremFns: ['mono_bounded'] });
    st = applyConstruct(st, { name: 'aₙ', sort: 'Seq', kind: 'new' }).state ?? st;
    st = applyDecl(st, 'UB', [], ex('M', 'Real', fa('n', 'Nat', le(aₙ, M)))).state ?? st;
    st = setColor(st, 'UB', 'blue');
    st = applyDecl(st, 'MB2', [], fa('n', 'Nat', lt(aₙ, aNext))).state ?? st;
    st = setColor(st, 'MB2', 'blue');
    const r = applyTheoremFn(st, noAuditor, 'mono_bounded', ['aₙ'], 'L', ['UB', 'MB2']);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state!.props['L.r']!.color).toBe('blue');
  });
  it('㉘ B3 数列双形：上界写成成员形式 lem B = ∃ℝ M, ∀ℝ t, t∈aₙ ⟶ t≤M（蓝）→ ok，s.p/s.r 蓝；输出仍为指标形', () => {
    let st = mkLedger({ conditionGroups: [], conclusionGroups: [], allowedTheoremFns: ['sup'] });
    st = applyConstruct(st, { name: 'aₙ', sort: 'Seq', kind: 'new' }).state ?? st;
    st = declText(st, 'B', '∃ℝ M, ∀ℝ t, t∈aₙ ⟶ t≤M');
    st = setColor(st, 'B', 'blue');
    const r = applyTheoremFn(st, noAuditor, 'sup', ['seq aₙ'], 's', ['B']);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state!.props['s.p']!.color).toBe('blue');
    expect(r.state!.props['s.r']!.color).toBe('blue');
    // 成员形式只为不卡学生：输出不随输入写法变，仍是裁决 #14 的指标形式
    expect(r.state!.props['s.p']!.formula).toEqual(fa('n', 'Nat', le(aₙ, vr('s', 'Real'))));
  });
  it('㉙ B3∘B2：成员形式 + 严格 t<M → ok；inf 成员形式 t≥M 镜像 → ok', () => {
    let st = mkLedger({ conditionGroups: [], conclusionGroups: [], allowedTheoremFns: ['sup'] });
    st = applyConstruct(st, { name: 'aₙ', sort: 'Seq', kind: 'new' }).state ?? st;
    st = declText(st, 'B', '∃ℝ M, ∀ℝ t, t∈aₙ ⟶ t<M');
    st = setColor(st, 'B', 'blue');
    const sup = applyTheoremFn(st, noAuditor, 'sup', ['seq aₙ'], 's', ['B']);
    expect(sup.ok).toBe(true);
    if (sup.ok) expect(sup.state!.props['s.p']!.color).toBe('blue');

    let st2 = mkLedger({ conditionGroups: [], conclusionGroups: [], allowedTheoremFns: ['inf'] });
    st2 = applyConstruct(st2, { name: 'aₙ', sort: 'Seq', kind: 'new' }).state ?? st2;
    st2 = declText(st2, 'B', '∃ℝ M, ∀ℝ t, t∈aₙ ⟶ t≥M');
    st2 = setColor(st2, 'B', 'blue');
    const inf = applyTheoremFn(st2, noAuditor, 'inf', ['seq aₙ'], 's', ['B']);
    expect(inf.ok).toBe(true);
    if (inf.ok) {
      expect(inf.state!.props['s.p']!.color).toBe('blue');
      expect(inf.state!.props['s.p']!.formula).toEqual(fa('n', 'Nat', ge(aₙ, vr('s', 'Real'))));
    }
  });
  it('㉚ 含灰支不染色不因放宽失效：严格上界承载者灰 → 输出灰；严格蓝 + 非严格灰重复 → 仍蓝（冗余灰不拖累）', () => {
    const strict = ex('M', 'Real', fa('n', 'Nat', lt(aₙ, M)));
    const r = applyTheoremFn(seqScenario('sup', strict), noAuditor, 'sup', ['seq aₙ'], 's', ['B']);   // B 未染色即灰
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.state!.props['s.p']!.color).toBe('gray');
      expect(r.state!.props['s.r']!.color).toBe('gray');
    }
    let st = seqScenario('sup', strict);
    st = setColor(st, 'B', 'blue');
    // G 灰、内容是模板原形（非严格）——同一条件的另一种写法由灰命题承载，不得拖累蓝承载者
    st = applyDecl(st, 'G', [], ex('M', 'Real', fa('n', 'Nat', le(aₙ, M)))).state ?? st;
    const r2 = applyTheoremFn(st, noAuditor, 'sup', ['seq aₙ'], 's', ['B', 'G']);
    expect(r2.ok).toBe(true);
    if (r2.ok) {
      expect(r2.state!.props['s.p']!.color).toBe('blue');
      expect(r2.state!.props['s.r']!.color).toBe('blue');
    }
  });
  it('㉜ 拼合兜底含灰 + 严格变体：条件② aₙ<aₙ₊₁ 仅由 [F1′(灰),F2] 并集承载 → ok；无单独承载者，兜底见池内灰 → 输出灰', () => {
    // ⑩ 的严格版：灰输出只能来自兜底分支（逐成员收承载色时三人均不命中）——证明放宽后的 carried
    // 仍走整池并集路径，且严格 lt 变体经守卫递归消解后与模板 lt 变体 α-一致
    let st = fallbackScenario(true);
    st = setColor(st, 'F1', 'gray');
    st = setColor(st, 'F2', 'yellow');
    const r = applyTheoremFn(st, noAuditor, 'mono_bounded', ['aₙ'], 'L', ['UB', 'F1', 'F2']);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state!.props['L.r']!.color).toBe('gray');
  });
  it('㉝ 对照：成员形双形只挂 sup/inf——mono_bounded 的有上界条件写成成员形式仍 E2 第 1 条', () => {
    // 池里只放成员形式上界：条件①（指标形 ∃M, ∀n, aₙ≤M）对它是结构失配——事实是 ∃（规则 6 要 ∀），
    // 规则 7 的见证代入也配不出成员形式。不放单调条件 MB 进池：本用例写于裁决 #16 之前，当时规则 7 会以
    // M:=aₙ₊₁ 让 MB 单独「承载」条件①（`∀n, aₙ≤aₙ₊₁` 并不蕴含一致上界——见证取 Seq 排序项的健全性洞，
    // 先于裁决 #15 存在）；#16 起规则 7 见证须为实数值项，该路已闭（㉟ 钉），本用例保持只测成员形式失配
    let st = mkLedger({ conditionGroups: [], conclusionGroups: [], allowedTheoremFns: ['mono_bounded'] });
    st = applyConstruct(st, { name: 'aₙ', sort: 'Seq', kind: 'new' }).state ?? st;
    st = applyDecl(st, 'UBM', [], ex('M', 'Real', fa('t', 'Real', imp(atom('in', vr('t', 'Real'), aₙ), le(vr('t', 'Real'), M))))).state ?? st;
    st = setColor(st, 'UBM', 'blue');
    const r = applyTheoremFn(st, noAuditor, 'mono_bounded', ['aₙ'], 'L', ['UBM']);
    expect(r.ok).toBe(false);
    expect(r.feedback[0]!.code).toBe('E2_PRECONDITION_MISSING');
    expect(r.feedback[0]!.message).toContain('第 1 条');
  });
  it('㉞ 集合参数（⟹ 右侧正位置）：comp 条件①写 ∀x∈A, ∀y∈B ⟶ x<y（严格）→ 被 B2 承载；少给非空仍 E2 第 2 条', () => {
    let st = mkLedger({ conditionGroups: [], conclusionGroups: [], allowedTheoremFns: ['comp'] });
    st = applyConstruct(st, { name: 'A', sort: 'RSet', kind: 'new' }).state ?? st;
    st = applyConstruct(st, { name: 'B', sort: 'RSet', kind: 'new' }).state ?? st;
    const x = vr('x', 'Real');
    const y = vr('y', 'Real');
    const inAB = andS(atom('in', x, vr('A', 'RSet')), atom('in', y, vr('B', 'RSet')));
    st = applyDecl(st, 'C1', [], fa('x', 'Real', fa('y', 'Real', imp(inAB, lt(x, y))))).state ?? st;
    st = setColor(st, 'C1', 'blue');
    // ③ 的放宽版对照：条件①被严格写法承载，但条件②（A 非空）缺失——不得因放宽蒙混
    const r0 = applyTheoremFn(st, noAuditor, 'comp', ['A', 'B'], 'c', ['C1']);
    expect(r0.ok).toBe(false);
    expect(r0.feedback[0]!.message).toContain('第 2 条');
    st = applyDecl(st, 'C2', [], ex('x', 'Real', atom('in', x, vr('A', 'RSet')))).state ?? st;
    st = setColor(st, 'C2', 'yellow');
    st = applyDecl(st, 'C3', [], ex('y', 'Real', atom('in', y, vr('B', 'RSet')))).state ?? st;
    st = setColor(st, 'C3', 'yellow');
    const r = applyTheoremFn(st, noAuditor, 'comp', ['A', 'B'], 'c', ['C1', 'C2', 'C3']);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state!.props['c.r']!.color).toBe('blue');   // 条件①蓝承载 > ②③黄
  });

  // ── 裁决 #16：规则 7 见证须为实数值项（审查者在 HEAD d81d996 探针复现的健全性洞）──
  // 修复前：seq aₙ + 仅一条单调条件 MB（∀ℕ n, aₙ≤aₙ₊₁，蓝）→ mono_bounded **ok 且 L.r 染蓝**，
  // via「存在引入（M:=aₙ₊₁）」——matchEstablished 规则 7 取 Seq 排序项 aₙ₊₁ 作 ∃ℝ M 的见证
  //（P(aₙ₊₁)=∀n, aₙ≤aₙ₊₁ 正是 MB 自身）；「只给单调、不给有界」即宣称收敛，aₙ=n 是反例。
  // 本分支的严格化变体（裁决 #15）对 < 形多开一条同款可达路径。函数级钉见 audit.test「规则 7 见证排序守卫」。
  /** seq aₙ + 仅一条单调条件 MB（≤ 或严格 <）→ 蓝；不给任何有界命题 */
  function monoOnlyScenario(fns: string[], strictMono = false) {
    let st = mkLedger({ conditionGroups: [], conclusionGroups: [], allowedTheoremFns: fns });
    st = applyConstruct(st, { name: 'aₙ', sort: 'Seq', kind: 'new' }).state ?? st;
    st = applyDecl(st, 'MB', [], fa('n', 'Nat', (strictMono ? lt : le)(aₙ, aNext))).state ?? st;
    st = setColor(st, 'MB', 'blue');
    return st;
  }
  it('㉟ 裁决 #16：仅给单调条件 MB（aₙ≤aₙ₊₁，蓝）不给有界 → mono_bounded E2 第 1 条（修复前 ok/蓝：aₙ₊₁ 作 ∃ℝ M 见证）', () => {
    const r = applyTheoremFn(monoOnlyScenario(['mono_bounded']), noAuditor, 'mono_bounded', ['aₙ'], 'L', ['MB']);
    expect(r.ok).toBe(false);
    expect(r.feedback[0]!.code).toBe('E2_PRECONDITION_MISSING');
    expect(r.feedback[0]!.message).toContain('第 1 条');
  });
  it('㊱ 裁决 #16 严格形：仅给 aₙ<aₙ₊₁（蓝）→ 同样 E2 第 1 条（严格化变体多开的可达路径一并关闭）', () => {
    const r = applyTheoremFn(monoOnlyScenario(['mono_bounded'], true), noAuditor, 'mono_bounded', ['aₙ'], 'L', ['MB']);
    expect(r.ok).toBe(false);
    expect(r.feedback[0]!.code).toBe('E2_PRECONDITION_MISSING');
    expect(r.feedback[0]!.message).toContain('第 1 条');
  });
  it('㊲ 裁决 #16：仅给 MB → sup(seq aₙ) E2 第 1 条（有上界条件不得由单调条件顶替；数列默认非空只救第 2 条）', () => {
    const r = applyTheoremFn(monoOnlyScenario(['sup']), noAuditor, 'sup', ['seq aₙ'], 's', ['MB']);
    expect(r.ok).toBe(false);
    expect(r.feedback[0]!.code).toBe('E2_PRECONDITION_MISSING');
    expect(r.feedback[0]!.message).toContain('第 1 条');
  });

  // ── 裁决 #17：规则 7 见证须为被匹配事实的自由子项 + 同名防捕获（审查者在 HEAD 42e20be 核实的同根第二洞）──
  // #16 的实数值守卫挡住了 Seq 项 aₙ₊₁，但 W = ∀ℕ n, aₙ≤n 的子项 n 是 Nat 排序（∈ 值排序，**过 #16 守卫**）。
  // 修复前：规则 7 取 n 作 ∃ℝ M 的见证，代入 ∃M, ∀ℕ n, aₙ≤M 得 ∀n, aₙ≤n＝W 自身（subst 只查 map 键遮蔽、
  // alphaTerm 按名比对，哑变量 n 被 target 的内层 ∀n 捕获）→ via「存在引入（M:=n）」。数学上 ∀n, aₙ≤n
  // 不蕴含有界（aₙ=n−1：W 真、无上界）——「给了一条逐项的平凡上界 + 单调」就宣称收敛。
  // 守卫：见证须为事实的**自由**子项（事实内绑定的哑变量不入候选）+ 见证自由变量不与 target.body 内层
  // 绑定变量同名。函数级钉见 audit.test「规则 7 见证自由性」。
  /** seq aₙ + W = ∀ℕ n, aₙ≤n（蓝）+ MB = ∀ℕ n, aₙ≤aₙ₊₁（蓝）——不给任何一致上界命题 */
  function dummyWitnessScenario(fns: string[]) {
    let st = mkLedger({ conditionGroups: [], conclusionGroups: [], allowedTheoremFns: fns });
    st = applyConstruct(st, { name: 'aₙ', sort: 'Seq', kind: 'new' }).state ?? st;
    st = applyDecl(st, 'W', [], fa('n', 'Nat', le(aₙ, vr('n', 'Nat')))).state ?? st;
    st = setColor(st, 'W', 'blue');
    st = applyDecl(st, 'MB', [], fa('n', 'Nat', le(aₙ, aNext))).state ?? st;
    st = setColor(st, 'MB', 'blue');
    return st;
  }
  it('㊳ 裁决 #17：W = ∀ℕ n, aₙ≤n（蓝，哑变量 n 过 #16 排序守卫）+ MB → mono_bounded E2 第 1 条（修复前 ok：n 被 ∀n 捕获成 W 自身）', () => {
    const r = applyTheoremFn(dummyWitnessScenario(['mono_bounded']), noAuditor, 'mono_bounded', ['aₙ'], 'L', ['W', 'MB']);
    expect(r.ok).toBe(false);
    expect(r.feedback[0]!.code).toBe('E2_PRECONDITION_MISSING');
    expect(r.feedback[0]!.message).toContain('第 1 条');
  });
  it('㊴ 裁决 #17：同场景 W + MB → sup(seq aₙ) E2 第 1 条（有上界条件不得由逐项平凡上界顶替）', () => {
    const r = applyTheoremFn(dummyWitnessScenario(['sup']), noAuditor, 'sup', ['seq aₙ'], 's', ['W', 'MB']);
    expect(r.ok).toBe(false);
    expect(r.feedback[0]!.code).toBe('E2_PRECONDITION_MISSING');
    expect(r.feedback[0]!.message).toContain('第 1 条');
  });

  // ── 裁决 #18：规则 7 事实侧绑定器捕获（审查者在 HEAD 846954a 真文本 e2e 复现；#17 ② 的对偶）──
  // #17 的两道守卫只看 target 一侧。alphaEqualSym(inst, f.stmt) 把 inst 的绑定器（继承自 target.body 的 ∀t）
  // 映射到**被匹配事实**的绑定器（∀x）上，此后见证里名为 x 的**自由**变量按名与事实的**绑定** x 比对 → 命中。
  // 修复前：set A + 前提 [E2 = x∈A, U = ∀ℝ x, x∈A ⟶ x≤x, E = ∃ℝ t, t∈A] 全蓝 → sup(set A) **ok 且 s.p 蓝**——
  // 条件① ∃M, ∀t, t∈A ⟶ t≤M 由 via「存在引入（M:=x）」承载（inst = ∀t, t∈A ⟹ t≤x 被当成恒真式 U 自身）。
  // 反模型 A=ℕ、x=1：三条前提皆真，A 无上界。守卫：见证自由变量 ∩ 被匹配事实的绑定变量 ≠ ∅ → 跳过该配对。
  // 函数级钉见 audit.test「规则 7 见证自由性」洞 C。
  // 可达性低——学生须在 x 入账本**之前**写下恒真式 U：parse 拒绝与账本变量撞名的量词绑定器（先构造 `ℝ x`
  // 再写 `∀ℝ x, …` 报「量词变量「x」与已有变量重名」）。故全部走学生文本，声明顺序固定为：
  //   set A → lem U = ∀ℝ x, x∈A ⟶ x≤x（x 尚不在账本）→ ℝ x → lem E2 = x∈A（x 是账本变量，自由出现）→ lem E = ∃ℝ t, t∈A
  // E2 的写法：裸写 `x∈A` 要求 x 已在账本（parse 对未知名报「未知变量」）。**不能**写 `(ℝ x) x∈A`——形参在断言
  // 闭包里折成 ∀x（assertedForm），x 成了绑定变量、不再是见证，修复前亦不命中（无法先红）；`(ℝ *x) x∈A`
  //（ref，x 已在账本）与裸写同义。下方夹具按给定顺序用 parseDeclStep(text, envOfState(st)) 逐步构造。
  /** set A + 学生文本步骤序列：`ℝ x` 走构造语句，其余 `lem 名 = 公式` 走声明语句并染蓝 */
  function setAScenario(steps: string[]) {
    let st = mkLedger({ conditionGroups: [], conclusionGroups: [], allowedTheoremFns: ['sup'] });
    st = applyConstruct(st, { name: 'A', sort: 'RSet', kind: 'new' }).state ?? st;
    for (const step of steps) {
      if (step === 'ℝ x') {
        st = applyConstruct(st, { name: 'x', sort: 'Real', kind: 'new' }).state ?? st;
        continue;
      }
      const d = parseDeclStep(step, envOfState(st));
      expect(d.ok, `${step}: ${d.ok ? '' : d.reason}`).toBe(true);
      if (!d.ok) continue;
      const r = applyDecl(st, d.value.name, d.value.params, d.value.formula);
      expect(r.ok, `${step}: ${JSON.stringify(r.feedback)}`).toBe(true);
      if (r.ok) st = setColor(r.state!, d.value.name, 'blue');
    }
    return st;
  }
  it('㊵ 裁决 #18：事实侧捕获——[E2 = x∈A, U = ∀ℝ x, x∈A ⟶ x≤x, E = ∃ℝ t, t∈A] 全蓝 → sup(set A) E2 第 1 条（修复前 ok/s.p 蓝：M:=x 被当成 U 自身）', () => {
    // 恒真式 U 须写在 x 入账本之前（否则 parse 报「量词变量「x」与已有变量重名」）——可达性低的由来
    const st = setAScenario(['lem U = ∀ℝ x, x∈A ⟶ x≤x', 'ℝ x', 'lem E2 = x∈A', 'lem E = ∃ℝ t, t∈A']);
    const r = applyTheoremFn(st, noAuditor, 'sup', ['set A'], 's', ['E2', 'U', 'E']);
    expect(r.ok).toBe(false);
    expect(r.feedback[0]!.code).toBe('E2_PRECONDITION_MISSING');
    expect(r.feedback[0]!.message).toContain('第 1 条');
    // 前提顺序对调（U 在前）同样 E2；对照：去掉 E2（池内无自由 x 作见证）修复前后皆 E2 第 1 条
    const r2 = applyTheoremFn(st, noAuditor, 'sup', ['set A'], 's', ['U', 'E2', 'E']);
    expect(r2.ok).toBe(false);
    expect(r2.feedback[0]!.message).toContain('第 1 条');
    const r3 = applyTheoremFn(st, noAuditor, 'sup', ['set A'], 's', ['U', 'E']);
    expect(r3.ok).toBe(false);
    expect(r3.feedback[0]!.message).toContain('第 1 条');
  });
  it('㊶ 裁决 #18 对照保留：U′ = ∀ℝ y, y∈A ⟶ y≤x（x 自由，真正的上界命题）+ E2 = x∈A → sup(set A) ok，s.p/s.r 蓝（见证 x 不与 U′ 的绑定变量 y 撞名）', () => {
    // U′ 绑定的是 y、提到自由的 x，与账本 x 不撞名——可按学生的自然顺序写（先 ℝ x 再声明上界）
    const st = setAScenario(['ℝ x', 'lem U2 = ∀ℝ y, y∈A ⟶ y≤x', 'lem E2 = x∈A', 'lem E = ∃ℝ t, t∈A']);
    const r = applyTheoremFn(st, noAuditor, 'sup', ['set A'], 's', ['E2', 'U2', 'E']);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state!.props['s.p']!.color).toBe('blue');
    expect(r.state!.props['s.r']!.color).toBe('blue');
    expect(r.state!.vars['s']!.active).toBe(true);
  });

  // ── 裁决 #21：规则 6 候选卫生（终审 I1；#16/#18 在规则 6 一侧的对偶）──
  // 修复前（终审在 HEAD a9d831b 探针 P3 实证）：seq aₙ + B（有界，蓝）+ FA = (ℝ M) ∀ℕ n, aₙ≤M → mono_bounded **ok 且
  // L.r 染色**，条件②（∀n, aₙ≤aₙ₊₁）via「全称消去（M:=aₙ₊₁）」。FA 的 M 是形参（不带 *），断言闭包 ∀M∀n. aₙ≤M 对每个
  // M 都成立——假命题（提案 #12「M 当形参」）；规则 6 取 **target 的 Seq 排序项 aₙ₊₁** 实例化 M 得 ∀n, aₙ≤aₙ₊₁，正是
  // 单调条件本身。FA 对条件①/sup 仍 E2（㉝ 同款钉有效），换到条件②却被当单调性用——学生没写单调性也拿到 lim(aₙ)=L。
  // 语句对 FA 只能给黄（Seq 不进 CAD），黄前提可照常入池（裁决 #8）。函数级钉见 audit.test「规则 6 候选卫生」。
  it('㊹ 裁决 #21：[B, FA = (ℝ M) ∀ℕ n, aₙ≤M]（M 当形参＝假命题；黄/蓝皆然、前提顺序无关）→ mono_bounded E2 第 2 条（修复前 ok：aₙ₊₁ 实例化 M 顶替单调条件）', () => {
    for (const color of ['yellow', 'blue'] as const) {
      let st = seqScenario('mono_bounded', ex('M', 'Real', fa('n', 'Nat', le(aₙ, M))));   // B：有上界，蓝
      st = setColor(st, 'B', 'blue');
      st = declText(st, 'FA', '(ℝ M) ∀ℕ n, aₙ≤M');   // 形参 M（无 *）：断言闭包 ∀M, ∀ℕ n, aₙ≤M
      st = setColor(st, 'FA', color);
      for (const premises of [['B', 'FA'], ['FA', 'B']]) {
        const r = applyTheoremFn(st, noAuditor, 'mono_bounded', ['aₙ'], 'L', premises);
        expect(r.ok, `${color} [${premises.join(',')}]`).toBe(false);
        expect(r.feedback[0]!.code).toBe('E2_PRECONDITION_MISSING');
        expect(r.feedback[0]!.message).toContain('第 2 条');
      }
    }
  });

  // ── #13 下标族死角对照钉（终审 I3；用户指南 4.5 末段同步说明）──
  // 裁决 #13 起同基名异指标 aₘ/aₖ/… 只要基名 aₙ 在账本即可解析，但引擎把下标名当不透明符号——除 cauchy 模板里的
  // aₘ 外，条件模板、boundShape 集键、α 比较都不认它。教科书常换指标字母，学生写 ∃ℝ M, ∀ℕ k, aₖ≤M 声明通过、
  // 随后 sup 报 E2 第 1 条且无指标字母提示（BASE 上同一句在声明时即报「未知变量 aₖ」）。方向保守（不误判），
  // 本分支只做文档 + 钉：不放宽后继规则（aₖ₊₁ 仍报未知变量）、不做基名归一（语义层另案）。
  it('㊺ #13 对照：lem B = ∃ℝ M, ∀ℕ k, aₖ≤M（aₖ 按基名 aₙ 放行，声明通过）→ sup(seq aₙ) E2 第 1 条；对照：指标写账本字母 n 即 ok', () => {
    let st = mkLedger({ conditionGroups: [], conclusionGroups: [], allowedTheoremFns: ['sup'] });
    st = applyConstruct(st, { name: 'aₙ', sort: 'Seq', kind: 'new' }).state ?? st;
    st = declText(st, 'B', '∃ℝ M, ∀ℕ k, aₖ≤M');
    st = setColor(st, 'B', 'blue');
    const r = applyTheoremFn(st, noAuditor, 'sup', ['seq aₙ'], 's', ['B']);
    expect(r.ok).toBe(false);
    expect(r.feedback[0]!.code).toBe('E2_PRECONDITION_MISSING');
    expect(r.feedback[0]!.message).toContain('第 1 条');
    // 对照：同一命题把指标写成账本指标字母 n（aₙ）→ 命中——失配只来自指标字母（集键 aₖ ≠ aₙ）
    const ok = applyTheoremFn(seqScenario('sup', ex('M', 'Real', fa('n', 'Nat', le(aₙ, M)))), noAuditor, 'sup', ['seq aₙ'], 's', ['B']);
    expect(ok.ok).toBe(true);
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
  it('㉖ 对照（健全性钉）：cauchy 前提写 abs(aₙ-aₘ)≤ε → 仍 E2 前提侧（模板是 <，不反向放宽成 ≤）', () => {
    // ≤ε 版 Cauchy 是更弱的前提（与 <ε 版等价需 ε/2 推理，不是结构蕴含）——接受它不健全
    let st = mkLedger({ conditionGroups: [], conclusionGroups: [], allowedTheoremFns: ['cauchy'] });
    st = applyConstruct(st, { name: 'aₙ', sort: 'Seq', kind: 'new' }).state ?? st;
    st = applyDecl(st, 'Q', [], ex('a', 'Real', limOf(aₙ, vr('a', 'Real')))).state ?? st;
    st = setColor(st, 'Q', 'green');
    const d = parseDeclStep('lem P = ∀ℝ ε>0, ∃ℕ N, ∀ℕ n, ∀ℕ m, n>N ∩ m>N ⟶ abs(aₙ-aₘ)≤ε', { aₙ: 'Seq' });
    expect(d.ok).toBe(true);
    if (!d.ok) return;
    const decl = applyDecl(st, 'P', d.value.params, d.value.formula);
    expect(decl.ok).toBe(true);
    if (!decl.ok) return;
    const r = applyJudgedFn(decl.state!, noAuditor, 'cauchy', 'Q', 'P', ['aₙ']);
    expect(r.ok).toBe(false);
    expect(r.feedback[0]!.code).toBe('E2_PRECONDITION_MISSING');
    expect(r.feedback[0]!.message).toContain('前提侧');
  });
  it('㉗ 对照：conv_bounded 结论写 m<aₙ ∩ aₙ<M（严格有界）→ 仍 E2 结论侧（判定型结论侧锚定 cp，不放宽）', () => {
    // 定理只给 ≤ 版；「≤有界 ⟹ <有界」要换 M+1，是真实推理，不是学生写下就成立的结论
    let st = mkLedger({ conditionGroups: [], conclusionGroups: [], allowedTheoremFns: ['conv_bounded'] });
    st = applyConstruct(st, { name: 'aₙ', sort: 'Seq', kind: 'new' }).state ?? st;
    st = applyDecl(st, 'Q', [], ex('a', 'Real', limOf(aₙ, vr('a', 'Real')))).state ?? st;
    st = setColor(st, 'Q', 'green');
    st = applyDecl(st, 'P', [], ex('M', 'Real', ex('m', 'Real', fa('n', 'Nat', andS(lt(mB, aₙ), lt(aₙ, M)))))).state ?? st;
    const r = applyJudgedFn(st, noAuditor, 'conv_bounded', 'P', 'Q', ['aₙ']);
    expect(r.ok).toBe(false);
    expect(r.feedback[0]!.code).toBe('E2_PRECONDITION_MISSING');
    expect(r.feedback[0]!.message).toContain('结论侧');
  });
  it('㉛ 判定型前提侧放宽、结论侧不放宽（夹具定理：两侧模板都含 ≤；注册表现有判定型前提模板无 ≤/≥，走不到该分支）', () => {
    // 人造判定型「有界 ⟹ 有上界」：前提模板两个 ≤、结论模板一个 ≤。只在本用例内注入注册表，finally 清除
    const FIX = '__fixture_bounded_above';
    THEOREM_FNS[FIX] = {
      id: FIX, zhName: '夹具：有界⟹有上界', outSort: null,
      argSpecs: [{ label: 'aₙ', sorts: ['Seq'] }],
      judged: {
        premise: (s) => tpl('∃ℝ M, ∃ℝ m, ∀ℕ n, m≤{aₙ} ∩ {aₙ}≤M', s),
        conclusion: (s) => tpl('∃ℝ M, ∀ℕ n, {aₙ}≤M', s),
      },
    };
    try {
      const mk = (lo: typeof le | typeof lt, hi: typeof le | typeof lt, c: typeof le | typeof lt) => {
        let st = mkLedger({ conditionGroups: [], conclusionGroups: [], allowedTheoremFns: [FIX] });
        st = applyConstruct(st, { name: 'aₙ', sort: 'Seq', kind: 'new' }).state ?? st;
        st = applyDecl(st, 'P', [], ex('M', 'Real', ex('m', 'Real', fa('n', 'Nat', andS(lo(mB, aₙ), hi(aₙ, M)))))).state ?? st;
        st = setColor(st, 'P', 'green');
        st = applyDecl(st, 'C', [], ex('M', 'Real', fa('n', 'Nat', c(aₙ, M)))).state ?? st;
        return st;
      };
      // 前提写严格有界 m<aₙ ∩ aₙ<M（更强前提）+ 结论同形 → ok，C 继承绿
      const ok = applyJudgedFn(mk(lt, lt, le), noAuditor, FIX, 'C', 'P', ['aₙ']);
      expect(ok.ok).toBe(true);
      if (ok.ok) expect(ok.state!.props['C']!.color).toBe('green');
      // 前提同形 + 结论写严格 aₙ<M → E2 结论侧
      const bad = applyJudgedFn(mk(le, le, lt), noAuditor, FIX, 'C', 'P', ['aₙ']);
      expect(bad.ok).toBe(false);
      expect(bad.feedback[0]!.code).toBe('E2_PRECONDITION_MISSING');
      expect(bad.feedback[0]!.message).toContain('结论侧');
    } finally {
      delete THEOREM_FNS[FIX];
    }
    expect(THEOREM_FNS[FIX]).toBeUndefined();
  });
  it('㊸ 裁决 #19：conv_bounded 结论两支换序 ∃M,m, ∀n, aₙ≤M ∩ m≤aₙ → 判定 ok、P 继承绿并记边；对照：换序不放宽内容（下界支写成 m<aₙ 的严格形仍 E2 结论侧）', () => {
    // 结论侧锚定 cp、不放宽（㉗）——但 ∩ 交换是真等价，不在「放宽」之列：模板 m≤aₙ ∩ aₙ≤M 与结论
    // aₙ≤M ∩ m≤aₙ 经无序匹配一致
    let st = mkLedger({ conditionGroups: [], conclusionGroups: [], allowedTheoremFns: ['conv_bounded'] });
    st = applyConstruct(st, { name: 'aₙ', sort: 'Seq', kind: 'new' }).state ?? st;
    st = applyDecl(st, 'Q', [], ex('a', 'Real', limOf(vr('aₙ', 'Seq'), vr('a', 'Real')))).state ?? st;
    st = setColor(st, 'Q', 'green');
    st = applyDecl(st, 'P', [], ex('M', 'Real', ex('m', 'Real', fa('n', 'Nat', andS(le(aₙ, M), le(mB, aₙ)))))).state ?? st;
    const r = applyJudgedFn(st, noAuditor, 'conv_bounded', 'P', 'Q', ['aₙ']);
    expect(r.ok).toBe(true);
    expect(r.state!.props['P']!.color).toBe('green');
    expect(r.state!.edges.some((e) => e.premises.includes('Q') && e.conclusion === 'P')).toBe(true);
    // 对照：无序只是置换——aₙ<M ∩ m<aₙ（严格有界换序）仍是 ㉗ 的结论侧失配
    let st2 = mkLedger({ conditionGroups: [], conclusionGroups: [], allowedTheoremFns: ['conv_bounded'] });
    st2 = applyConstruct(st2, { name: 'aₙ', sort: 'Seq', kind: 'new' }).state ?? st2;
    st2 = applyDecl(st2, 'Q', [], ex('a', 'Real', limOf(vr('aₙ', 'Seq'), vr('a', 'Real')))).state ?? st2;
    st2 = setColor(st2, 'Q', 'green');
    st2 = applyDecl(st2, 'P', [], ex('M', 'Real', ex('m', 'Real', fa('n', 'Nat', andS(lt(aₙ, M), lt(mB, aₙ)))))).state ?? st2;
    const r2 = applyJudgedFn(st2, noAuditor, 'conv_bounded', 'P', 'Q', ['aₙ']);
    expect(r2.ok).toBe(false);
    expect(r2.feedback[0]!.message).toContain('结论侧');
  });
});
