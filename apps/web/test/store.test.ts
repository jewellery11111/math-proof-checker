// store 单元测试（计划 Task 19）：纯 reducer 行为
import { describe, it, expect } from 'vitest';
import { reducer, initialState } from '../src/store';
import type { ExerciseView } from '../src/api';

const view: ExerciseView = {
  id: 'e9', title: '唯一性', statement: { kind: 'atom', pred: 'G', args: [] },
  theoremNames: ['反对称性'], hints: ['h1', 'h2', 'h3'],
  templates: [{ id: 'take_any', label: '取任意', zhPattern: '取任意 {var}', slotSpecs: [] }],
  initialState: {
    goals: [{ stmt: { kind: 'atom', pred: 'G', args: [] } }],
    vars: {}, assumptions: [], assertions: [], marks: [0],
    allowedTheoremIds: [], allowedTemplateIds: ['take_any'],
  },
};

const okResult = {
  ok: true,
  state: { ...view.initialState, goals: [] },
  feedback: [{ code: 'OK_STEP', severity: 'success', message: 'ok' }],
} as never;

const badResult = {
  ok: false,
  state: null,
  feedback: [{ code: 'E1_NOT_FORALL_GOAL', severity: 'error', message: '不行' }],
} as never;

describe('reducer', () => {
  it('openExercise → work 状态并持有初始证明状态', () => {
    const s = reducer(initialState(), { type: 'openExercise', view });
    expect(s.phase).toBe('work');
    if (s.phase === 'work') {
      expect(s.proofState).toEqual(view.initialState);
      expect(s.steps).toEqual([]);
    }
  });
  it('stepChecked ok → 替换 proofState 并记录步骤', () => {
    let s = reducer(initialState(), { type: 'openExercise', view });
    s = reducer(s, { type: 'stepChecked', step: { templateId: 'take_any', slots: {} }, result: okResult });
    if (s.phase !== 'work') throw new Error('not work');
    expect(s.steps).toHaveLength(1);
    expect(s.proofState.goals).toHaveLength(0);
  });
  it('stepChecked !ok → proofState 保持不变，仍记录该步反馈', () => {
    let s = reducer(initialState(), { type: 'openExercise', view });
    const before = s.phase === 'work' ? s.proofState : null;
    s = reducer(s, { type: 'stepChecked', step: { templateId: 'take_any', slots: {} }, result: badResult });
    if (s.phase !== 'work') throw new Error('not work');
    expect(s.proofState).toEqual(before);
    expect(s.steps).toHaveLength(1);
    expect(s.steps[0]!.feedback[0]!.severity).toBe('error');
  });
  it('loadError → error 状态', () => {
    const s = reducer(initialState(), { type: 'loadError', message: '网络失败' });
    expect(s.phase).toBe('error');
    if (s.phase === 'error') expect(s.message).toBe('网络失败');
  });
});

describe('submitFailed（审查 Important #4）', () => {
  it('提交失败保留现场并记录 submitError', () => {
    let s = reducer(initialState(), { type: 'openExercise', view });
    s = reducer(s, { type: 'stepChecked', step: { templateId: 'take_any', slots: {} }, result: okResult });
    s = reducer(s, { type: 'submitFailed', message: '服务器通信失败' });
    if (s.phase !== 'work') throw new Error('not work');
    expect(s.submitError).toBe('服务器通信失败');
    expect(s.steps).toHaveLength(1);
    expect(s.proofState.goals).toHaveLength(0);
  });
  it('重新打开题目清除 submitError', () => {
    let s = reducer(initialState(), { type: 'openExercise', view });
    s = reducer(s, { type: 'submitFailed', message: 'x' });
    s = reducer(s, { type: 'openExercise', view });
    if (s.phase !== 'work') throw new Error('not work');
    expect(s.submitError).toBeUndefined();
  });
});
