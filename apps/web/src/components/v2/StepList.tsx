// v2 证明过程区（计划 ③b Task 4）：WorkPage/LabPage 共用的步骤列表。
// 纯展示：每句一句可读摘要，不解析公式、不做任何语义判断（前端零判定逻辑）
import type { LedgerStep } from '@proof/core';
import type { StepRecordV2 } from '../../store-v2';

/** LedgerStep → 中栏步骤区的一行可读摘要（十种语句全覆盖；仅字段拼接，无判定） */
export function stepSummary(step: LedgerStep): string {
  switch (step.kind) {
    case 'decl':
    case 'construct':
      return step.text;                      // 语句原文即最可读形（lem T = … / ints Iₙ=…）
    case 'judge':
      return `${step.premises.join(' ∩ ')} ⟹ ${step.conclusion}`;
    case 'translate':
      return `直译 ${step.conclusion}`;
    case 'refute':
      // inlineDecl 是可选的内联声明文本（lem S = …），存在则一并展示反证的声明来源
      return `反证：¬${step.target}，设 ${step.negate}${step.inlineDecl ? `（${step.inlineDecl}）` : ''}`;
    case 'contradiction':
      return `${step.left} 与 ${step.right} 矛盾，故 ${step.qed}`;
    case 'notice':
      return `注意 ${step.prop}`;
    case 'theoremFn':
      // 函数型带输出变量（s = sup(…)，前提单列）；判定型是「前提 ⟹ 结论」
      return step.outVar !== ''
        ? `${step.outVar} = ${step.fn}(${step.args.join(', ')})（前提：${step.premises.join(' ∩ ')}）`
        : `${step.fn}：${step.premises.join(' ∩ ')} ⟹ ${step.conclusion ?? ''}`;
    case 'qed':
      return '证毕';
    case 'abortRefutation':
      return '放弃反证';
  }
}

/**
 * 步骤区（spec §9 中栏「证明过程区，只显示未报错的句，滚动」）：
 * 按提交序编号；含 error 级反馈的句只在右栏报错区出现，不进过程区
 */
export function StepList({ steps }: { steps: StepRecordV2[] }): JSX.Element {
  const visible = steps
    .map((rec, i) => ({ no: i + 1, rec }))
    .filter(({ rec }) => !rec.feedback.some((f) => f.severity === 'error'));
  if (visible.length === 0) {
    return <p className="muted v2-steps-empty">（尚无成立的句——从下方选取句式开始证明）</p>;
  }
  return (
    <ol className="v2-steps">
      {visible.map(({ no, rec }) => (
        <li key={no} className="v2-step-item">
          <span className="v2-step-no">{no}</span>
          <span className="v2-step-text">{stepSummary(rec.step)}</span>
        </li>
      ))}
    </ol>
  );
}
