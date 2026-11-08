// 题目构造与教师元数据（计划 Task 14 Interfaces）
import type { ExerciseConfig, Step, ErrorCode } from '@proof/core';

export interface TeacherMeta {
  hints: string[];
  referenceSteps: Step[];
  mistakes: { steps: Step[]; expectCodes: ErrorCode[]; note: string }[];
}

export type Exercise = ExerciseConfig & TeacherMeta;

export function defineExercise(input: Exercise): Exercise {
  return input;
}
