// v2 页面组装冒烟（计划 ③b Task 4）：work/lab 两页三栏装配 + App 主界面接线，4 条必测 + 1 条接线补充
// 测试①②③用 props 直驱页面组件；④⑤走真 App + mock api-v2 模块（vi.mock）
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { initLedger } from '@proof/core';
import type { LedgerConfig, LedgerState, PropEntry } from '@proof/core';
import { WorkPage } from '../src/components/v2/WorkPage';
import { LabPage } from '../src/components/v2/LabPage';
import { App } from '../src/App';
import type { StepRecordV2 } from '../src/store-v2';
import type { V2CheckResult } from '../src/api-v2';

// —— 夹具（构造风格沿用 v2-panels.test.tsx：core initLedger + 真实类型）——

const CFG: LedgerConfig = { conditionGroups: [], conclusionGroups: [], allowedTheoremFns: ['sup'] };

const VIEW = {
  id: 'ex1',
  title: '用确界原理证明阿基米德性质',
  statementZh: '对任意实数 x，存在自然数 n 使 x < n。',
  initialState: initLedger(CFG),
  allowedTheorems: [{ id: 'sup', zhName: '确界原理（上）' }],
};

function prop(p: Pick<PropEntry, 'id' | 'formula' | 'color'> & Partial<PropEntry>): PropEntry {
  return { params: [], badge: null, source: 'declared', ...p };
}

// 带一条灰命题与一个变量的账本（让右栏/左栏都有内容可渲染）
const LEDGER: LedgerState = {
  ...initLedger(CFG),
  order: ['T'],
  props: { T: prop({ id: 'T', formula: { kind: 'atom', pred: 'eq', args: [{ kind: 'var', name: 'x', sort: 'Real' }, { kind: 'num', value: '1' }] }, color: 'gray' }) },
  vars: { x: { name: 'x', sort: 'Real', active: true, props: [] } },
};

const STEP_OK: StepRecordV2 = {
  step: { kind: 'decl', text: 'lem T = x=1' },
  feedback: [{ code: 'OK_STEP', severity: 'success', message: '命题「T」已声明。' }],
};

// vitest 未开 globals，testing-library 的自动 cleanup 不生效，需手动清理避免跨用例 DOM 串扰
afterEach(cleanup);

const noop = (): void => {};

describe('WorkPage（props 直驱）', () => {
  it('①work 页渲染三栏：左题干/中表单+软键盘/右报错区，步骤区显示已过句', () => {
    render(
      <WorkPage view={VIEW} ledger={LEDGER} steps={[STEP_OK]} onSubmit={noop} onQed={noop} onAbortRefute={noop} onBack={noop} />,
    );
    // 左栏（题干 + 变量）——LeftPanel
    expect(screen.getByText('对任意实数 x，存在自然数 n 使 x < n。')).toBeDefined();
    expect(screen.getByText('现有变量及性质')).toBeDefined();
    // 中栏（句式下拉 + 软键盘 + 步骤区）——StepForm + SoftKeyboard + StepList
    expect(screen.getByTestId('sentense-select')).toBeDefined();
    expect(screen.getByTestId('soft-key-∀')).toBeDefined();
    expect(screen.getByText('lem T = x=1')).toBeDefined();
    // 右栏（报错区 + 现有命题）——RightPanel
    expect(screen.getByText('报错区')).toBeDefined();
    expect(screen.getByText('现有命题')).toBeDefined();
    // 返回选题在位
    expect(screen.getByText('← 返回选题')).toBeDefined();
  });

  it('②证毕按钮提交 qed（onQed 被调、onSubmit 不被调）；表单句式走 onSubmit 组装的 LedgerStep', () => {
    const onQed = vi.fn();
    const onAbortRefute = vi.fn();
    const steps: unknown[] = [];
    render(
      <WorkPage view={VIEW} ledger={LEDGER} steps={[]} onSubmit={(s) => steps.push(s)} onQed={onQed} onAbortRefute={onAbortRefute} onBack={noop} />,
    );
    // 分枝未开：证毕在场；点击 → onQed（qed 草稿不经过 onSubmit）
    fireEvent.click(screen.getByTestId('qed-btn'));
    expect(onQed).toHaveBeenCalledTimes(1);
    expect(steps).toEqual([]);

    // 表单链路：命题声明 → step-form-submit → onSubmit 收 draftToStep 组装结果
    fireEvent.change(screen.getByTestId('sentense-select'), { target: { value: '命题声明' } });
    fireEvent.change(screen.getByLabelText('命题名'), { target: { value: 'S' } });
    fireEvent.change(screen.getByLabelText('公式'), { target: { value: '∀ℕ n, x≥n' } });
    fireEvent.click(screen.getByTestId('step-form-submit'));
    expect(steps).toEqual([{ kind: 'decl', text: 'lem S = ∀ℕ n, x≥n' }]);
  });
});

describe('LabPage（props 直驱）', () => {
  it('③lab 页渲染：左栏仅现有变量（无题干），回到主页在位、证毕不在位，软键盘在位', () => {
    render(<LabPage ledger={LEDGER} steps={[]} onSubmit={noop} onHome={noop} />);
    // 左栏只留现有变量（spec §9 实验台）
    expect(screen.getByText('现有变量')).toBeDefined();
    expect(screen.queryByText('题干')).toBeNull();
    expect(screen.queryByText('可用定理')).toBeNull();
    // 全部定理可用：定理下拉由 cfg.allowedTheoremFns 映射（此处选定理函数句式验证一项）
    fireEvent.change(screen.getByTestId('sentense-select'), { target: { value: '定理函数' } });
    const fnSelect = screen.getByLabelText('定理') as HTMLSelectElement;
    // Array.from：HTMLOptionsCollection 在本仓库 DOM lib 配置下不可展开（TS2488）
    expect(Array.from(fnSelect.options).map((o) => o.value)).toContain('sup');
    // 中栏「证毕」换「回到主页」（spec §9）：qed-btn 不渲染、主页按钮在位
    expect(screen.queryByTestId('qed-btn')).toBeNull();
    expect(screen.getByText(/回到主页/)).toBeDefined();
    // 右栏同解题页 + 软键盘在位
    expect(screen.getByText('报错区')).toBeDefined();
    expect(screen.getByTestId('soft-key-∀')).toBeDefined();
  });
});

// —— App 接线（mock api-v2 模块；工厂 hoisted，夹具在工厂内 async 组装）——

vi.mock('../src/api-v2', async () => {
  const { initLedger } = await import('@proof/core');
  const cfg = { conditionGroups: [], conclusionGroups: [], allowedTheoremFns: ['sup'] };
  const exercises = [{ id: 'ex1', title: '用确界原理证明阿基米德性质', statementZh: '对任意实数 x，存在自然数 n 使 x < n。' }];
  const view = { ...exercises[0]!, initialState: initLedger(cfg), allowedTheorems: [{ id: 'sup', zhName: '确界原理（上）' }] };
  const lab = { cfg, initialState: initLedger(cfg) };
  const ok: V2CheckResult = { ok: true, state: initLedger(cfg), feedback: [{ code: 'OK_STEP', severity: 'success', message: 'ok' }] };
  return {
    fetchV2Exercises: vi.fn(() => Promise.resolve(exercises)),
    fetchV2Exercise: vi.fn(() => Promise.resolve(view)),
    fetchV2Lab: vi.fn(() => Promise.resolve(lab)),
    postV2Check: vi.fn(() => Promise.resolve(ok)),
    postV2LabCheck: vi.fn(() => Promise.resolve(ok)),
  };
});

describe('App 接线（mock api）', () => {
  it('④主界面 → 实验台 → home 按钮回 pick（占位题列表重现）', async () => {
    render(<App />);
    // 首屏：v2 占位题列表 + 录入题目禁用按钮
    expect(await screen.findByText('用确界原理证明阿基米德性质')).toBeDefined();
    const entry = screen.getByText('录入题目') as HTMLButtonElement;
    expect(entry.disabled).toBe(true);
    // 右上「实验台」→ lab 态
    fireEvent.click(screen.getByText('实验台'));
    expect(await screen.findByText(/回到主页/)).toBeDefined();
    // home → 回 pick：列表重现（load() 重新拉取）
    fireEvent.click(screen.getByText(/回到主页/));
    expect(await screen.findByText('用确界原理证明阿基米德性质')).toBeDefined();
  });

  it('⑤主界面点占位题 → work 态渲染解题页三栏', async () => {
    render(<App />);
    fireEvent.click(await screen.findByText('用确界原理证明阿基米德性质'));
    // work 页三栏落位：题干（左）/ 句式（中）/ 报错区（右）
    expect(await screen.findByText('← 返回选题')).toBeDefined();
    expect(screen.getByText('对任意实数 x，存在自然数 n 使 x < n。')).toBeDefined();
    expect(screen.getByTestId('sentense-select')).toBeDefined();
    expect(screen.getByText('报错区')).toBeDefined();
  });
});
