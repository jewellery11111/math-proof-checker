// 单步块：句式文本 + 状态色 + 可展开的反馈明细
import { useState } from 'react';
import type { StepRecord } from '../store';

const sevClass = (s: string): string =>
  s === 'error' ? 'step-error' : s === 'warning' ? 'step-warning' : 'step-ok';

const worst = (rec: StepRecord): string => {
  if (rec.feedback.some((f) => f.severity === 'error')) return 'error';
  if (rec.feedback.some((f) => f.severity === 'warning')) return 'warning';
  return 'ok';
};

export function StepBlock({ index, record }: { index: number; record: StepRecord }) {
  const [open, setOpen] = useState(false);
  const cls = worst(record);
  const firstMsg = record.feedback[0]?.message ?? '';
  return (
    <li className={`step-block ${sevClass(cls)}`}>
      <span className="step-no">{index}</span>
      <span className="step-body">
        <span className="step-summary">{firstMsg}</span>
        <button className="why-btn" onClick={() => setOpen((o) => !o)}>为什么？</button>
        {open && (
          <ul className="fb-detail">
            {record.feedback.map((f, i) => (
              <li key={i} className={`fb-${f.severity}`}>
                [{f.code}] {f.message}
                {f.code === 'E4_UNVERIFIED_CONTENT' && <strong> ⚠ 此内容未做数值验证</strong>}
              </li>
            ))}
          </ul>
        )}
      </span>
    </li>
  );
}
