// v2 右栏（计划 ③b Task 2）：报错分级 / 现有命题四色 / 命题关系
// 纯展示组件：一切内容来自 props，不做任何语义过滤或推导（前端零判定逻辑）
import { stmtPretty } from '@proof/core';
import type { LedgerState, PropColor } from '@proof/core';
import type { StepRecordV2 } from '../../store-v2';

// 色点的文本替代（T2 审查移交，Task 4 落地）：色点纯视觉，读屏需 aria-label 才能传达颜色语义
//（spec §5 颜色状态机：绿=已确立 / 黄=含未验证内容 / 蓝=反证假设下有效 / 灰=尚未确立）
const DOT_LABEL: Record<PropColor, string> = {
  green: '绿色：已确立',
  yellow: '黄色：含未验证内容',
  blue: '蓝色：仅在反证假设下有效',
  gray: '灰色：尚未确立',
};

export function RightPanel({ ledger, steps }: { ledger: LedgerState; steps: StepRecordV2[] }): JSX.Element {
  // 报错区按 steps 顺序平铺全部 feedback（success/info 也渲染，样式类由 severity 决定——
  // 类名沿用 v1 StepBlock 的 `fb-${severity}` 约定，CSS 由 Task 4 统一追加）
  const feedbacks = steps.flatMap((rec, si) =>
    rec.feedback.map((f, fi) => ({ key: `${si}-${fi}`, f })),
  );
  return (
    <aside className="v2-right">
      <section className="v2-errors">
        <h3>报错区</h3>
        {feedbacks.length === 0 ? (
          <p className="muted">暂无报错</p>
        ) : (
          <ul className="v2-error-list">
            {feedbacks.map(({ key, f }) => (
              <li key={key} className={`fb-${f.severity}`}>
                [{f.code}] {f.message}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="v2-props">
        <h3>现有命题</h3>
        {/* prop-list：计划 Task 5 e2e 契约点名（计划授权 T4 补上），T5 以此定位色点/角标断言 */}
        <ul className="v2-prop-list" data-testid="prop-list">
          {/* 按 ledger.order 声明序展示，不过滤颜色；order 与 props 不一致时跳过缺项（仅防御，非语义判断） */}
          {ledger.order.flatMap((id) => {
            const p = ledger.props[id];
            if (!p) return [];
            return [
              <li key={id} className="v2-prop-item">
                {/* role="img" 让 span 携带 aria-label（纯装饰 span 会被读屏忽略） */}
                <span className={`dot-${p.color}`} role="img" aria-label={DOT_LABEL[p.color]} />
                <span className="v2-prop-name">{id}</span>
                {p.badge === 'cad-verified' && <span className="v2-prop-badge">CAD✓</span>}
                {p.badge === 'unverified-link' && <span className="v2-prop-badge">含未验证</span>}
                <span className="v2-prop-formula">{stmtPretty(p.formula)}</span>
                {/* owner = 变量绑定性质的来源函数（如 s.p）；蓝命题固定注明作用域（spec §9 裁决三.4） */}
                {p.owner && <span className="v2-prop-owner muted">{p.owner}</span>}
                {p.color === 'blue' && <span className="v2-prop-note muted">仅在反证假设下有效</span>}
              </li>,
            ];
          })}
        </ul>
      </section>

      <section className="v2-edges">
        <h3>命题关系</h3>
        <ul className="v2-edge-list">
          {/* 账本里只有审计通过的边（裁决 Q9），展示层原样罗列 */}
          {ledger.edges.map((e, i) => (
            <li key={i} className="v2-edge-item">
              {e.premises.join(' ∩ ')} ⟹ {e.conclusion}
            </li>
          ))}
        </ul>
      </section>
    </aside>
  );
}
