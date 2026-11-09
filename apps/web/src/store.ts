// 做题状态机（计划 Task 19）：reducer 纯函数，可独立单测
import type { CheckResult, Feedback, ProofState, Step } from '@proof/core';
import type { ExerciseListItem, ExerciseView } from './api';

export interface StepRecord {
  step: Step;
  feedback: Feedback[];
}

export type AppState =
  | { phase: 'loading' }
  | { phase: 'error'; message: string }
  | { phase: 'pick'; exercises: ExerciseListItem[] }
  | { phase: 'work'; current: ExerciseView; proofState: ProofState; steps: StepRecord[]; done: boolean; submitError?: string };

export function initialState(): AppState {
  return { phase: 'loading' };
}

export type Action =
  | { type: 'exercisesLoaded'; exercises: ExerciseListItem[] }
  | { type: 'loadError'; message: string }
  | { type: 'openExercise'; view: ExerciseView }
  | { type: 'backToPick' }
  | { type: 'submitFailed'; message: string }
  | { type: 'stepChecked'; step: Step; result: CheckResult };

export function reducer(state: AppState, action: Action): AppState {
  switch (action.type) {
    case 'exercisesLoaded':
      return { phase: 'pick', exercises: action.exercises };
    case 'loadError':
      return { phase: 'error', message: action.message };
    case 'openExercise':
      return {
        phase: 'work',
        current: action.view,
        proofState: action.view.initialState,
        steps: [],
        done: false,
        submitError: undefined,
      };
    case 'backToPick':
      return initialState();
    case 'submitFailed': {
      // 审查 Important #4：提交失败保留做题现场，仅在编辑器内提示重试
      if (state.phase !== 'work') return state;
      return { ...state, submitError: action.message };
    }
    case 'stepChecked': {
      if (state.phase !== 'work') return state;
      const steps = [...state.steps, { step: action.step, feedback: action.result.feedback }];
      if (action.result.ok && action.result.state !== null) {
        return { ...state, proofState: action.result.state, steps, done: action.result.state.goals.length === 0 };
      }
      return { ...state, steps };
    }
  }
}
