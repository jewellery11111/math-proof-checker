import { describe, it, expect } from 'vitest';
import { gt, vr, num, eqS } from '../../src/statement';
// 简报笔误订正：inA 在 v2/builders（v2 新增内建 ∈），statement.ts 不导出——与 audit.test.ts 同一来源
import { inA } from '../../src/v2/builders';
import { mkLedger } from './helpers';
import { applyDecl, applyConstruct } from '../../src/v2/decl';
import { openBranch, abortBranch } from '../../src/v2/ledger';

describe('applyDecl', () => {
  it('声明灰命题入账', () => {
    const r = applyDecl(mkLedger(), 'T', [], gt(vr('x', 'Real'), num('0')));
    expect(r.ok).toBe(true);
    expect(r.state!.props['T']!.color).toBe('gray');
  });
  it('命题名重复 → E1_DUP_PROP', () => {
    let st = mkLedger();
    st = applyDecl(st, 'T', [], gt(vr('x', 'Real'), num('0'))).state ?? st;
    const r = applyDecl(st, 'T', [], gt(vr('y', 'Real'), num('0')));
    expect(r.ok).toBe(false);
    expect(r.feedback[0]!.code).toBe('E1_DUP_PROP');
  });
  it('形参与现有变量重名 → E1_DUP_VAR（Review Focus #2）', () => {
    // 简报笔误订正：简报里 T 以 params:[] 声明，账本中并无变量 x，形参捕获检查
    // （与 Task 3 typedDecl 同规则：形参对 env 重名才报 E1_DUP_VAR）无从触发。
    // 让 T 先以 new 参数引入 x（与下一例 x0 的写法一致），钉住 applyDecl 层的复检。
    let st = mkLedger();
    st = applyDecl(st, 'T', [{ name: 'x', sort: 'Real', kind: 'new' }], gt(vr('x', 'Real'), num('0'))).state ?? st;
    const r = applyDecl(st, 'P', [{ name: 'x', sort: 'Real', kind: 'formal' }], gt(vr('x', 'Real'), num('0')));
    expect(r.ok).toBe(false);
    expect(r.feedback[0]!.code).toBe('E1_DUP_VAR');
  });
  it('ref 引用未激活变量 → E1_VAR_INACTIVE（Review Focus #3 的入口）', () => {
    let st = mkLedger();
    st = applyDecl(st, 'T', [{ name: 'x0', sort: 'Real', kind: 'new' }], gt(vr('x0', 'Real'), num('0'))).state ?? st;
    const r = applyDecl(st, 'P', [{ name: 'x0', sort: 'Real', kind: 'ref' }], gt(vr('x0', 'Real'), num('0')));
    expect(r.ok).toBe(false);
    expect(r.feedback[0]!.code).toBe('E1_VAR_INACTIVE');
  });
});

describe('applyConstruct', () => {
  it('裸声明：变量立即激活', () => {
    const r = applyConstruct(mkLedger(), { name: 'A', sort: 'RSet', kind: 'new' });
    expect(r.ok).toBe(true);
    expect(r.state!.vars['A']!.active).toBe(true);
  });
  it('初始化 → eq 性质命题（黄，owner 变量）', () => {
    const st = mkLedger();
    const r = applyConstruct(st, { name: 'Iₙ', sort: 'IntvSeq', kind: 'new' }, { kind: 'interval', lo: num('0'), hi: { kind: 'binop', op: 'div', left: num('1'), right: vr('n', 'Nat') }, clo: 'closed' });
    expect(r.ok).toBe(true);
    const pid = r.state!.vars['Iₙ']!.props[0]!;
    expect(r.state!.props[pid]!.color).toBe('yellow');
    expect(r.state!.props[pid]!.formula.kind).toBe('atom');
  });
  it('条件 → in 性质命题（黄）', () => {
    const r = applyConstruct(mkLedger(), { name: 'a', sort: 'RealPos', kind: 'new' }, undefined, { kind: 'interval', lo: num('0'), hi: num('1'), clo: 'open' });
    expect(r.ok).toBe(true);
    const pid = r.state!.vars['a']!.props[0]!;
    expect(r.state!.props[pid]!.formula).toEqual(inA(vr('a', 'RealPos'), { kind: 'interval', lo: num('0'), hi: num('1'), clo: 'open' }));
  });
});

describe('分枝内声明的回滚', () => {
  it('分枝内声明的命题与新建变量随 close/abort 消失', () => {
    let st = mkLedger();
    st = applyDecl(st, 'T', [], gt(vr('x', 'Real'), num('0'))).state ?? st;
    st = openBranch(st, 'T');
    st = applyDecl(st, 'S', [{ name: 'x0', sort: 'Real', kind: 'new' }], gt(vr('x0', 'Real'), num('0'))).state ?? st;
    st = abortBranch(st);
    expect(st.props['S']).toBeUndefined();
    expect(st.vars['x0']).toBeUndefined();
  });
});
