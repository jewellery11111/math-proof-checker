// v2 中栏组件测试（计划 ③b Task 3）：软键盘 + 九句式表单，6 条必测每条一个 it
// 夹具/清理模式沿用 v2-panels.test.tsx：vitest 无 globals，afterEach(cleanup) 必须显式
import { useState } from 'react';
import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { SoftKeyboard, SOFT_KEYS } from '../src/components/v2/SoftKeyboard';
import { StepForm, draftToStep } from '../src/components/v2/StepForm';
import type { StepDraft } from '../src/components/v2/StepForm';

// vitest 未开 globals，testing-library 的自动 cleanup 不生效，需手动清理避免跨用例 DOM 串扰
afterEach(cleanup);

// spec §3.1 判定子集逐字清单（Global Constraints）：顺序即 SOFT_KEYS 两行的拼接序
const SPEC_KEYS = [
  '∀', '∃', '∈', '⊂', '∩', '∪', '¬', '⟶', '⟹', '≤', '≥', '≠', '<', '>', '=', '+', '-', '*', '/', '**',
  '(', ')', '|', 'abs(', 'ℕ', 'ℚ', 'ℤ', 'ℝ', 'ℝ⁺', 'ℚ⁺', 'ℕ*', '∅', '∞', '→',
];

// 定理下拉夹具：函数型（sup）与判定型（cauchy）各一，judged 标记驱动表单分叉（前端零判定，只看标记）
const THEOREMS = [
  { id: 'sup', zhName: '确界原理（上）', judged: false },
  { id: 'cauchy', zhName: 'Cauchy收敛准则', judged: true },
];

// 受控探针：value/onChange 直连 React state，onInput 把最新值同步给测试断言
// （钉 Review Focus #1 的受控路径：软键盘经原生 setter + input 事件必须能驱动 onChange）
function ControlledProbe({ onInput }: { onInput(v: string): void }): JSX.Element {
  const [v, setV] = useState('');
  return <input data-testid="probe" value={v} onChange={(e) => { onInput(e.target.value); setV(e.target.value); }} />;
}

describe('SoftKeyboard', () => {
  it('①软键盘：符号集两行=spec §3.1 判定子集；最近聚焦的 textarea 在光标处插入符号', () => {
    let probed = '';
    render(
      <>
        <textarea data-testid="ta1" />
        <ControlledProbe onInput={(v) => { probed = v; }} />
        <SoftKeyboard />
      </>,
    );
    // 两行 + 逐字等于规格符号集（防符号集漂移，spec §3.1）
    expect(SOFT_KEYS).toHaveLength(2);
    expect(SOFT_KEYS.flat()).toEqual(SPEC_KEYS);
    const ta = screen.getByTestId('ta1') as HTMLTextAreaElement;
    ta.focus(); // jsdom 的 focus() 派发冒泡 focusin——组件靠它在 document 级记录最近文本框
    fireEvent.click(screen.getByTestId('soft-key-∀'));
    expect(ta.value.startsWith('∀')).toBe(true);

    // 补充钉 Review Focus #1（多输入框插「最近聚焦」者 + 受控组件路径）：
    // 焦点移到受控探针后按键，符号进探针（React state 同步），旧 textarea 不被打扰
    const probe = screen.getByTestId('probe') as HTMLInputElement;
    probe.focus();
    fireEvent.click(screen.getByTestId('soft-key-∀'));
    expect(probe.value).toBe('∀');
    expect(probed).toBe('∀');
    expect(ta.value).toBe('∀'); // 恰一个符号：焦点转移后未再向旧目标追加
  });

  it('②软键盘不覆盖已有内容：预填 x>2、光标置 0 → 插入 ∀ 得 ∀x>2', () => {
    render(
      <>
        <textarea data-testid="ta2" defaultValue="x>2" />
        <SoftKeyboard />
      </>,
    );
    const ta = screen.getByTestId('ta2') as HTMLTextAreaElement;
    ta.focus();
    ta.setSelectionRange(0, 0);
    fireEvent.click(screen.getByTestId('soft-key-∀'));
    expect(ta.value).toBe('∀x>2');
  });

  // 审查 round 1 Important：checkbox/radio 等非文本控件不支持 selection API，
  // 软键盘若把它们当插入目标会写坏 value 且 setSelectionRange 抛 InvalidStateError
  it('⑦焦点在 checkbox（此前无文本框聚焦）时点软键为无害 no-op：不抛异常、checkbox 值不变', () => {
    render(
      <>
        <textarea data-testid="ta3" />
        <input type="checkbox" data-testid="cb1" />
        <SoftKeyboard />
      </>,
    );
    const cb = screen.getByTestId('cb1') as HTMLInputElement;
    cb.focus(); // 此前 textarea 从未聚焦——唯一被记录的目标就是这个 checkbox
    expect(() => fireEvent.click(screen.getByTestId('soft-key-∀'))).not.toThrow();
    expect(cb.value).toBe('on'); // checkbox 的 value 属性不被改写（HTML 默认 'on'）
    expect(cb.checked).toBe(false);
    expect((screen.getByTestId('ta3') as HTMLTextAreaElement).value).toBe('');
  });

  it('⑧先 textarea 后 checkbox：焦点已离开编辑位，软键整体 no-op、旧 textarea 不被误插', () => {
    render(
      <>
        <textarea data-testid="ta4" />
        <input type="checkbox" data-testid="cb2" />
        <SoftKeyboard />
      </>,
    );
    const ta = screen.getByTestId('ta4') as HTMLTextAreaElement;
    ta.focus();
    screen.getByTestId('cb2').focus(); // 最近聚焦目标变为非文本控件 → 插入目标随之失效
    expect(() => fireEvent.click(screen.getByTestId('soft-key-∀'))).not.toThrow();
    expect(ta.value).toBe(''); // 不向用户已离开的 textarea 误插
    expect((screen.getByTestId('cb2') as HTMLInputElement).value).toBe('on');
  });
});

describe('StepForm', () => {
  it('③判断表单：前提按勾选序组装 + 结论下拉 → onSubmit 收 judge 草稿', () => {
    const drafts: StepDraft[] = [];
    render(
      <StepForm sentence="判断" propNames={['P1', 'P2', 'Q']} theoremOptions={THEOREMS} branchOpen={false}
        onSubmit={(d) => drafts.push(d)} />,
    );
    fireEvent.click(screen.getByLabelText('P1'));
    fireEvent.click(screen.getByLabelText('P2'));
    fireEvent.change(screen.getByLabelText('结论'), { target: { value: 'Q' } });
    fireEvent.click(screen.getByTestId('step-form-submit'));
    expect(drafts).toEqual([{ kind: 'judge', premises: ['P1', 'P2'], conclusion: 'Q' }]);
  });

  it('④命题表单：名/声明行/公式 → 组装 decl 文本 lem T = (ℝ *x0) ∀ℕ n, x0≥n 形', () => {
    const drafts: StepDraft[] = [];
    render(
      <StepForm sentence="命题声明" propNames={[]} theoremOptions={THEOREMS} branchOpen={false}
        onSubmit={(d) => drafts.push(d)} />,
    );
    fireEvent.change(screen.getByLabelText('命题名'), { target: { value: 'T' } });
    fireEvent.change(screen.getByLabelText('声明组'), { target: { value: 'ℝ *x0' } });
    fireEvent.change(screen.getByLabelText('公式'), { target: { value: '∀ℕ n, x0≥n' } });
    fireEvent.click(screen.getByTestId('step-form-submit'));
    expect(drafts).toHaveLength(1);
    expect(draftToStep(drafts[0]!)).toEqual({ kind: 'decl', text: 'lem T = (ℝ *x0) ∀ℕ n, x0≥n' });

    // 补充钉组装规则其余两分支：多行声明按 ', ' 连接；空声明组省略括号段
    fireEvent.change(screen.getByLabelText('命题名'), { target: { value: 'U' } });
    fireEvent.change(screen.getByLabelText('声明组'), { target: { value: 'ℝ *M\n∀t∈ℕ, t≤M' } });
    fireEvent.click(screen.getByTestId('step-form-submit'));
    expect(draftToStep(drafts[1]!)).toEqual({ kind: 'decl', text: 'lem U = (ℝ *M, ∀t∈ℕ, t≤M) ∀ℕ n, x0≥n' });
    fireEvent.change(screen.getByLabelText('声明组'), { target: { value: '  \n ' } });
    fireEvent.click(screen.getByTestId('step-form-submit'));
    expect(draftToStep(drafts[2]!)).toEqual({ kind: 'decl', text: 'lem U = ∀ℕ n, x0≥n' });
  });

  it('⑤定理函数分叉：判定型显结论/前提单选；函数型显输出变量+参数+前提复选多选', () => {
    const drafts: StepDraft[] = [];
    const onSubmit = (d: StepDraft): void => { drafts.push(d); };
    render(
      <StepForm sentence="定理函数" propNames={['P1', 'P2']} theoremOptions={THEOREMS} branchOpen={false} onSubmit={onSubmit} />,
    );
    const fn = screen.getByLabelText('定理');
    // 判定型：结论 + 前提单选下拉；无 outVar/参数（引擎判定分支只消费 premises[0]，单选即其语义）
    fireEvent.change(fn, { target: { value: 'cauchy' } });
    expect(screen.getByLabelText('结论')).toBeDefined();
    expect(screen.getByLabelText('前提命题')).toBeDefined();
    expect(screen.queryByLabelText('输出变量')).toBeNull();
    expect(screen.queryByLabelText('参数')).toBeNull();
    // 补充钉判定型 draft→step 组装：conclusion+premises 单元素数组，args 空、outVar 空串（LedgerStep 必带字段）
    fireEvent.change(screen.getByLabelText('结论'), { target: { value: 'P1' } });
    fireEvent.change(screen.getByLabelText('前提命题'), { target: { value: 'P1' } });
    fireEvent.click(screen.getByTestId('step-form-submit'));
    expect(drafts[0]).toEqual({ kind: 'theoremFn', fn: 'cauchy', args: '', premises: ['P1'], conclusionId: 'P1' });
    expect(draftToStep(drafts[0]!)).toEqual({ kind: 'theoremFn', fn: 'cauchy', args: [], outVar: '', premises: ['P1'], conclusion: 'P1' });
    // 函数型：输出变量 + 参数 + 前提复选多选；无结论
    fireEvent.change(fn, { target: { value: 'sup' } });
    expect(screen.getByLabelText('输出变量')).toBeDefined();
    expect(screen.getByLabelText('参数')).toBeDefined();
    expect(screen.getByRole('group', { name: '前提（按勾选顺序计入）' })).toBeDefined();
    expect(screen.queryByLabelText('结论')).toBeNull();
    // 终审 Important #1 钉：勾选两条前提按序 → premises:['P1','P2']（顺序断言——引擎按
    // 「所给命题池」匹配条件模板并按引用顺序定颜色归属，数组序不可翻转）
    fireEvent.click(screen.getByLabelText('P1'));
    fireEvent.click(screen.getByLabelText('P2'));
    fireEvent.change(screen.getByLabelText('参数'), { target: { value: 'set ℕ, set ℝ' } });
    fireEvent.change(screen.getByLabelText('输出变量'), { target: { value: 's' } });
    fireEvent.click(screen.getByTestId('step-form-submit'));
    expect(drafts[1]).toEqual({ kind: 'theoremFn', fn: 'sup', args: 'set ℕ, set ℝ', outVar: 's', premises: ['P1', 'P2'] });
    expect(draftToStep(drafts[1]!)).toEqual({ kind: 'theoremFn', fn: 'sup', args: ['set ℕ', 'set ℝ'], outVar: 's', premises: ['P1', 'P2'] });
  });

  it('⑥证毕/放弃反证按钮按 branchOpen 显隐，点击分别提交 qed / abortRefutation 草稿', () => {
    const drafts: StepDraft[] = [];
    const onSubmit = (d: StepDraft): void => { drafts.push(d); };
    const { rerender } = render(
      <StepForm sentence="" propNames={[]} theoremOptions={THEOREMS} branchOpen={false} onSubmit={onSubmit} />,
    );
    // 分枝未开：证毕在场、放弃反证不在；点证毕 → qed 草稿
    expect(screen.queryByTestId('qed-btn')).not.toBeNull();
    expect(screen.queryByTestId('abort-btn')).toBeNull();
    fireEvent.click(screen.getByTestId('qed-btn'));
    expect(drafts).toEqual([{ kind: 'qed' }]);
    // 分枝已开：显隐互换；点放弃反证 → abortRefutation 草稿
    rerender(<StepForm sentence="" propNames={[]} theoremOptions={THEOREMS} branchOpen={true} onSubmit={onSubmit} />);
    expect(screen.queryByTestId('abort-btn')).not.toBeNull();
    expect(screen.queryByTestId('qed-btn')).toBeNull();
    fireEvent.click(screen.getByTestId('abort-btn'));
    expect(drafts).toEqual([{ kind: 'qed' }, { kind: 'abortRefutation' }]);
  });
});
