// 陈述中文渲染与项 LaTeX 渲染（计划 Task 6）
import type { Sort, Stmt, Term } from './types';

export interface PredMeta {
  zhName: string;
}

// —— 项的中文渲染（用于反馈消息中的行内显示） ——

export function termToZh(t: Term): string {
  switch (t.kind) {
    case 'var':
      return t.name;
    case 'num':
      return t.value;
    case 'const':
      return t.name;
    case 'abs':
      return `|${termToZh(t.inner)}|`;
    case 'binop': {
      const op = t.op === 'plus' ? '+' : t.op === 'minus' ? '−' : t.op === 'times' ? '·' : '/';
      return `(${termToZh(t.left)} ${op} ${termToZh(t.right)})`;
    }
    case 'pow':
      return `${termToZh(t.base)}^${termToZh(t.exp)}`;
    case 'rangeOf':
      return `${termToZh(t.seq)} 的取值集合`;
    case 'interval':
      return `[${termToZh(t.lo)}, ${termToZh(t.hi)}]`;
    case 'apply':
      return `${termToZh(t.f)}(${termToZh(t.arg)})`;
    case 'setComp':
      return `{${t.v.name}:${t.v.sort} | ${stmtToZh(t.body)}}`;
  }
}

const REL_ZH: Record<string, string> = { lt: '<', le: '≤', gt: '>', ge: '≥', eq: '=', ne: '≠' };

function atomToZh(s: { pred: string; args: Term[] }): string {
  const [a, b] = s.args;
  if (REL_ZH[s.pred] !== undefined && a !== undefined && b !== undefined) {
    return `${termToZh(a)} ${REL_ZH[s.pred]!} ${termToZh(b)}`;
  }
  if (s.pred === '属于' && a !== undefined && b !== undefined) {
    return `${termToZh(a)} ∈ ${termToZh(b)}`;
  }
  if (s.pred === '是上界' && a !== undefined && b !== undefined) {
    return `${termToZh(a)} 是 ${termToZh(b)} 的上界`;
  }
  if (s.pred === '为上确界' && a !== undefined && b !== undefined) {
    return `${termToZh(a)} 为 ${termToZh(b)} 的上确界`;
  }
  return `${s.pred}(${s.args.map(termToZh).join(', ')})`;
}

/** 陈述 → 中文可读串。preds 提供谓词注册信息（中文 id 下通常可直接渲染）。 */
export function stmtToZh(s: Stmt, preds: Record<string, PredMeta> = {}): string {
  switch (s.kind) {
    case 'atom': {
      if (preds[s.pred] === undefined && !Object.keys(preds).length) return atomToZh(s);
      return atomToZh(s);
    }
    case 'and':
      return s.parts.map((p) => stmtToZh(p, preds)).join(' 且 ');
    case 'or':
      return s.parts.map((p) => stmtToZh(p, preds)).join(' 或 ');
    case 'implies':
      return `${stmtToZh(s.antecedent, preds)} → ${stmtToZh(s.consequent, preds)}`;
    case 'not':
      return `非(${stmtToZh(s.inner, preds)})`;
    case 'forall':
      return `∀${s.var}:${s.sort}, ${stmtToZh(s.body, preds)}`;
    case 'exists':
      return `∃${s.var}:${s.sort}, ${stmtToZh(s.body, preds)}`;
  }
}

// —— 项的 LaTeX 渲染（KaTeX 输入） ——

const GREEK: Record<string, string> = {
  'α': '\\alpha ', 'β': '\\beta ', 'γ': '\\gamma ', 'δ': '\\delta ',
  'ε': '\\epsilon ', 'ζ': '\\zeta ', 'η': '\\eta ', 'θ': '\\theta ',
  'λ': '\\lambda ', 'μ': '\\mu ', 'ξ': '\\xi ', 'π': '\\pi ',
  'ρ': '\\rho ', 'σ': '\\sigma ', 'τ': '\\tau ', 'φ': '\\phi ',
  'ψ': '\\psi ', 'ω': '\\omega ',
  'Γ': '\\Gamma ', 'Δ': '\\Delta ', 'Θ': '\\Theta ', 'Λ': '\\Lambda ',
  'Σ': '\\Sigma ', 'Φ': '\\Phi ', 'Ψ': '\\Psi ', 'Ω': '\\Omega ',
};

const SUB_TO_LATEX: Record<string, string> = {
  '₀': '0', '₁': '1', '₂': '2', '₃': '3', '₄': '4',
  '₅': '5', '₆': '6', '₇': '7', '₈': '8', '₉': '9',
  '₊': '+', '₋': '-', 'ₙ': 'n', 'ₖ': 'k', 'ₘ': 'm',
};

function latexName(name: string): string {
  let out = '';
  for (const ch of name) {
    if (GREEK[ch] !== undefined) out += GREEK[ch]!;
    else if (SUB_TO_LATEX[ch] !== undefined) out += `_{${SUB_TO_LATEX[ch]!}}`;
    else out += ch;
  }
  return out;
}

export function termToLatex(t: Term): string {
  switch (t.kind) {
    case 'var':
      return latexName(t.name);
    case 'num':
      return t.value;
    case 'const':
      return t.name === 'ℕ' ? '\\mathbb{N}' : latexName(t.name);
    case 'abs':
      return `\\left|${termToLatex(t.inner)}\\right|`;
    case 'binop': {
      const l = termToLatex(t.left);
      const r = termToLatex(t.right);
      if (t.op === 'plus') return `\\left(${l} + ${r}\\right)`;
      if (t.op === 'minus') return `\\left(${l} - ${r}\\right)`;
      if (t.op === 'times') return `${l} \\cdot ${r}`;
      return `${l} / ${r}`;
    }
    case 'pow':
      return `${termToLatex(t.base)}^{${termToLatex(t.exp)}}`;
    case 'rangeOf':
      return `\\text{取值集合}\\left(${termToLatex(t.seq)}\\right)`;
    case 'interval':
      return `\\left[${termToLatex(t.lo)}, ${termToLatex(t.hi)}\\right]`;
    case 'apply':
      return `${termToLatex(t.f)}_{${termToLatex(t.arg)}}`;
    case 'setComp':
      return `\\left\\{ ${latexName(t.v.name)} : ${t.v.sort} \\mid ${stmtToLatex(t.body)} \\right\\}`;
  }
}

const REL_LATEX: Record<string, string> = { lt: '<', le: '\\le', gt: '>', ge: '\\ge', eq: '=', ne: '\\ne' };

export function stmtToLatex(s: Stmt): string {
  switch (s.kind) {
    case 'atom': {
      if (REL_LATEX[s.pred] !== undefined && s.args.length === 2) {
        return `${termToLatex(s.args[0]!)} ${REL_LATEX[s.pred]!} ${termToLatex(s.args[1]!)}`;
      }
      if (s.pred === '属于' && s.args.length === 2) {
        return `${termToLatex(s.args[0]!)} \\in ${termToLatex(s.args[1]!)}`;
      }
      return `\\text{${s.pred}}\\left(${s.args.map(termToLatex).join(', ')}\\right)`;
    }
    case 'and':
      return s.parts.map(stmtToLatex).join(' \\land ');
    case 'or':
      return s.parts.map(stmtToLatex).join(' \\lor ');
    case 'implies':
      return `${stmtToLatex(s.antecedent)} \\Rightarrow ${stmtToLatex(s.consequent)}`;
    case 'not':
      return `\\neg \\left(${stmtToLatex(s.inner)}\\right)`;
    case 'forall':
      return `\\forall ${latexName(s.var)}{:}${sortZh(s.sort)} \\, ${stmtToLatex(s.body)}`;
    case 'exists':
      return `\\exists ${latexName(s.var)}{:}${sortZh(s.sort)} \\, ${stmtToLatex(s.body)}`;
  }
}

function sortZh(sort: Sort): string {
  const map: Record<Sort, string> = {
    Real: '\\mathbb{R}', Nat: '\\mathbb{N}', Seq: '\\text{数列}',
    RSet: '\\text{实数集}', IntSeq: '\\text{闭区间列}', Cover: '\\text{覆盖}',
    // v2 新增 Sort（spec §3.2）：数集沿用 \\mathbb、其余按本表 \\text{中文} 风格
    RealPos: '\\mathbb{R}^{+}', Rat: '\\mathbb{Q}', RatPos: '\\mathbb{Q}^{+}',
    NatPos: '\\mathbb{N}^{+}', Int: '\\mathbb{Z}',
    Intv: '\\text{区间}', IntvOpen: '\\text{开区间}', IntvClosed: '\\text{闭区间}',
    IntvSeq: '\\text{区间列}', IntvSeqOpen: '\\text{开区间列}', IntvSeqClosed: '\\text{闭区间列}',
  };
  return map[sort];
}
