// v2 实验台（计划 ③b Task 4）：同解题页中/右栏，左栏仅现有变量、全部定理可用（spec §9）。
// 无题目语义：无题干、无证毕（cfg 无结论组，证毕必不过）——中栏「证毕」换「回到主页」
import { THEOREM_FNS } from '@proof/core';
import type { LedgerState, LedgerStep } from '@proof/core';
import type { StepRecordV2 } from '../../store-v2';
import { VarsSection } from './LeftPanel';
import { RightPanel } from './RightPanel';
import { StepForm, draftToStep } from './StepForm';
import { SoftKeyboard } from './SoftKeyboard';
import { StepList } from './StepList';

export function LabPage({ ledger, steps, pending = false, submitError, onSubmit, onHome }: {
  ledger: LedgerState;
  steps: StepRecordV2[];
  /** 检查请求在途（终审 Important #2）：禁用提交本句/放弃反证，防乱序响应回退账本 */
  pending?: boolean;
  submitError?: string;
  onSubmit(step: LedgerStep): void;
  onHome(): void;
}): JSX.Element {
  // 全部定理可用：白名单即服务器 lab cfg 下发的全 id 集；zhName 查 core 注册表（id 兜底原样）
  const theoremOptions = ledger.cfg.allowedTheoremFns.map((id) => ({
    id,
    zhName: THEOREM_FNS[id]?.zhName ?? id,
    judged: THEOREM_FNS[id]?.outSort === null, // 与引擎 isJudged 同一判据（engine.ts）
  }));
  const propNames = ledger.order.filter((id) => ledger.props[id] !== undefined);

  return (
    <main className="page v2-three-col">
      {/* 左栏只留现有变量（spec §9）：复用 LeftPanel 抽出的 VarsSection，短标题「现有变量」 */}
      <aside className="v2-left">
        <VarsSection ledger={ledger} title="现有变量" />
      </aside>

      <section className="v2-mid">
        <div className="v2-mid-bar">
          <button type="button" className="v2-home-btn" onClick={onHome}>← 回到主页</button>
        </div>
        <StepList steps={steps} />
        {submitError && <p className="error-text">⚠ {submitError}（你的实验现场已保留，可直接再次提交）</p>}
        {/* showQed=false：证毕按钮与下拉「证毕」都不渲染（spec §9「证毕」换「回到主页」）；
            反证分枝开着时放弃反证按钮照常在位（引擎语义与解题页一致） */}
        <StepForm
          sentence=""
          propNames={propNames}
          theoremOptions={theoremOptions}
          branchOpen={ledger.branch !== null}
          showQed={false}
          pending={pending}
          onSubmit={(draft) => onSubmit(draftToStep(draft))}
        />
        <SoftKeyboard />
      </section>

      <RightPanel ledger={ledger} steps={steps} />
    </main>
  );
}
