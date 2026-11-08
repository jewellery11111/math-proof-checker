// 题库注册表与全库验收数据（计划 Task 17）
import type { ChapterDefs, Stmt, Step } from '@proof/core';
import { chapterDefs, THEOREMS } from '../chapter';
import { eqSupToMonotone } from './eq-sup-to-monotone';
import { eqMonotoneToNested } from './eq-monotone-to-nested';
import { eqNestedToBw } from './eq-nested-to-bw';
import { eqBwToAccumulation } from './eq-bw-to-accumulation';
import { eqAccumulationToCover } from './eq-accumulation-to-cover';
import { eqCoverToSup } from './eq-cover-to-sup';
import { archFromSup } from './arch-from-sup';
import { appSqrt2 } from './app-sqrt2';
import { appSupUnique } from './app-sup-unique';
import { appNestedCommon } from './app-nested-common';
import { appNestedOnePoint } from './app-nested-one-point';
import type { Exercise } from './define';

export type { Exercise };

export const EXERCISES: Exercise[] = [
  eqSupToMonotone,
  eqMonotoneToNested,
  eqNestedToBw,
  eqBwToAccumulation,
  eqAccumulationToCover,
  eqCoverToSup,
  archFromSup,
  appSqrt2,
  appSupUnique,
  appNestedCommon,
  appNestedOnePoint,
];

export function getExercise(id: string): Exercise | undefined {
  return EXERCISES.find((e) => e.id === id);
}

/** 学生视图：不含参考证明与常见错误（spec §7） */
export function studentView(ex: Exercise, chapter: ChapterDefs = chapterDefs) {
  return {
    id: ex.id,
    title: ex.title,
    statement: ex.statement as Stmt,
    theoremNames: ex.whitelistTheoremIds.map(
      (id) => chapter.theorems.find((t) => t.id === id)?.zhName ?? id,
    ),
    templates: ex.templateIds
      .map((id) => chapter.templates.find((t) => t.id === id))
      .filter((t) => t !== undefined)
      .map((t) => ({ id: t.id, label: t.label, zhPattern: t.zhPattern, slotSpecs: t.slotSpecs })),
    hints: ex.hints,
  };
}

export type { Step };
