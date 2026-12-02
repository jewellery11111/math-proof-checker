// v2 左栏（计划 ③b Task 2）：题干 / 可用定理折叠 / 现有变量及性质
// 纯展示组件：不做任何语义过滤或推导（前端零判定逻辑）
// Sort 中文名取 core 全量表（终审 M4：原左栏自持一份已与 core 漂移，归一为单一出处）
import { SORT_ZH } from '@proof/core';
import type { LedgerState } from '@proof/core';
import type { V2AllowedTheorem } from '../../api-v2';

/**
 * 「现有变量及性质」段（Task 4 从 LeftPanel 抽出）：解题页与实验台共用。
 * 实验台左栏只留此段（spec §9），故独立导出而非内联在 LeftPanel 里。
 */
export function VarsSection({ ledger, title = '现有变量及性质' }: {
  ledger: LedgerState;
  /** 实验台无题干语境，标题用短形「现有变量」（spec §9 原文） */
  title?: string;
}): JSX.Element {
  return (
    <section className="v2-vars">
      <h3>{title}</h3>
      <ul className="v2-var-list">
        {/* 行格式 `类型 名→性质链`；props 为性质命题 id，仅 join 不解析 */}
        {Object.values(ledger.vars).map((v) => (
          <li key={v.name} className="v2-var-item">
            {SORT_ZH[v.sort]} {v.name}→{v.props.join(' ∩ ')}
            {/* 灰命题里的 * 新变量激活前不可用（spec §3.2），灰显标注 */}
            {!v.active && <span className="v2-var-inactive muted">（未激活）</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}

export function LeftPanel({ statementZh, allowedTheorems, ledger }: {
  statementZh: string;
  allowedTheorems: V2AllowedTheorem[];
  ledger: LedgerState;
}): JSX.Element {
  return (
    <aside className="v2-left">
      <section className="v2-statement">
        <h3>题干</h3>
        <p>{statementZh}</p>
      </section>

      <section className="v2-theorems">
        {/* 原生 details/summary 折叠，默认收起 */}
        <details className="v2-theorem-details">
          <summary>可用定理</summary>
          <ul className="v2-theorem-list">
            {allowedTheorems.map((t) => (
              <li key={t.id} className="v2-theorem-item">{t.zhName}</li>
            ))}
          </ul>
        </details>
      </section>

      <VarsSection ledger={ledger} />
    </aside>
  );
}
