// 黄金回归：参考证明逐步全绿；错误证明触发预期错误码（计划 Task 15）
import { describe, it, expect } from 'vitest';
import { createChecker } from '@proof/core';
import type { ErrorCode, Step } from '@proof/core';
import { chapterDefs } from '../src/chapter';
import type { Exercise } from '../src/exercises/define';
import { eqSupToMonotone } from '../src/exercises/eq-sup-to-monotone';
import { eqMonotoneToNested } from '../src/exercises/eq-monotone-to-nested';
import { eqNestedToBw } from '../src/exercises/eq-nested-to-bw';

const checker = createChecker(chapterDefs);

export function runGolden(ex: Exercise) {
  let state = checker.initState(ex);
  const trail: { i: number; templateId: string; codes: string[]; messages: string[] }[] = [];
  for (let i = 0; i < ex.referenceSteps.length; i++) {
    const step = ex.referenceSteps[i]!;
    const r = checker.check(state, step);
    trail.push({
      i, templateId: step.templateId,
      codes: r.feedback.map((f) => f.code),
      messages: r.feedback.map((f) => f.message),
    });
    if (!r.ok || r.state === null) {
      return { ok: false as const, failedAt: i, trail };
    }
    state = r.state;
  }
  return { ok: state.goals.length === 0, failedAt: -1, trail, goalsLeft: state.goals.length } as const;
}

export function runMistake(ex: Exercise) {
  const results = ex.mistakes.map((m) => {
    let state = checker.initState(ex);
    for (let i = 0; i < m.steps.length; i++) {
      const r = checker.check(state, m.steps[i]!);
      if (!r.ok) {
        const codes = r.feedback.map((f) => f.code);
        const hit = m.expectCodes.every((c) => codes.includes(c));
        return { hit, codes, at: i };
      }
      if (r.state === null) return { hit: false, codes: ['<state-null>'], at: i };
      state = r.state;
    }
    return { hit: false, codes: ['<no-error>'], at: -1 };
  });
  return results;
}

describe('E1 黄金证明：确界原理 ⇒ 单调有界定理', () => {
  it('参考证明逐步全绿', () => {
    const r = runGolden(eqSupToMonotone);
    if (!r.ok) {
      const fail = r.trail[r.failedAt]!;
      console.error(`E1 在第 ${r.failedAt} 步 [${fail.templateId}] 失败:`, fail.messages.join(' | '));
      console.error('前一步:', JSON.stringify(r.trail[r.failedAt - 1], null, 0));
    }
    expect(r.ok).toBe(true);
  });
  it('常见错误均触发预期错误码', () => {
    const results = runMistake(eqSupToMonotone);
    results.forEach((res, i) => {
      expect(res, `mistake#${i} 未触发预期错误（实际: ${res.codes.join(',')} @${res.at}）`).toEqual({ hit: true, codes: expect.any(Array), at: expect.any(Number) });
      expect(res.hit).toBe(true);
    });
  });
});

describe('E2 黄金证明：单调有界定理 ⇒ 闭区间套定理', () => {
  it('参考证明逐步全绿', () => {
    const r = runGolden(eqMonotoneToNested);
    if (!r.ok) {
      const fail = r.trail[r.failedAt]!;
      console.error(`E2 在第 ${r.failedAt} 步 [${fail.templateId}] 失败:`, fail.messages.join(' | '));
    }
    expect(r.ok).toBe(true);
  });
  it('常见错误均触发预期错误码', () => {
    const results = runMistake(eqMonotoneToNested);
    results.forEach((res, i) => {
      expect(res.hit, `mistake#${i} 未触发预期错误（实际: ${res.codes.join(',')} @${res.at}）`).toBe(true);
    });
  });
});

describe('E3 黄金证明：闭区间套定理 ⇒ 致密性定理', () => {
  it('参考证明逐步全绿', () => {
    const r = runGolden(eqNestedToBw);
    if (!r.ok) {
      const fail = r.trail[r.failedAt]!;
      console.error(`E3 在第 ${r.failedAt} 步 [${fail.templateId}] 失败:`, fail.messages.join(' | '));
    }
    expect(r.ok).toBe(true);
  });
  it('常见错误均触发预期错误码', () => {
    const results = runMistake(eqNestedToBw);
    results.forEach((res, i) => {
      expect(res.hit, `mistake#${i} 未触发预期错误（实际: ${res.codes.join(',')} @${res.at}）`).toBe(true);
    });
  });
});
