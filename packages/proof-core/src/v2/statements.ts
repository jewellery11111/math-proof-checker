// v2 句式规范文本 → 结构化步骤片段（spec §3.4）。UI 表单最终也生成这些文本。
import type { Sort, Stmt, Term } from '../types';
import type { ParamDecl } from './types';
import { parseFormula, parseTerm, SORT_WORDS, type Parsed } from './parse';

const bad = <T>(reason: string): Parsed<T> => ({ ok: false, reason });
const SORT_KEYS = Object.keys(SORT_WORDS).sort((a, b) => b.length - a.length);

/** seq/ints 族排序：尾项里允许裸指标 n（约定下标，不是账本变量） */
const SEQ_FAMILY: ReadonlySet<string> = new Set(['Seq', 'IntSeq', 'IntvSeq', 'IntvSeqOpen', 'IntvSeqClosed']);

function splitTop(text: string, sep: string): string[] | null {
  // 按顶层（非括号内）分隔符切
  const out: string[] = []; let depth = 0; let cur = '';
  for (const ch of text) {
    if (ch === '(' || ch === '【') depth++;
    if (ch === ')' || ch === '】') depth--;
    if (ch === sep && depth === 0) { out.push(cur); cur = ''; } else cur += ch;
  }
  out.push(cur);
  return out;
}

/** 识别 `set ℕ` / `seq *aₙ` / `ℝ x` 等定理函数参数，返回去掉类型词后的项文本与排序 */
export function parseFnArg(text: string, env: Record<string, Sort>): Parsed<{ sort?: Sort; termText: string }> {
  const t = text.trim();
  for (const w of SORT_KEYS) {
    if (t.startsWith(w)) {
      const rest = t.slice(w.length).trim();
      const starred = rest.startsWith('*');
      return { ok: true, value: { sort: SORT_WORDS[w]!, termText: starred ? rest.slice(1) : rest } };
    }
  }
  return { ok: true, value: { termText: t } };
}

function paren(text: string): string | null {
  const m = /^[（(]([^）)]+)[）)]$/.exec(text.trim());
  return m === null ? null : m[1]!.trim();
}

export function parseDeclStep(text: string, env: Record<string, Sort> = {}): Parsed<{ name: string; params: ParamDecl[]; formula: Stmt }> {
  const m = /^lem\s+([^=：:\s]+)\s*=\s*(.+)$/.exec(text.trim());
  if (m === null) return bad('命题语句形如：lem 名 = (声明组) 公式');
  const f = parseFormula(m[2]!, env);
  if (!f.ok) return f;
  return { ok: true, value: { name: m[1]!, params: f.value.params, formula: f.value.formula } };
}

// 控制器裁决：加 env 参数（默认 {}）——头部类型词解析后，若排序属 seq/ints 族则向 env 注入
// `n:'Nat'` 再解析尾项（`ints Iₙ=[0,1/n]` 的 n 是约定下标，不是账本变量，故只影响尾项解析）
export function parseConstructStep(text: string, env: Record<string, Sort> = {}): Parsed<{ decl: ParamDecl; init?: Term; cond?: Term }> {
  const t = text.trim();
  const eq = t.indexOf('=');
  const isIn = /[∈]/.test(t) && eq === -1;
  const head = eq >= 0 ? t.slice(0, eq) : isIn ? t.slice(0, t.indexOf('∈')) : t;
  const tail = eq >= 0 ? t.slice(eq + 1) : isIn ? t.slice(t.indexOf('∈') + 1) : undefined;
  // head：类型词 + *? + 名
  let sort: Sort | null = null; let rest = head.trim();
  for (const w of SORT_KEYS) {
    if (rest.startsWith(w)) { sort = SORT_WORDS[w]!; rest = rest.slice(w.length).trim(); break; }
  }
  if (sort === null) return bad(`构造语句需以类型词开头（${SORT_KEYS.join(' ')}）`);
  const starred = rest.startsWith('*');
  if (starred) rest = rest.slice(1).trim();
  const name = rest;
  if (name === '') return bad('构造语句缺变量名');
  if (env[name] !== undefined) return bad(`变量「${name}」已存在`);
  const decl: ParamDecl = { name, sort, kind: 'new' };
  if (tail === undefined) return { ok: true, value: { decl } };
  const tailEnv: Record<string, Sort> = { ...env };
  if (SEQ_FAMILY.has(sort)) tailEnv.n = 'Nat';
  const pv = parseTerm(tail.trim(), tailEnv);
  if (!pv.ok) return pv;
  if (eq >= 0) return { ok: true, value: { decl, init: pv.value } };
  return { ok: true, value: { decl, cond: pv.value } };
}

export function parseJudgeStep(text: string): Parsed<{ premises: string[]; conclusion: string }> {
  const m = /^(.+)(⟹|=>)(.+)$/.exec(text.replace(/\s/g, ''));
  if (m === null) return bad('判断语句形如：(P)∩(Q)⟹(R)');
  const leftParts = splitTop(m[1]!, '∩')!.map((s) => paren(s)).filter((s): s is string => s !== null);
  if (leftParts.length === 0 || splitTop(m[1]!, '∩')!.some((s) => paren(s) === null)) return bad('判断语句前提须为括号包裹的命题名');
  const conc = paren(m[3]!);
  if (conc === null) return bad('判断语句结论须为括号包裹的命题名');
  return { ok: true, value: { premises: leftParts, conclusion: conc } };
}

export function parseTranslateStep(text: string): Parsed<{ conclusion: string }> {
  const m = /^依题意[:：]\s*[^A-Za-z]*[\(（]([^）)]+)[）)]$/.exec(text.trim());
  if (m === null) return bad('直译形如：依题意：(T)');
  return { ok: true, value: { conclusion: m[1]! } };
}

export function parseRefuteStep(text: string, env: Record<string, Sort> = {}): Parsed<{ target: string; negate: string; inlineDecl?: string }> {
  const m = /^反证[:：]\s*假设[\(（]([^）)]+)[）)]不成立，即\s*(.+)$/.exec(text.trim());
  if (m === null) return bad('反证形如：反证：假设(T)不成立，即(S) 或 即 lem S = …');
  const rest = m[2]!.trim();
  if (rest.startsWith('lem')) {
    const d = parseDeclStep(rest, env);
    if (!d.ok) return d;
    return { ok: true, value: { target: m[1]!, negate: d.value.name, inlineDecl: rest } };
  }
  const p = paren(rest);
  if (p === null) return bad('反证的 p 空位须为命题名或内联 lem 声明');
  return { ok: true, value: { target: m[1]!, negate: p } };
}

export function parseContradictionStep(text: string): Parsed<{ left: string; right: string; qed: string }> {
  // 简报笔误订正：结尾「成立」须可选——简报测试文本「…故(T)」无「成立」，而 Task 14 分发用「…故(qed)成立」
  const m = /^[\(（]([^）)]+)[）)]与[\(（]([^）)]+)[）)]矛盾\s*[,，]\s*故[\(（]([^）)]+)[）)](?:成立)?$/.exec(text.trim().replace(/\s/g, ' '));
  if (m === null) return bad('矛盾语句形如：(P)与(Q)矛盾，故(A)成立');
  return { ok: true, value: { left: m[1]!, right: m[2]!, qed: m[3]! } };
}

export function parseNoticeStep(text: string): Parsed<{ prop: string }> {
  const p = paren(text.trim().replace(/^注意到/, ''));
  if (p === null) return bad('注意语句形如：注意到(N1)');
  return { ok: true, value: { prop: p } };
}

export function parseTheoremFnStep(text: string): Parsed<{ fnZh: string; args: string[]; outVar?: string; premises: string[]; conclusion?: string }> {
  const t = text.trim();
  // 判定型：名称：(P)⟸(Q) 或 (P)⟸(Q) 前置名称；双向含 ⟺
  const jm = /^(?:([^:：]+)[:：]\s*)?[\(（]([^）)]+)[）)](⟸|⟺|⇐|⇔)[\(（]([^）)]+)[）)]$/.exec(t);
  if (jm !== null) {
    if (jm[1] === undefined) return bad('判定型定理须带定理名前缀，如：收敛数列有界：(P)⟸(Q)');
    const conclFirst = jm[3] === '⟸' || jm[3] === '⇐';
    // 简报笔误订正：jm[2]/jm[4] 是括号内内容（正则已剥壳），再过 paren() 恒得 null
    const a = (conclFirst ? jm[2]! : jm[4]!).trim();
    const b = (conclFirst ? jm[4]! : jm[2]!).trim();
    return { ok: true, value: { fnZh: jm[1]!.trim(), args: [], conclusion: a, premises: [b] } };
  }
  // 函数型：ℝ s=名(参数→条件命题)
  const fm = /^(?:[^\s=]+)?\s*([^\s=]+)=([^\(（]+)[\(（](.+?)→([^）)]+)[）)]$/.exec(t);
  if (fm === null) return bad('定理函数形如：ℝ s=sup(set ℕ→U)');
  const args = splitTop(fm[3]!, ',')!.map((s) => s.trim()).filter((s) => s !== '');
  // 简报笔误订正：捕获组 [^\s=]+ 不含空白，原 `replace(/^[^\s]+\s*/, '')` 恒清空输出变量名
  return { ok: true, value: { fnZh: fm[2]!.trim(), args, outVar: fm[1]!.trim(), premises: [fm[4]!.trim()] } };
}
