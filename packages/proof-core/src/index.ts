export * from './types';
export * from './statement';
export * from './expr';
export * from './matcher';
export * from './state';
export * from './feedback';
export * from './render';
export * from './engine';
export * from './templates/structural';
export * from './templates/reasoning';
export * from './templates/contradiction';
export * from './templates/cases';
export * from './templates/cite';
export * from './templates/concepts';
// 显式消歧（TS2308）：v2/parse 也导出 parseTerm（返回 Parsed<Term> 的 v2 解析器），
// 与 v1 expr.parseTerm（直接返回 Term）经两路 star 导出同名——按 ESM 语义会被整体剔除。
// 显式指向 v1 版保持包级 parseTerm 行为不变；v2 解析器从 'v2/parse' 深路径使用
export { parseTerm } from './expr';
export * from './v2';
