// v2 中栏表单（计划 ③b Task 3 / Review Focus #2）：九句式分发 + StepDraft 产出 + draftToStep 组装
// 前端零判定逻辑：本地只做必填校验与文本组装，一切成败以服务器 feedback 为准（spec §9）
import { useEffect, useState } from 'react';
import type { LedgerStep } from '@proof/core';
import { SORT_WORDS } from '@proof/core';

export type StepDraft =
  | { kind: 'decl'; name: string; decls: string; formula: string }
  | { kind: 'construct'; typeWord: string; name: string; init?: string; cond?: string }
  | { kind: 'judge'; premises: string[]; conclusion: string }
  | { kind: 'translate'; conclusion: string }
  | { kind: 'refute'; target: string; negate: string; inlineDecl?: string }
  | { kind: 'contradiction'; left: string; right: string; qed: string }
  | { kind: 'notice'; prop: string }
  // 定理函数 premises 升级为数组（终审 Important #1）：sup/inf/mono_bounded 等函数型定理的
  // 条件模板需 ≥2 条前提，单选 premiseId 使 3 道占位题中 2 道无法经 UI 走完；
  // 引擎 LedgerStep 本就消费 premises 数组（engine.ts 函数型分发取 outVar+premises），只差前端接口
  | { kind: 'theoremFn'; fn: string; args: string; outVar?: string; premises: string[]; conclusionId?: string }
  | { kind: 'qed' } | { kind: 'abortRefutation' };

// 下拉九项 = 九种语句的表单句式（kind ↔ 简报 StepDraft 集合一一对应）；
// 「放弃反证」是分枝期中栏按钮而非句式（spec §9），不在下拉里，由 branchOpen 控制显隐
type SentenceKind = Exclude<StepDraft['kind'], 'abortRefutation'>;
const SENTENCES: Array<{ label: string; kind: SentenceKind }> = [
  { label: '命题声明', kind: 'decl' },
  { label: '构造', kind: 'construct' },
  { label: '判断', kind: 'judge' },
  { label: '翻译-直译', kind: 'translate' },
  { label: '翻译-反证', kind: 'refute' },
  { label: '矛盾', kind: 'contradiction' },
  { label: '注意', kind: 'notice' },
  { label: '定理函数', kind: 'theoremFn' },
  { label: '证毕', kind: 'qed' },
];

// 构造语句类型词下拉：直接取解析器 SORT_WORDS 的键，避免两份清单漂移；
// 同排序的别名（ℝ⁺/ℝ+ 等）只留先出现的规范写法，供学生选的不重复
const TYPE_WORDS: string[] = Object.keys(SORT_WORDS).filter(
  (w, i, all) => all.findIndex((o) => SORT_WORDS[o] === SORT_WORDS[w]) === i,
);

// 定理函数参数按「顶层」逗号拆分（括号内的逗号不拆）——LedgerStep.args 是 string[]，
// 而表单侧学生按习惯填一段文本（如 set ℕ 或 set ℕ, seq aₙ）
function splitArgs(text: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = '';
  for (const ch of text.trim()) {
    if (ch === '(' || ch === '（' || ch === '[') depth++;
    if (ch === ')' || ch === '）' || ch === ']') depth--;
    if (ch === ',' && depth === 0) {
      const t = cur.trim();
      if (t !== '') out.push(t);
      cur = '';
    } else {
      cur += ch;
    }
  }
  const t = cur.trim();
  if (t !== '') out.push(t);
  return out;
}

// 组装规则（简报逐条）：draft → postV2Check 的 LedgerStep 由本函数生成，Task 4 WorkPage 直接消费
export function draftToStep(draft: StepDraft): LedgerStep {
  switch (draft.kind) {
    case 'decl': {
      // 命题：lem 名 = (声明组) 公式——声明组按行拆再以 ', ' 连接；无声明组省略括号段
      const rows = draft.decls.split('\n').map((s) => s.trim()).filter((s) => s !== '');
      const decls = rows.length > 0 ? `(${rows.join(', ')}) ` : '';
      return { kind: 'decl', text: `lem ${draft.name} = ${decls}${draft.formula}` };
    }
    case 'construct': {
      // 构造：类型词名[=初值][∈条件]。简报组装规则里的 * 前缀未承载：StepDraft 接口无 star
      // 字段，且引擎 parseConstructStep 对构造语句的 * 只剥离不使用，故组装不含 *（取舍存档）
      const text = `${draft.typeWord}${draft.name}`
        + `${draft.init ? '=' + draft.init : ''}`
        + `${draft.cond ? '∈' + draft.cond : ''}`;
      return { kind: 'construct', text };
    }
    case 'judge':
      // 判断：结构化步骤，premises 即勾选序（Review Focus #2 由测试③钉死）
      return { kind: 'judge', premises: draft.premises, conclusion: draft.conclusion };
    case 'translate':
      return { kind: 'translate', conclusion: draft.conclusion };
    case 'refute':
      return draft.inlineDecl
        ? { kind: 'refute', target: draft.target, negate: draft.negate, inlineDecl: draft.inlineDecl }
        : { kind: 'refute', target: draft.target, negate: draft.negate };
    case 'contradiction':
      return { kind: 'contradiction', left: draft.left, right: draft.right, qed: draft.qed };
    case 'notice':
      return { kind: 'notice', prop: draft.prop };
    case 'theoremFn': {
      // 定理函数：函数型必填 outVar+premises（可多条，勾选序即数组序）；判定型填 conclusion+premises。
      // 判型以 conclusionId 在场为准（表单只按选项 judged 标记渲染，引擎再以 registry 复核）；
      // 引擎判定分支只消费 premises[0]（engine.ts），故判定型传单元素数组即与其语义对齐
      const args = splitArgs(draft.args);
      return draft.conclusionId
        ? { kind: 'theoremFn', fn: draft.fn, args, outVar: '', premises: draft.premises, conclusion: draft.conclusionId }
        : { kind: 'theoremFn', fn: draft.fn, args, outVar: draft.outVar ?? '', premises: draft.premises };
    }
    case 'qed':
      return { kind: 'qed' };
    case 'abortRefutation':
      return { kind: 'abortRefutation' };
  }
}

export function StepForm({ sentence, propNames, theoremOptions, branchOpen, showQed = true, pending = false, onSubmit }: {
  sentence: string;                                     // 初始/外部复位句式（中文标签）
  propNames: string[];                                  // 现有命题名（灰/黄/蓝/绿全列，UI 不做语义过滤）
  theoremOptions: Array<{ id: string; zhName: string; judged: boolean }>;
  branchOpen: boolean;
  /** 实验台以「回到主页」替换「证毕」（spec §9）：false 时证毕按钮与下拉「证毕」句式都不渲染；
   * 缺省 true 保持解题页行为（Task 4 新增可选参，旧调用零改动） */
  showQed?: boolean;
  /** 检查请求在途（终审 Important #2）：禁用提交本句/证毕/放弃反证——请求侧无第二道防线，
   * 连点的第二步会携带旧账本上送，乱序响应回退时第一步推进就从右栏消失了 */
  pending?: boolean;
  onSubmit(draft: StepDraft): void;
}): JSX.Element {
  // 句式：父组件传 sentence 作初始/复位值（如提交成功后清空），用户改动走内部 state
  const [picked, setPicked] = useState(sentence);
  const [vals, setVals] = useState<Record<string, string>>({});
  const [premises, setPremises] = useState<string[]>([]); // 判断句式：勾选序即前提序
  const [missing, setMissing] = useState<string[]>([]);   // 必填校验缺失项标签

  // 父组件改 sentence 时整体复位（换句式清空现场，防上一句式的残留值混入组装）
  useEffect(() => {
    setPicked(sentence);
    setVals({});
    setPremises([]);
    setMissing([]);
  }, [sentence]);

  const kind = SENTENCES.find((s) => s.label === picked)?.kind;
  // 定理函数分叉只看下拉选项的 judged 标记（前端零判定：判型的 registry 依据在服务端复核）
  const fnOpt = theoremOptions.find((t) => t.id === vals.fnId);
  const judged = fnOpt?.judged ?? false;

  const resetFields = (): void => {
    setVals({});
    setPremises([]);
    setMissing([]);
  };

  const setVal = (key: string, value: string): void => {
    setVals((v) => ({ ...v, [key]: value }));
    if (missing.length > 0) setMissing([]);
  };

  // 命题名下拉（propNames 全列不过滤——灰命题可否引用由服务器判定，UI 只透传）
  const propSelect = (label: string, key: string): JSX.Element => (
    <label>
      {label}
      <select value={vals[key] ?? ''} onChange={(e) => setVal(key, e.target.value)}>
        <option value="">— 选择 —</option>
        {propNames.map((p) => <option key={p} value={p}>{p}</option>)}
      </select>
    </label>
  );

  const text = (label: string, key: string, placeholder = ''): JSX.Element => (
    <label>
      {label}
      <input value={vals[key] ?? ''} onChange={(e) => setVal(key, e.target.value)} placeholder={placeholder} />
    </label>
  );

  const area = (label: string, key: string, placeholder = ''): JSX.Element => (
    <label>
      {label}
      <textarea value={vals[key] ?? ''} onChange={(e) => setVal(key, e.target.value)} placeholder={placeholder} />
    </label>
  );

  // 前提复选框组（判断句式与定理函数句式共用）：勾选顺序即 premises 数组顺序（简报组装规则）。
  // 判断与定理函数共享同一 premises state 无串扰——换句式/复位时 useEffect 与 resetFields 都会清空
  const premiseChecks = (): JSX.Element => (
    <fieldset>
      <legend>前提（按勾选顺序计入）</legend>
      {propNames.map((p) => (
        <label key={p}>
          <input
            type="checkbox"
            checked={premises.includes(p)}
            onChange={(e) => {
              setPremises(e.target.checked ? [...premises, p] : premises.filter((x) => x !== p));
              if (missing.length > 0) setMissing([]);
            }}
          />
          {p}
        </label>
      ))}
    </fieldset>
  );

  // 必填清单：标签与界面一致，缺失以标签列表提示；仅形状校验，无任何语义判断
  const requiredPairs = (): Array<[string, string]> => {
    switch (kind) {
      case 'decl': return [['命题名', vals.declName ?? ''], ['公式', vals.declFormula ?? '']];
      case 'construct': return [['类型词', vals.cType ?? ''], ['变量名', vals.cName ?? '']];
      case 'judge': return [['前提', premises.length > 0 ? '1' : ''], ['结论', vals.jConclusion ?? '']];
      case 'translate': return [['结论', vals.tConclusion ?? '']];
      case 'refute': return [['目标', vals.rTarget ?? ''], ['反设命题', vals.rNegate ?? '']];
      case 'contradiction': return [['左方', vals.kLeft ?? ''], ['右方', vals.kRight ?? ''], ['结论', vals.kQed ?? '']];
      case 'notice': return [['命题', vals.nProp ?? '']];
      case 'theoremFn':
        // 前提校验随句式分叉：判定型仍是单选下拉（引擎判定分支只消费 premises[0]）；
        // 函数型是复选多选——至少勾一条，条数不够由引擎按条件模板逐条报缺（前端零判定）
        return judged
          ? [['定理', vals.fnId ?? ''], ['结论', vals.fnConclusion ?? ''], ['前提命题', vals.fnPremise ?? '']]
          : [['定理', vals.fnId ?? ''], ['参数', vals.fnArgs ?? ''], ['输出变量', vals.fnOutVar ?? ''], ['前提命题', premises.length > 0 ? '1' : '']];
      default: return []; // 证毕无需字段；未选句式在 submit 单独拦截
    }
  };

  const submit = (): void => {
    if (kind === undefined) { setMissing(['句式']); return; }
    const miss = requiredPairs().filter(([, v]) => v.trim() === '').map(([l]) => l);
    if (miss.length > 0) { setMissing(miss); return; }
    onSubmit(buildDraft(kind));
  };

  function buildDraft(k: SentenceKind): StepDraft {
    switch (k) {
      case 'decl': return { kind: 'decl', name: vals.declName!, decls: vals.declDecls ?? '', formula: vals.declFormula! };
      case 'construct':
        return {
          kind: 'construct', typeWord: vals.cType!, name: vals.cName!,
          ...(vals.cInit ? { init: vals.cInit } : {}),
          ...(vals.cCond ? { cond: vals.cCond } : {}),
        };
      case 'judge': return { kind: 'judge', premises, conclusion: vals.jConclusion! };
      case 'translate': return { kind: 'translate', conclusion: vals.tConclusion! };
      case 'refute':
        return {
          kind: 'refute', target: vals.rTarget!, negate: vals.rNegate!,
          ...(vals.rInline ? { inlineDecl: vals.rInline } : {}),
        };
      case 'contradiction': return { kind: 'contradiction', left: vals.kLeft!, right: vals.kRight!, qed: vals.kQed! };
      case 'notice': return { kind: 'notice', prop: vals.nProp! };
      case 'theoremFn':
        return {
          kind: 'theoremFn', fn: vals.fnId!, args: vals.fnArgs ?? '',
          ...(!judged && vals.fnOutVar ? { outVar: vals.fnOutVar } : {}),
          // 前提统一为数组：函数型取复选勾选序；判定型必过单选必填校验，包成单元素数组
          premises: judged ? [vals.fnPremise!] : premises,
          ...(judged && vals.fnConclusion ? { conclusionId: vals.fnConclusion } : {}),
        };
      case 'qed': return { kind: 'qed' };
    }
  }

  return (
    <section className="v2-step-form">
      <div className="v2-sentence-row">
        <label>
          句式
          {/* testid 拼写 sentense 为计划 e2e 已按此写的选择器契约，勿「纠正」 */}
          <select data-testid="sentense-select" value={picked} onChange={(e) => { setPicked(e.target.value); resetFields(); }}>
            <option value="">— 选择句式 —</option>
            {/* 实验台无证毕语义（spec §9）：下拉的「证毕」句式与按钮同规则隐藏 */}
            {SENTENCES.filter((s) => showQed || s.kind !== 'qed').map((s) => <option key={s.kind} value={s.label}>{s.label}</option>)}
          </select>
        </label>

        {/* spec §9 中栏「证毕！！」按钮：反证分枝未开时在场；点击直接提交 qed 草稿。
            实验台（showQed=false）不渲染——其无证毕语义，主页按钮由 LabPage 自行提供 */}
        {!branchOpen && showQed && (
          <button type="button" className="v2-qed-btn" data-testid="qed-btn" disabled={pending} onClick={() => onSubmit({ kind: 'qed' })}>证毕！！</button>
        )}
        {/* spec §9：分枝激活时中栏出现「放弃反证」；分枝内命题与激活变量的作废由引擎裁决 */}
        {branchOpen && (
          <button type="button" className="v2-abort-btn" data-testid="abort-btn" disabled={pending} onClick={() => onSubmit({ kind: 'abortRefutation' })}>放弃反证</button>
        )}
      </div>

      {kind === 'decl' && (
        <div className="v2-fields">
          {text('命题名', 'declName', 'T')}
          {area('声明组', 'declDecls', 'ℝ *x0（多条声明每行一条）')}
          {text('公式', 'declFormula', '∀ℕ n, x0≥n')}
        </div>
      )}

      {kind === 'construct' && (
        <div className="v2-fields">
          <label>
            类型词
            <select value={vals.cType ?? ''} onChange={(e) => setVal('cType', e.target.value)}>
              <option value="">— 选择 —</option>
              {TYPE_WORDS.map((w) => <option key={w} value={w}>{w}</option>)}
            </select>
          </label>
          {text('变量名', 'cName', 'Iₙ')}
          {text('初值(=)', 'cInit', '可选：[0,1/n]')}
          {text('条件(∈)', 'cCond', '可选： ℕ')}
        </div>
      )}

      {kind === 'judge' && (
        <div className="v2-fields">
          {premiseChecks()}
          {propSelect('结论', 'jConclusion')}
        </div>
      )}

      {kind === 'translate' && (
        <div className="v2-fields">
          {propSelect('结论', 'tConclusion')}
        </div>
      )}

      {kind === 'refute' && (
        <div className="v2-fields">
          {propSelect('目标', 'rTarget')}
          {/* 反设命题用文本框：可为已有命题名，也可为内联声明的新命题名（配下方内联声明） */}
          {text('反设命题', 'rNegate', 'S')}
          {area('内联声明', 'rInline', '可选：lem S = (ℝ x) x≤0')}
        </div>
      )}

      {kind === 'contradiction' && (
        <div className="v2-fields">
          {propSelect('左方', 'kLeft')}
          {propSelect('右方', 'kRight')}
          {propSelect('结论', 'kQed')}
        </div>
      )}

      {kind === 'notice' && (
        <div className="v2-fields">
          {propSelect('命题', 'nProp')}
        </div>
      )}

      {kind === 'theoremFn' && (
        <div className="v2-fields">
          <label>
            定理
            {/* testid 供 e2e 定位：label 文本「定理」与句式下拉的选中项「定理函数」子串相撞，
                getByLabel 会双命中（Task 5 实跑发现），故定理下拉单独给稳定选择器 */}
            <select data-testid="theorem-select" value={vals.fnId ?? ''} onChange={(e) => setVal('fnId', e.target.value)}>
              <option value="">— 选择定理 —</option>
              {theoremOptions.map((t) => <option key={t.id} value={t.id}>{t.zhName}</option>)}
            </select>
          </label>
          {/* judged 标记分叉（Review Focus #2 测试⑤钉死）：判定型结论/前提单选；
              函数型参数/输出变量+前提复选多选（终审 Important #1：sup/inf/mono_bounded 等需
              ≥2 条前提，单选下拉无法走完，复用判断句式的复选框模式，勾选序即数组序） */}
          {fnOpt === undefined ? (
            <p className="muted">请先选择定理。</p>
          ) : judged ? (
            <>
              {propSelect('结论', 'fnConclusion')}
              {propSelect('前提命题', 'fnPremise')}
            </>
          ) : (
            <>
              {text('参数', 'fnArgs', 'set ℕ / ints Iₙ（多个参数用逗号隔开）')}
              {text('输出变量', 'fnOutVar', 'a')}
              {premiseChecks()}
            </>
          )}
        </div>
      )}

      {kind === 'qed' && <p className="muted">证毕：直接提交，审计条件关与结论关（spec §6.8）。</p>}

      {kind !== undefined && (
        <button type="button" className="v2-submit-btn" data-testid="step-form-submit" disabled={pending} onClick={submit}>提交本句</button>
      )}
      {missing.length > 0 && <p className="error-text">请先填写：{missing.join('、')}</p>}
    </section>
  );
}
