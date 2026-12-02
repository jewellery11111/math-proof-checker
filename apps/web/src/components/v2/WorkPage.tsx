// v2 解题页（计划 ③b Task 4）：三栏组装——左 LeftPanel / 中 步骤区+StepForm+软键盘 / 右 RightPanel。
// 纯组装层：一切成败以服务器 feedback 为准（App 持 store，本组件只转发回调）
import { THEOREM_FNS } from '@proof/core';
import type { LedgerState, LedgerStep } from '@proof/core';
import type { V2ExerciseView } from '../../api-v2';
import type { StepRecordV2 } from '../../store-v2';
import { LeftPanel } from './LeftPanel';
import { RightPanel } from './RightPanel';
import { StepForm, draftToStep } from './StepForm';
import type { StepDraft } from './StepForm';
import { SoftKeyboard } from './SoftKeyboard';
import { StepList } from './StepList';

export function WorkPage({ view, ledger, steps, pending = false, submitError, onSubmit, onQed, onAbortRefute, onBack }: {
  view: V2ExerciseView;
  ledger: LedgerState;
  steps: StepRecordV2[];
  /** 检查请求在途（终审 Important #2）：禁用提交本句/证毕/放弃反证，防乱序响应回退账本 */
  pending?: boolean;
  /** 服务器通信失败提示（store submitError，成功/失败都不清除，仅换题时重置） */
  submitError?: string;
  onSubmit(step: LedgerStep): void;
  onQed(): void;
  onAbortRefute(): void;
  onBack(): void;
}): JSX.Element {
  // 定理下拉数据：server 下发的 {id, zhName} 补 judged 标记——judged = 注册表 outSort === null
  //（与引擎 isJudged 同一判据，engine.ts；UI 只为渲染分叉，判型真值仍由服务器复核）
  const theoremOptions = view.allowedTheorems.map((t) => ({
    id: t.id,
    zhName: t.zhName,
    judged: THEOREM_FNS[t.id]?.outSort === null,
  }));
  // 可引用命题 = 账本声明序（order 缺项防御性跳过，与右栏同规则）
  const propNames = ledger.order.filter((id) => ledger.props[id] !== undefined);
  const branchOpen = ledger.branch !== null;

  // StepForm 的草稿出口分派：qed/abort 走专用回调（接口契约），其余组装成 LedgerStep 交 onSubmit
  const handleDraft = (draft: StepDraft): void => {
    if (draft.kind === 'qed') { onQed(); return; }
    if (draft.kind === 'abortRefutation') { onAbortRefute(); return; }
    onSubmit(draftToStep(draft));
  };

  return (
    <main className="page v2-three-col">
      <LeftPanel statementZh={view.statementZh} allowedTheorems={view.allowedTheorems} ledger={ledger} />

      <section className="v2-mid">
        <div className="v2-mid-bar">
          <button type="button" className="v2-back-btn" onClick={onBack}>← 返回选题</button>
        </div>
        {/* 证毕横幅（spec §6.8 弹窗「证明完成」的页面内形态）：qed 步被接受后从步骤记录推导 */}
        {steps.some((s) => s.step.kind === 'qed' && s.feedback.some((f) => f.severity === 'success')) && (
          <p className="v2-done-banner">🎉 证明完成！</p>
        )}
        <StepList steps={steps} />
        {submitError && <p className="error-text">⚠ {submitError}（你的证明现场已保留，可直接再次提交）</p>}
        <StepForm
          sentence=""
          propNames={propNames}
          theoremOptions={theoremOptions}
          branchOpen={branchOpen}
          pending={pending}
          onSubmit={handleDraft}
        />
        <SoftKeyboard />
      </section>

      <RightPanel ledger={ledger} steps={steps} />
    </main>
  );
}
