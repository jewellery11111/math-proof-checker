// 中栏：证明编辑器（步骤列表 + 句式选择 + 槽位表单 + 提交）
import { useState } from 'react';
import type { ProofState, Step } from '@proof/core';
import { stmtToZh } from '@proof/core';
import type { ExerciseView } from '../api';
import type { StepRecord } from '../store';
import { StepBlock } from './StepBlock';

export function ProofEditor({ current, proofState, steps, done, submitError, onSubmit, onBack }: {
  current: ExerciseView;
  proofState: ProofState;
  steps: StepRecord[];
  done: boolean;
  submitError?: string;
  onSubmit: (step: Step) => void;
  onBack: () => void;
}) {
  const [templateId, setTemplateId] = useState('');
  const [slotValues, setSlotValues] = useState<Record<string, string>>({});

  const template = current.templates.find((t) => t.id === templateId);
  const topGoal = proofState.goals[proofState.goals.length - 1] ?? null;
  const needCaseDecl = topGoal?.requiresCaseDecl !== undefined;

  const submit = () => {
    if (template === undefined) return;
    const slots: Record<string, string> = {};
    for (const spec of template.slotSpecs) slots[spec.key] = slotValues[spec.key] ?? '';
    onSubmit({ templateId: template.id, slots });
    setSlotValues({});
  };

  return (
    <section className="editor">
      <button className="back-btn" onClick={onBack}>← 返回选题</button>
      <ol className="steps">
        {steps.map((rec, i) => (
          <StepBlock key={i} index={i + 1} record={rec} />
        ))}
      </ol>
      {done ? (
        <p className="done-banner">🎉 证明完成！</p>
      ) : (
        <>
          <div className="goal-bar">
            当前目标：
            <span className="goal-text">{topGoal === null ? '（无）' : stmtToZh(topGoal.stmt)}</span>
            {needCaseDecl && (
              <span className="warn-text">（须先声明情况：{stmtToZh(topGoal!.requiresCaseDecl!)}）</span>
            )}
          </div>
          {submitError && <p className="error-text">⚠ {submitError}（你的证明现场已保留，可直接再次提交）</p>}
          <div className="template-row">
            <select value={templateId} onChange={(e) => { setTemplateId(e.target.value); setSlotValues({}); }}>
              <option value="">— 选择句式 —</option>
              {current.templates.map((t) => (
                <option key={t.id} value={t.id}>{t.label}（{t.zhPattern}）</option>
              ))}
            </select>
          </div>
          {template !== undefined && (
            <div className="slots">
              {template.slotSpecs.map((spec) => (
                <label key={spec.key} className="slot">
                  {spec.label}
                  <input
                    value={slotValues[spec.key] ?? ''}
                    onChange={(e) => setSlotValues((v) => ({ ...v, [spec.key]: e.target.value }))}
                    placeholder={spec.kind === 'sort' ? 'Real / Nat / Seq / RSet / IntSeq / Cover' : ''}
                  />
                </label>
              ))}
              <button className="submit-btn" onClick={submit}>提交本句</button>
            </div>
          )}
          <p className="muted small">提示：引擎检查结构合法性；数值计算类内容会标注「未验证」。</p>
        </>
      )}
    </section>
  );
}
