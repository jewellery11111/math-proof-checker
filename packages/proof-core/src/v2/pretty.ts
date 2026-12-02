// v2 命题可读文本（前端右栏/步骤区渲染用；非 LaTeX，纯文本）
import type { Stmt, Term, Sort } from '../types';

const SORT_ZH: Partial<Record<Sort, string>> = {
  Real: 'ℝ', RealPos: 'ℝ⁺', Rat: 'ℚ', RatPos: 'ℚ⁺', Nat: 'ℕ', NatPos: 'ℕ*', Int: 'ℤ',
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
      const dom = SORT_ZH[s.sort] ?? s.sort;
      return `∀${s.var}∈${dom},(${stmtPretty(s.body)})`;
    }
    case 'exists': {
      const dom = SORT_ZH[s.sort] ?? s.sort;
      return `∃${s.var}∈${dom},(${stmtPretty(s.body)})`;
    }
  }
}
