// Task 5：指标区间代数——defs 提取 / subset·in 端点算术 / 域内除法消解
import { describe, it, expect } from 'vitest';
import { extractIntervalDefs, translateAudit } from '../../src/v2/smt-translate';
import type { IntervalDef } from '../../src/v2/smt-translate';
import { vr, num, fa, atom, inA, imp } from '../../src/v2/builders';
import { bin } from '../../src/statement';
import type { Sort, Term } from '../../src/types';

// 区间项：lo=字面量，hi 任意项；clo 缺省（extractIntervalDefs 约定 → closed）
const itv = (lo: Term, hi: Term, clo?: 'open' | 'closed' | 'leftOpen' | 'rightOpen'): Term =>
  ({ kind: 'interval', lo, hi, ...(clo === undefined ? {} : { clo }) });
const rec = (v: Term): Term => bin('div', num('1'), v);   // 1/v

describe('extractIntervalDefs', () => {
  it('从 eq(Iₙ, [0,1/n]) 提取 base/index/lo/hi/clo', () => {
    const eq = atom('eq', vr('Iₙ', 'IntvSeq'), itv(num('0'), rec(vr('n', 'Real')), 'closed'));
    const defs = extractIntervalDefs([eq]);
    expect(defs.length).toBe(1);
    expect(defs[0]!.base).toBe('I');
    expect(defs[0]!.indexName).toBe('ₙ');
    expect(defs[0]!.clo).toBe('closed');
    expect(defs[0]!.hi).toEqual(rec(vr('n', 'Real')));
  });

  it('ASCII 下标 _n 形；clo 缺省 → closed、显式 open 保留', () => {
    const eqOpen = atom('eq', vr('J_n', 'IntvSeq'), itv(num('0'), vr('n', 'Real'), 'open'));
    const eqDefault = atom('eq', vr('K_n', 'IntvSeq'), itv(num('0'), num('1')));
    const defs = extractIntervalDefs([eqOpen, eqDefault]);
    expect(defs.length).toBe(2);
    expect(defs[0]).toMatchObject({ base: 'J', indexName: '_n', clo: 'open' });
    expect(defs[1]).toMatchObject({ base: 'K', indexName: '_n', clo: 'closed' });
  });

  it('嵌套合取可提取；同基名后者覆盖前者（附注）；非指标名（x / 具体下标 I₁）不提取', () => {
    const d1 = atom('eq', vr('Iₙ', 'IntvSeq'), itv(num('0'), num('1')));
    const d2 = atom('eq', vr('Iₙ', 'IntvSeq'), itv(num('0'), vr('n', 'Real'), 'open'));
    const notDef = atom('eq', vr('x', 'Real'), itv(num('0'), num('1')));      // lhs 非指标名
    const concrete = atom('eq', vr('I₁', 'IntvSeq'), itv(num('0'), num('1'))); // 具体下标非指标占位
    const defs = extractIntervalDefs([
      { kind: 'and', parts: [d1, notDef, { kind: 'and', parts: [d2, concrete] }] },
    ]);
    expect(defs.length).toBe(1);
    expect(defs[0]!.clo).toBe('open');               // d2 覆盖 d1
    expect(defs[0]!.hi).toEqual(vr('n', 'Real'));
    expect(defs[0]!.note).toBeDefined();             // 覆盖附注
  });
});

describe('指标区间翻译（走查例 2 的核心查询）', () => {
  it('∀n≥1: Iₙ₊₁⊂Iₙ 译为域内清分母算术 n ≤ n+1（判定可关闭）', () => {
    // 前提：eq(Iₙ, [0, 1/n])（构造语句黄性质，作为 defs 消费、不再断言）；结论：∀n∈ℕ, Iₙ₊₁⊂Iₙ
    const eq = atom('eq', vr('Iₙ', 'IntvSeq'), itv(num('0'), rec(vr('n', 'Real')), 'closed'));
    const concl = fa('n', 'Real', imp(inA(vr('n', 'Real'), vr('ℕ', 'RSet')), atom('subset', vr('Iₙ₊₁', 'IntvSeq'), vr('Iₙ', 'IntvSeq'))));
    const r = translateAudit({ sortEnv: {}, defs: [], context: [eq], premises: [], conclusion: concl });
    expect(r.kind).toBe('ok');                        // refuse 不出现：接口被 Task 5 接管
    if (r.kind !== 'ok') return;
    const a = r.assertions.join('\n');
    const d = r.declarations.join('\n');
    expect(d).toContain('(declare-const n Int)');
    expect(d).toContain('(assert (>= n 1))');         // 域断言在 declarations
    expect(a).toContain('(+ n 1)');
    expect(a).toContain('(<= n (+ n 1))');            // 1/(n+1) ≤ 1/n 域内消解为 n ≤ n+1
    expect(a).not.toContain('(/');                    // 分母已全部消除（线性 Int 判定域内）
    expect(r.assertions.length).toBe(1);              // context 定义原子被 defs 消费，仅剩 ¬结论
  });

  it('subset 端点开闭：A 闭端碰 B 开端 → 严格 <（ₖ 与 ₙ 同作指标占位）', () => {
    const defs: IntervalDef[] = [
      { base: 'I', indexName: 'ₙ', lo: num('0'), hi: rec(vr('n', 'Real')), clo: 'closed' },
      { base: 'J', indexName: 'ₙ', lo: num('0'), hi: num('1'), clo: 'open' },
    ];
    const concl = fa('k', 'Real', imp(inA(vr('k', 'Real'), vr('ℕ', 'RSet')), atom('subset', vr('Iₖ', 'IntvSeq'), vr('Jₖ', 'IntvSeq'))));
    const r = translateAudit({ sortEnv: {}, defs, context: [], premises: [], conclusion: concl });
    expect(r.kind).toBe('ok');
    if (r.kind !== 'ok') return;
    const a = r.assertions.join('\n');
    expect(a).toContain('(< 0 0)');     // lo：A 闭 0 碰 B 开 0 → 严格
    expect(a).toContain('(< 1 k)');     // hi：A 闭 1/k 碰 B 开 1 → 清分母后 1 < k
    expect(r.declarations.join('\n')).toContain('(declare-const k Int)');   // ₖ 用法取当前量词 SMT 名
  });

  it('in(x, Iₙ₊₁)：两端点按各自 clo 夹 x；清分母会造 Int×Real 混合积 → 保留 /（保守）', () => {
    const defs: IntervalDef[] = [
      { base: 'I', indexName: 'ₙ', lo: num('0'), hi: rec(vr('n', 'Real')), clo: 'leftOpen' },
    ];
    const concl = fa('n', 'Real', imp(inA(vr('n', 'Real'), vr('ℕ', 'RSet')), inA(vr('x', 'Real'), vr('Iₙ₊₁', 'IntvSeq'))));
    const r = translateAudit({ sortEnv: { x: 'Real' } as Record<string, Sort>, defs, context: [], premises: [], conclusion: concl });
    expect(r.kind).toBe('ok');
    if (r.kind !== 'ok') return;
    const a = r.assertions.join('\n');
    expect(a).toContain('(< 0 x)');    // lo open → 严格
    expect(a).toContain('(<= x (/ (to_real 1) (to_real (+ n 1))))');   // hi closed；混合积不可消 → 保留 /
  });

  it('嵌套量词下的指标区间 → refuse（保守拒绝，防指标被内层无关绑定静默顶替）', () => {
    const defs: IntervalDef[] = [{ base: 'I', indexName: 'ₙ', lo: num('0'), hi: rec(vr('n', 'Real')), clo: 'closed' }];
    // ∀n∈ℕ. ∀x∈ℝ. subset(Iₙ₊₁, Iₙ)——内层 x 与指标 n 无关，栈顶取 x 会静默误译
    const concl = fa('n', 'Real', imp(inA(vr('n', 'Real'), vr('ℕ', 'RSet')),
      fa('x', 'Real', atom('subset', vr('Iₙ₊₁', 'IntvSeq'), vr('Iₙ', 'IntvSeq')))));
    const r = translateAudit({ sortEnv: {}, defs, context: [], premises: [], conclusion: concl });
    expect(r.kind === 'refuse' && r.reason).toContain('嵌套量词');
  });

  it('量词外引用指标区间 / 未定义基名 → refuse（保守）', () => {
    const defs: IntervalDef[] = [{ base: 'I', indexName: 'ₙ', lo: num('0'), hi: num('1'), clo: 'closed' }];
    const topIn = translateAudit({ sortEnv: { x: 'Real' } as Record<string, Sort>, defs, context: [], premises: [inA(vr('x', 'Real'), vr('Iₙ', 'IntvSeq'))], conclusion: undefined });
    expect(topIn.kind === 'refuse' && topIn.reason).toContain('量词指标');
    const undef = translateAudit({
      sortEnv: {}, defs: [], context: [], premises: [],
      conclusion: fa('n', 'Real', atom('subset', vr('Rₙ', 'IntvSeq'), vr('Iₙ', 'IntvSeq'))),
    });
    expect(undef.kind === 'refuse' && undef.reason).toContain('指标区间未定义');
  });
});

describe('域内除法消解 clearDiv', () => {
  it('正分母交叉相乘：1/m ≤ 1/2 → (≤ 2 m)；1/(m+1) < 1/m → (< m (+ m 1))', () => {
    const env = { m: 'Nat' } as Record<string, Sort>;
    const r = translateAudit({
      sortEnv: env, defs: [], context: [],
      premises: [
        atom('le', rec(vr('m', 'Real')), rec(num('2'))),
        atom('lt', rec(bin('plus', vr('m', 'Real'), num('1'))), rec(vr('m', 'Real'))),
      ],
      conclusion: undefined,
    });
    expect(r.kind).toBe('ok');
    if (r.kind !== 'ok') return;
    const a = r.assertions.join('\n');
    expect(a).toContain('(assert (<= 2 m))');
    expect(a).toContain('(assert (< m (+ m 1)))');
    expect(a).not.toContain('(/');
  });

  it('eq/ne 不消（保守防增根）：1/m = 1/2 保留 /', () => {
    const env = { m: 'Nat' } as Record<string, Sort>;
    const eq = translateAudit({ sortEnv: env, defs: [], context: [], premises: [atom('eq', rec(vr('m', 'Real')), rec(num('2')))], conclusion: undefined });
    expect(eq.kind).toBe('ok');
    if (eq.kind !== 'ok') return;
    expect(eq.assertions.join('\n')).toContain('(/ (to_real 1) (to_real m))');
    const ne = translateAudit({ sortEnv: env, defs: [], context: [], premises: [atom('ne', rec(vr('m', 'Real')), rec(num('2')))], conclusion: undefined });
    expect(ne.kind === 'ok' && ne.assertions.join('\n')).toContain('(/ (to_real 1) (to_real m))');
  });

  it('分母非域正项（Real 变量 / 负字面量）→ 保留 /', () => {
    const env = { s: 'Real' } as Record<string, Sort>;
    const real = translateAudit({ sortEnv: env, defs: [], context: [], premises: [atom('gt', rec(vr('s', 'Real')), num('0'))], conclusion: undefined });
    expect(real.kind).toBe('ok');
    if (real.kind !== 'ok') return;
    expect(real.assertions.join('\n')).toContain('(/ (to_real 1) s)');
    const neg = translateAudit({ sortEnv: env, defs: [], context: [], premises: [atom('gt', rec(num('-1')), num('0'))], conclusion: undefined });
    expect(neg.kind === 'ok' && neg.assertions.join('\n')).toContain('(/ (to_real 1) (to_real -1))');
  });
});
