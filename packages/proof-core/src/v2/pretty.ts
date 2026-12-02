// v2 命题可读文本（前端右栏/步骤区渲染用；非 LaTeX，纯文本）
import type { Stmt, Term, Sort } from '../types';

// Sort 中文名表（终审 M4 单一出处：原 core 只列 7 个数值域、LeftPanel 自持全表含 Seq/Intv 族，
// 两份已漂移。现归一为此处全表并导出——量词域渲染与左栏变量列表同源，右栏公式的
// Seq/Intv 族量词域随之获得中文。全 Record 对 Sort 联合穷尽：将来加 Sort 编译期即逼着补中文）
export const SORT_ZH: Record<Sort, string> = {
  Real: 'ℝ', RealPos: 'ℝ⁺', Rat: 'ℚ', RatPos: 'ℚ⁺', Nat: 'ℕ', NatPos: 'ℕ*', Int: 'ℤ',
  Seq: '数列', RSet: '实数集', IntSeq: '闭区间列', Cover: '覆盖',
  Intv: '区间', IntvOpen: '开区间', IntvClosed: '闭区间',
  IntvSeq: '区间列', IntvSeqOpen: '开区间列', IntvSeqClosed: '闭区间列',
};

export function termPretty(t: Term): string {
  switch (t.kind) {
    case 'var': return t.name;
    case 'num': return t.value;
    case 'const': return t.name;
    case 'abs': return `|${termPretty(t.inner)}|`;
    case 'binop': {
      const sym = { plus: '+', minus: '-', times: '·', div: '/' }[t.op];
      return `(${termPretty(t.left)}${sym}${termPretty(t.right)})`;
    }
    case 'pow': return `${termPretty(t.base)}^${termPretty(t.exp)}`;
    case 'rangeOf': return `rng(${termPretty(t.seq)})`;
    case 'interval': {
      const l = t.clo === 'open' || t.clo === 'leftOpen' ? '(' : '[';
      const r = t.clo === 'open' || t.clo === 'rightOpen' ? ')' : ']';
      return `${l}${termPretty(t.lo)},${termPretty(t.hi)}${r}`;
    }
    case 'apply': return `${termPretty(t.f)}(${termPretty(t.arg)})`;
    case 'setComp': return `{${t.v.name} | ${stmtPretty(t.body)}}`;
  }
}

export function stmtPretty(s: Stmt): string {
  switch (s.kind) {
    case 'atom': {
      if (s.pred === 'in') return `${termPretty(s.args[0]!)}∈${termPretty(s.args[1]!)}`;
      if (s.pred === 'subset') return `${termPretty(s.args[0]!)}⊂${termPretty(s.args[1]!)}`;
      const sym: Record<string, string> = { lt: '<', le: '≤', gt: '>', ge: '≥', eq: '=', ne: '≠' };
      if (sym[s.pred] !== undefined) {
        // 关系读法取紧凑形（x>0，无空格）——与简报测试断言「∀n∈ℕ,(n>0)」一致，
        // 简报实现里的空格 join 是其自身笔误
        return s.args.map(termPretty).join(sym[s.pred]);
      }
      return `${s.pred}(${s.args.map(termPretty).join(', ')})`;
    }
    case 'and': return s.parts.map(stmtPretty).join(' ∩ ');
    case 'or': return s.parts.map(stmtPretty).join(' ∪ ');
    case 'implies': return `${stmtPretty(s.antecedent)} ⟶ ${stmtPretty(s.consequent)}`;
    case 'not': return `¬(${stmtPretty(s.inner)})`;
    case 'forall': {
      // 全表 Record 穷尽 Sort，无需 fallback（新 Sort 未补中文会直接编译错）
      const dom = SORT_ZH[s.sort];
      return `∀${s.var}∈${dom},(${stmtPretty(s.body)})`;
    }
    case 'exists': {
      const dom = SORT_ZH[s.sort];
      return `∃${s.var}∈${dom},(${stmtPretty(s.body)})`;
    }
  }
}
