// 右栏：反馈面板（当前目标 + 历史反馈 + E4 边界标注）
import type { ProofState } from '@proof/core';
import { stmtToZh } from '@proof/core';
import type { StepRecord } from '../store';
import { Math as MathTex } from './Math';

export function FeedbackPanel({ proofState, steps }: { proofState: ProofState; steps: StepRecord[] }) {
  const unverifiedCount = steps.reduce(
    (n, r) => n + r.feedback.filter((f) => f.code === 'E4_UNVERIFIED_CONTENT').length,
    0,
  );
  return (
    <section className="panel">
      <h3>当前目标</h3>
      {proofState.goals.length === 0 ? (
        <p className="done-banner">全部目标已完成</p>
      ) : (
        <ul className="goal-list">
          {proofState.goals.map((g, i) => (
            <li key={i}>
              <MathTex tex={stmtToZh(g.stmt)} />
              {g.requiresCaseDecl !== undefined && <span className="warn-text">（先声明情况）</span>}
            </li>
          ))}
        </ul>
      )}
      <h3>反馈历史</h3>
      <ul className="fb-history">
        {steps.map((r, i) => (
          <li key={i} className={r.feedback.some((f) => f.severity === 'error') ? 'fb-error' : r.feedback.some((f) => f.severity === 'warning') ? 'fb-warning' : 'fb-ok'}>
            第 {i + 1} 句：{r.feedback[0]?.message ?? ''}
            {r.feedback.some((f) => f.code === 'E4_UNVERIFIED_CONTENT') && (
              <span className="e4-badge">⚠ 未验证</span>
            )}
          </li>
        ))}
      </ul>
      {unverifiedCount > 0 && (
        <p className="e4-note">本证明含 {unverifiedCount} 处未做数值验证的内容（黄色标注）。</p>
      )}
    </section>
  );
}
