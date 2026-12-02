// v2 左右栏组件测试（计划 ③b Task 2）：纯展示，6 条必测每条一个 it
// 夹具构造参照 store-v2.test.ts：core initLedger + statement 构造器，真实类型为准
import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { initLedger, vr, num, gt, lt, le } from '@proof/core';
import type { LedgerConfig, LedgerState, PropEntry } from '@proof/core';
import { RightPanel } from '../src/components/v2/RightPanel';
import { LeftPanel } from '../src/components/v2/LeftPanel';
import type { StepRecordV2 } from '../src/store-v2';
import type { V2AllowedTheorem } from '../src/api-v2';

// 最小账本配置（同 store-v2.test.ts）：空条件/结论组 + 空定理白名单
const CFG: LedgerConfig = { conditionGroups: [], conclusionGroups: [], allowedTheoremFns: [] };

// 命题夹具助手：补齐可选字段，颜色/角标/owner 由用例指定
function prop(p: Pick<PropEntry, 'id' | 'formula' | 'color'> & Partial<PropEntry>): PropEntry {
  return { params: [], badge: null, source: 'declared', ...p };
}

// 夹具：绿/黄/蓝/灰 四命题 + 一条边 + 两变量（一激活一未激活）
const ledger: LedgerState = {
  ...initLedger(CFG),
  order: ['P1', 'P2', 'P3', 'P4'],
  props: {
    P1: prop({ id: 'P1', formula: gt(vr('n', 'Nat'), num('0')), color: 'green', badge: 'cad-verified', source: 'translation' }),
    P2: prop({ id: 'P2', formula: le(vr('a', 'Real'), vr('s', 'Real')), color: 'yellow', badge: 'unverified-link', source: 'notice' }),
    P3: prop({ id: 'P3', formula: lt(vr('x', 'Real'), num('1')), color: 'blue', source: 'refutation' }),
    P4: prop({ id: 'P4', formula: gt(vr('M', 'Nat'), num('0')), color: 'gray', owner: 's.p', source: 'theorem' }),
  },
  edges: [{ premises: ['P1', 'P2'], conclusion: 'Q' }],
  vars: {
    a: { name: 'a', sort: 'Real', active: true, props: ['P2'] },
    x: { name: 'x', sort: 'Nat', active: false, props: [] },
  },
};

// 报错区夹具：error/warning/success 三种分级各一条（info 同样式映射，不重复占位）
const steps: StepRecordV2[] = [
  { step: { kind: 'decl', text: '命题 P1：n>0' }, feedback: [{ code: 'E0_PARSE_ERROR', severity: 'error', message: '语法错误：语句无法解析' }] },
  { step: { kind: 'notice', prop: 'P2' }, feedback: [{ code: 'W_NOTICE_YELLOW', severity: 'warning', message: '注意语句涉及暂不审计的计算' }] },
  { step: { kind: 'qed' }, feedback: [{ code: 'OK_PROVED', severity: 'success', message: '证毕' }] },
];

const theorems: V2AllowedTheorem[] = [
  { id: 'cauchy', zhName: 'Cauchy收敛准则' },
  { id: 'fmin', zhName: '最小元定理' },
];

// vitest 未开 globals，testing-library 的自动 cleanup 不生效，需手动清理避免跨用例 DOM 串扰
afterEach(cleanup);

describe('RightPanel', () => {
  it('①四命题各渲染色点类名与 stmtPretty 公式；蓝命题旁带反证提示、灰命题带 owner 名', () => {
    const { container } = render(<RightPanel ledger={ledger} steps={steps} />);
    // 公式文本（stmtPretty 紧凑形）
    expect(screen.getByText('n>0')).toBeDefined();
    expect(screen.getByText('a≤s')).toBeDefined();
    expect(screen.getByText('x<1')).toBeDefined();
    expect(screen.getByText('M>0')).toBeDefined();
    // 色点类名与命题一一对应
    const dotOf = (formula: string): Element | null =>
      screen.getByText(formula).closest('li')!.querySelector('[class*="dot-"]');
    expect(dotOf('n>0')!.className).toBe('dot-green');
    expect(dotOf('a≤s')!.className).toBe('dot-yellow');
    expect(dotOf('x<1')!.className).toBe('dot-blue');
    expect(dotOf('M>0')!.className).toBe('dot-gray');
    // 蓝 = 仅在反证假设下有效（spec §9 裁决三.4 固定文案）；owner 命题显示 owner 名
    expect(screen.getByText('x<1').closest('li')!.textContent).toContain('仅在反证假设下有效');
    expect(screen.getByText('M>0').closest('li')!.textContent).toContain('s.p');
    expect(container).toBeDefined();
  });

  it('②角标渲染：cad-verified → CAD✓，unverified-link → 含未验证', () => {
    render(<RightPanel ledger={ledger} steps={steps} />);
    const cad = screen.getByText('CAD✓');
    expect(cad.closest('li')!.textContent).toContain('n>0');
    const unv = screen.getByText('含未验证');
    expect(unv.closest('li')!.textContent).toContain('a≤s');
  });

  it('③边渲染 premises.join(∩) ⟹ conclusion', () => {
    render(<RightPanel ledger={ledger} steps={steps} />);
    expect(screen.getByText('P1 ∩ P2 ⟹ Q')).toBeDefined();
  });

  it('④报错区按 severity 分级样式类（fb-error / fb-warning / fb-success）且 error 显示 message 全文', () => {
    render(<RightPanel ledger={ledger} steps={steps} />);
    expect(screen.getByText(/语法错误：语句无法解析/).closest('li')!.className).toContain('fb-error');
    expect(screen.getByText(/暂不审计的计算/).closest('li')!.className).toContain('fb-warning');
    expect(screen.getByText(/证毕/).closest('li')!.className).toContain('fb-success');
  });
});

describe('LeftPanel', () => {
  it('⑤可用定理折叠列出 zhName 且 details 默认收起；题干常驻渲染', () => {
    render(<LeftPanel statementZh="求证：数列{aₙ}收敛。" allowedTheorems={theorems} ledger={ledger} />);
    expect(screen.getByText('Cauchy收敛准则')).toBeDefined();
    expect(screen.getByText('最小元定理')).toBeDefined();
    const details = screen.getByText('可用定理').closest('details') as HTMLDetailsElement;
    expect(details).toBeDefined();
    expect(details.open).toBe(false);
    expect(screen.getByText('求证：数列{aₙ}收敛。')).toBeDefined();
  });

  it('⑥变量行：激活变量无标注、未激活变量灰显「（未激活）」', () => {
    render(<LeftPanel statementZh="t" allowedTheorems={[]} ledger={ledger} />);
    const actRow = screen.getByText('ℝ a→P2').closest('li')!;
    expect(actRow.textContent).not.toContain('未激活');
    const inactMark = screen.getByText('（未激活）');
    expect(inactMark.className).toContain('muted');
    expect(inactMark.closest('li')!.textContent).toContain('ℕ x→');
  });
});
