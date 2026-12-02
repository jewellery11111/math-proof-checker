// v2 做题状态机（计划 ③b Task 1）：reducer 纯函数，可独立单测；语义沿用 v1 store 同哲学
import type { Feedback, LedgerState, LedgerStep } from '@proof/core';
import type { V2ExerciseListItem, V2ExerciseView, LabView, V2CheckResult } from './api-v2';

export interface StepRecordV2 {
  step: LedgerStep;
  feedback: Feedback[];
}

export type V2AppState =
  | { phase: 'loading' }
  | { phase: 'error'; message: string }
  | { phase: 'pick'; exercises: V2ExerciseListItem[] }
  | { phase: 'work'; current: V2ExerciseView; ledger: LedgerState; steps: StepRecordV2[]; qedDone: boolean; submitError?: string }
  | { phase: 'lab'; ledger: LedgerState; steps: StepRecordV2[]; submitError?: string };

export function initialV2State(): V2AppState {
  return { phase: 'loading' };
}

export type V2Action =
  | { type: 'exercisesLoaded'; exercises: V2ExerciseListItem[] }
  | { type: 'loadError'; message: string }
  | { type: 'openExercise'; view: V2ExerciseView }
  | { type: 'backToPick' }
  | { type: 'submitFailed'; message: string }
  | { type: 'stepChecked'; step: LedgerStep; result: V2CheckResult }
  | { type: 'openLab'; view: LabView }
  | { type: 'labStepChecked'; step: LedgerStep; result: V2CheckResult };

export function v2Reducer(state: V2AppState, action: V2Action): V2AppState {
  switch (action.type) {
    case 'exercisesLoaded':
      return { phase: 'pick', exercises: action.exercises };
    case 'loadError':
      return { phase: 'error', message: action.message };
    case 'openExercise':
      return {
        phase: 'work',
        current: action.view,
        ledger: action.view.initialState,
        steps: [],
        qedDone: false,
        submitError: undefined,
      };
    case 'backToPick':
      return initialV2State();
    case 'submitFailed': {
      // 与 v1 同哲学：提交失败保留做题现场，仅在编辑器内提示重试
      //（Task 4 起实验台同构：lab 的提交失败也留在 lab 页提示，openLab/backToPick 时才清除）
      if (state.phase !== 'work' && state.phase !== 'lab') return state;
      return { ...state, submitError: action.message };
    }
    case 'openLab':
      // lab 无题目态：cfg 已含在账本里，直接以服务器下发的初始账本进入（submitError 一并清零）
      return { phase: 'lab', ledger: action.view.initialState, steps: [] };
    case 'stepChecked': {
      if (state.phase !== 'work') return state;
      const steps = [...state.steps, { step: action.step, feedback: action.result.feedback }];
      // ok 且返回了新账本才推进；失败或无状态变更保留现场仅追加步骤（与 v1 store 一致）
      if (action.result.ok && action.result.state !== null) {
        // v2 无目标列表可推导「完成」：证毕以 qed 步成功推进账本为准
        const qedDone = action.step.kind === 'qed' ? true : state.qedDone;
        return { ...state, ledger: action.result.state, steps, qedDone };
      }
      return { ...state, steps };
    }
    case 'labStepChecked': {
      // Task 4 补（Task 1 有意留白）：与 work 的 stepChecked 同哲学——
      // ok 且 state 非空才推进账本；失败保留现场仅记步骤。lab 无证毕目标，无 qedDone 概念
      if (state.phase !== 'lab') return state;
      const steps = [...state.steps, { step: action.step, feedback: action.result.feedback }];
      if (action.result.ok && action.result.state !== null) {
        return { ...state, ledger: action.result.state, steps };
      }
      return { ...state, steps };
    }
  }
}
