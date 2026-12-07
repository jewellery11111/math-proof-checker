// 定理函数注册表（spec §3.5/§3.6，笔误修正版）。公式用规范文本模板 + 名词替换构建。
import type { Sort, Stmt } from '../types';
import { parseFormula } from './parse';

export type Subs = Record<string, { text: string; sort: Sort }>;

export interface OutputProp { key: string; formula: Stmt }
export interface BuiltOutputs { varSort: Sort; props: OutputProp[] }

export interface TheoremFnDef {
  id: string;
  zhName: string;
  argSpecs: { label: string; sorts: Sort[] }[];
  outSort: Sort | null;               // null = 判定型
  /**
   * 条件模板组（裁决 #15）：外层 AND＝逐条须成立（第 i 条缺失报「第 i+1 条」）；内层 OR＝同一条件的
   * 多种数学等价写法（B3 数列双形：指标形 / 成员形），任一写法被承载即该条成立。单变体写 `[tpl(…)]`。
   * 前提关对每种写法再做 ≤/≥ 正位置逐原子严格化（B2，audit.ts relaxVariants）。
   */
  conditions?: (subs: Subs) => Stmt[][];
  outputs?: (subs: Subs) => BuiltOutputs;
  judged?: {
    conclusion: (subs: Subs) => Stmt;   // 结论侧模板（⟸ 的左侧 / ⟺ 双向之一）
    premise: (subs: Subs) => Stmt;      // 前提侧模板
    bidirectional?: boolean;
  };
}

/** 尾部下标串（数字/₊/字母，与 parse.ts NAME_CHARS 的下标集一致） */
const SUB_TAIL = /[₀-₉₊ₐ-ₜ]+$/;

/** 模板替换：把 {名} 直接文本替换为 arg 的 termKey 文本后解析 */
export function tpl(text: string, subs: Subs): Stmt {
  let s = text;
  const env: Record<string, Sort> = {};
  for (const [k, v] of Object.entries(subs)) {
    s = s.split(`{${k}}`).join(v.text);
    env[v.text] = v.sort;           // 替换后的名可解析
    env[k] = v.sort;                // 模板残留名兜底可解析
  }
  // 未提供 argSpec 的下标族残留（cauchy 前提的 {aₘ} 在用）：按 seq 下标约定（aₘ 与 aₙ 同族
  // 通项、指标不同），去尾下标补 ₙ 命中某 argSpec 时，保留字面名并授予基名排序让解析放行；
  // 命不中的残留照旧原样交给解析器报错
  for (const m of [...s.matchAll(/\{([^{}]+)\}/g)]) {
    const name = m[1]!;
    const hit = subs[name.replace(SUB_TAIL, '') + 'ₙ'];
    if (hit !== undefined) {
      s = s.split(`{${name}}`).join(name);
      env[name] = hit.sort;
    }
  }
  const r = parseFormula(s, env);
  if (!r.ok) throw new Error(`定理命题模板解析失败：${s}：${r.reason}`);
  return r.value.formula;
}

export function buildConditions(def: TheoremFnDef, subs: Subs): Stmt[][] {
  return def.conditions === undefined ? [] : def.conditions(subs);
}
export function buildOutputs(def: TheoremFnDef, subs: Subs, outName: string): BuiltOutputs {
  if (def.outputs === undefined) throw new Error(`${def.id} 不是函数型定理`);
  // 输出变量在模板里统一写 {out}
  return def.outputs({ ...subs, out: { text: outName, sort: def.outSort ?? 'Real' } });
}

const SET_SORTS: Sort[] = ['RSet', 'Seq', 'IntSeq', 'IntvSeq', 'IntvSeqOpen', 'IntvSeqClosed'];

// 确界原理的**条件模板与输出模板**均按参数排序二分：数列参数走**指标形式**（条件 ∀ℕ n, aₙ≤M；
// 输出 ∀ℕ n, aₙ≤s / ∀ℝ b>0, ∃ℕ n, aₙ>s-b，学生自然语言写法），集合参数保持**成员形式**
// （∀t, t∈A ⟶ t≤M / t≤s）。条件二分：2026-12-03 裁决 #10；输出二分：裁决 #14——推翻 #10 原注
// 「输出命题不二分」：其顾虑是 sup_least 背景规则的 boundShape 只认成员形状，现 boundShape 已认指标形
// （audit.ts：集键取序列项 aₙ 本身，成员形/指标形上界命题可交叉配对），「s≤任一上界」下游不断链。
// 数列参数的**条件①自裁决 #15 起双形**（B3）：[指标形, 成员形]——项集 {aₙ} 与指标语义等价，成员形式
// 上界 `∃M, ∀t, t∈aₙ ⟶ t≤M` 不再被前提关拒收（推翻 #10「成员形式不再匹配」的留白）；它只为不卡学生，
// 数列场景的下游几乎不可用（推不出 aₙ≤M），输出仍是指标形式。
// 区间列参数（IntSeq 族）仍走集合分支。其余数列定理（mono_bounded/wei/conv_bounded）条件本就是指标形式。
const isSeqArg = (s: Subs): boolean => s.A?.sort === 'Seq';

export const THEOREM_FNS: Record<string, TheoremFnDef> = {
  sup: {
    id: 'sup', zhName: '确界原理（上）', outSort: 'Real',
    argSpecs: [{ label: 'A', sorts: SET_SORTS }],
    conditions: (s) => [
      isSeqArg(s)
        ? [
          tpl('∃ℝ M, ∀ℕ n, {A}≤M', s),             // 有上界（5.1.1，数列指标形式，裁决 #10）
          tpl('∃ℝ M, ∀ℝ t, t∈{A} ⟶ t≤M', s),      // 有上界（数列成员形式，裁决 #15 双形 B3）
        ]
        : [tpl('∃ℝ M, ∀ℝ t, t∈{A} ⟶ t≤M', s)],    // 有上界（5.1.1，集合成员形式，单变体）
      [tpl('∃ℝ t, t∈{A}', s)],                     // 非空（第三轮裁决 #4；数列默认满足=裁决 #9）
    ],
    outputs: (s) => ({
      varSort: 'Real',
      props: isSeqArg(s)
        ? [
          { key: 'p', formula: tpl('∀ℕ n, {A}≤{out}', s) },              // 上界（数列指标形式，裁决 #14）
          { key: 'r', formula: tpl('∀ℝ b>0, ∃ℕ n, {A}>{out}-b', s) },    // 逼近（数列指标形式，裁决 #14）
        ]
        : [
          { key: 'p', formula: tpl('∀ℝ t, t∈{A} ⟶ t≤{out}', s) },
          { key: 'r', formula: tpl('∀ℝ b>0, ∃ℝ t, t∈{A} ∩ t>{out}-b', s) },
        ],
    }),
  },
  inf: {
    id: 'inf', zhName: '确界原理（下）', outSort: 'Real',
    argSpecs: [{ label: 'A', sorts: SET_SORTS }],
    conditions: (s) => [
      isSeqArg(s)
        ? [
          tpl('∃ℝ M, ∀ℕ n, {A}≥M', s),
          tpl('∃ℝ M, ∀ℝ t, t∈{A} ⟶ t≥M', s),      // 成员形式（裁决 #15 双形 B3，sup 对偶）
        ]
        : [tpl('∃ℝ M, ∀ℝ t, t∈{A} ⟶ t≥M', s)],
      [tpl('∃ℝ t, t∈{A}', s)],
    ],
    outputs: (s) => ({
      varSort: 'Real',
      props: isSeqArg(s)
        ? [
          { key: 'p', formula: tpl('∀ℕ n, {A}≥{out}', s) },              // 下界（数列指标形式，裁决 #14）
          { key: 'r', formula: tpl('∀ℝ b>0, ∃ℕ n, {A}<{out}+b', s) },    // 逼近（数列指标形式，裁决 #14）
        ]
        : [
          { key: 'p', formula: tpl('∀ℝ t, t∈{A} ⟶ t≥{out}', s) },
          { key: 'r', formula: tpl('∀ℝ b>0, ∃ℝ t, t∈{A} ∩ t<{out}+b', s) },
        ],
    }),
  },
  fmin: {
    id: 'fmin', zhName: '最小元定理', outSort: 'Nat',
    argSpecs: [{ label: 'A', sorts: ['RSet'] }],
    conditions: (s) => [[tpl('{A}⊂ℕ', s)], [tpl('∃ℝ t, t∈{A}', s)]],
    outputs: (s) => ({
      varSort: 'Nat',
      props: [
        { key: 'in', formula: tpl('{out}∈{A}', s) },
        { key: 'least', formula: tpl('∀ℝ x, x∈{A} ⟶ {out}≤x', s) },
      ],
    }),
  },
  arc: {
    id: 'arc', zhName: 'Archimedes性质', outSort: 'Nat',
    argSpecs: [{ label: 'a', sorts: ['RealPos', 'Real'] }, { label: 'M', sorts: ['RealPos', 'Real'] }],
    outputs: (s) => ({
      varSort: 'Nat',
      props: [{ key: 'r', formula: tpl('{a}*{out}>{M}', s) }],
    }),
  },
  mono_bounded: {
    id: 'mono_bounded', zhName: '单调有界定理', outSort: 'Real',
    argSpecs: [{ label: 'aₙ', sorts: ['Seq'] }],
    // 简报笔误订正：后继名 aₙ₊₁ 写纯文本（原 {aₙ₊₁} 无对应 argSpec，tpl 残留 `{aₙ₊₁}` 字面量必解析失败）；
    // parse.ts 后继下标约定按基名 aₙ 取排序放行（Task 3 注释明确「Task 11 模板在用」）
    conditions: (s) => [
      [tpl('∃ℝ M, ∀ℕ n, {aₙ}≤M', s)],
      [tpl('∀ℕ n, {aₙ}≤aₙ₊₁', s)],
    ],
    outputs: (s) => ({
      varSort: 'Real',
      props: [{ key: 'r', formula: tpl('lim({aₙ})={out}', s) }],
    }),
  },
  nested_limit: {
    id: 'nested_limit', zhName: '闭区间套定理', outSort: 'Real',
    argSpecs: [{ label: 'Iₙ', sorts: ['IntvSeq', 'IntvSeqOpen', 'IntvSeqClosed'] }],
    // 简报笔误订正：同 mono_bounded，后继名 Iₙ₊₁ 写纯文本（原 {Iₙ₊₁} 无对应 argSpec）
    conditions: (s) => [[tpl('∀ℕ n, Iₙ₊₁⊂{Iₙ}', s)]],
    outputs: (s) => ({
      varSort: 'Real',
      props: [{ key: 'r', formula: tpl('∀ℕ n, {out}∈{Iₙ}', s) }],
    }),
  },
  conv_bounded: {
    id: 'conv_bounded', zhName: '收敛数列有界', outSort: null,
    argSpecs: [{ label: 'aₙ', sorts: ['Seq'] }],
    judged: {
      conclusion: (s) => tpl('∃ℝ M, ∃ℝ m, ∀ℕ n, m≤{aₙ} ∩ {aₙ}≤M', s),
      // 简报笔误订正：a 是本模板 ∃ℝ a 自绑定的量词变量，写纯文本（原 {a} 无对应 argSpec，
      // 且若传入 'a' 参数会与量词重名检查冲突；同模板 conclusion 的 M/m 均为纯文本，可互证）
      premise: (s) => tpl('∃ℝ a, lim({aₙ})=a', s),
    },
  },
  wei: {
    id: 'wei', zhName: 'Weierstrass定理', outSort: 'Seq',
    argSpecs: [{ label: 'aₙ', sorts: ['Seq'] }],
    // 两个 ≤ 都在正位置（量词体、∩ 各支）：前提关逐原子生成 4 个变体（裁决 #15 B2）——
    // 全严格 m<aₙ ∩ aₙ<M 与混合形 m<aₙ ∩ aₙ≤M / m≤aₙ ∩ aₙ<M 都是更强前提，均被接受
    conditions: (s) => [[tpl('∃ℝ M, ∃ℝ m, ∀ℕ n, m≤{aₙ} ∩ {aₙ}≤M', s)]],
    outputs: (s) => ({
      varSort: 'Seq',
      props: [{ key: 'r', formula: tpl('∃ℝ L, lim({out})=L', s) }],
    }),
  },
  comp: {
    id: 'comp', zhName: '实数完备性定理', outSort: 'Real',
    argSpecs: [{ label: 'A', sorts: ['RSet'] }, { label: 'B', sorts: ['RSet'] }],
    conditions: (s) => [
      [tpl('∀ℝ x, ∀ℝ y, x∈{A} ∩ y∈{B} ⟶ x≤y', s)],
      [tpl('∃ℝ x, x∈{A}', s)],
      [tpl('∃ℝ y, y∈{B}', s)],
    ],
    outputs: (s) => ({
      varSort: 'Real',
      props: [{ key: 'r', formula: tpl('∀ℝ x, ∀ℝ y, x∈{A} ∩ y∈{B} ⟶ x≤{out} ∩ {out}≤y', s) }],
    }),
  },
  select: {
    id: 'select', zhName: '选择公理', outSort: 'Real',
    argSpecs: [{ label: 'I', sorts: ['RSet', 'Intv', 'IntvOpen', 'IntvClosed'] }],
    conditions: (s) => [[tpl('card({I})>0', s)]],       // 5.1.3 条件；card 走注意语句黄通道声明
    outputs: (s) => ({ varSort: 'Real', props: [{ key: 'r', formula: tpl('{out}∈{I}', s) }] }),
  },
  // 族并 ∪ₙ₌₁^N 的语法增强推迟到 UI 计划；5.1.11 以谓词 covered（有限子覆盖）/coveredAll（无穷覆盖）承载
  finite_cover: {
    id: 'finite_cover', zhName: '有限覆盖定理', outSort: null,
    argSpecs: [{ label: 'I', sorts: ['Intv', 'IntvClosed'] }, { label: 'Iₙ', sorts: ['IntvSeqOpen', 'IntvSeq'] }],
    judged: {
      conclusion: (s) => tpl('covered({I},{Iₙ})', s),
      premise: (s) => tpl('coveredAll({I},{Iₙ})', s),
    },
  },
  cauchy: {
    id: 'cauchy', zhName: 'Cauchy收敛准则', outSort: null,
    argSpecs: [{ label: 'aₙ', sorts: ['Seq'] }],
    judged: {
      // {aₘ} 无对应 argSpec（指标 m 由 ∀ℕ m 绑定的通项名）——tpl 的下标族残留规则按基名 aₙ
      // 授序放行（本文件 tpl 内注释）
      premise: (s) => tpl('∀ℝ ε>0, ∃ℕ N, ∀ℕ n, ∀ℕ m, n>N ∩ m>N ⟶ abs({aₙ}-{aₘ})<ε', s),
      conclusion: (s) => tpl('∃ℝ a, lim({aₙ})=a', s),
      bidirectional: true,
    },
  },
};

export const THEOREM_ZH: Record<string, string> = Object.fromEntries(
  Object.values(THEOREM_FNS).map((d) => [d.zhName, d.id]),
);
