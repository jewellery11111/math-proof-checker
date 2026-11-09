// 组件冒烟测试（计划 Task 20）
import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { ExerciseCard } from '../src/components/ExerciseCard';
import { StepBlock } from '../src/components/StepBlock';
import type { ExerciseView } from '../src/api';
import type { StepRecord } from '../src/store';

const view: ExerciseView = {
  id: 'e', title: '测试题', statement: { kind: 'atom', pred: 'G', args: [] },
  theoremNames: ['反对称性'], hints: ['方向提示', '关键构造', '骨架'],
  templates: [{ id: 'take_any', label: '取任意', zhPattern: '取任意 {var}', slotSpecs: [] }],
  initialState: {
    goals: [{ stmt: { kind: 'atom', pred: 'G', args: [] } }],
    vars: {}, assumptions: [], assertions: [], marks: [0],
    allowedTheoremIds: [], allowedTemplateIds: [],
  },
};

describe('ExerciseCard', () => {
  it('渲染题干、白名单与提示按钮', () => {
    render(<ExerciseCard current={view} />);
    expect(screen.getByText('测试题')).toBeDefined();
    expect(screen.getByText('反对称性')).toBeDefined();
    expect(screen.getByText(/提示（0\/3）/)).toBeDefined();
    fireEvent.click(screen.getByText(/提示/));
    expect(screen.getByText('方向提示')).toBeDefined();
  });
});

describe('StepBlock', () => {
  const errRecord: StepRecord = {
    step: { templateId: 'cite_theorem', slots: {} },
    feedback: [{ code: 'E2_THEOREM_NOT_ALLOWED', severity: 'error', message: '本题只允许使用：反对称性。' }],
  };
  it('错误步骤红色并展示错误消息与「为什么」明细', () => {
    render(<StepBlock index={3} record={errRecord} />);
    const li = screen.getByText(/本题只允许使用/).closest('li')!;
    expect(li.className).toContain('step-error');
    fireEvent.click(screen.getByText('为什么？'));
    expect(screen.getByText(/E2_THEOREM_NOT_ALLOWED/)).toBeDefined();
  });
});
