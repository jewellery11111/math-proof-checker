// 黄金回归 C：E8-E11 应用题（计划 Task 17）
import { describe, it, expect } from 'vitest';
import { appSqrt2 } from '../src/exercises/app-sqrt2';
import { appSupUnique } from '../src/exercises/app-sup-unique';
import { appNestedCommon } from '../src/exercises/app-nested-common';
import { appNestedOnePoint } from '../src/exercises/app-nested-one-point';
import { runGolden, runMistake } from './golden.a.test';

const cases = [
  { name: 'E8 √2 的存在性', ex: appSqrt2 },
  { name: 'E9 上确界唯一性', ex: appSupUnique },
  { name: 'E10 区间列 [0,1/n] 公共点', ex: appNestedCommon },
  { name: 'E11 公共点至多一个', ex: appNestedOnePoint },
] as const;

describe('黄金证明 C 组（应用题）', () => {
  for (const { name, ex } of cases) {
    it(`${name}：参考证明逐步全绿`, () => {
      const r = runGolden(ex);
      if (!r.ok) {
        const fail = r.trail[r.failedAt]!;
        console.error(`${name} 在第 ${r.failedAt} 步 [${fail.templateId}] 失败:`, fail.messages.join(' | '));
      }
      expect(r.ok).toBe(true);
    });
    it(`${name}：常见错误均触发预期错误码`, () => {
      const results = runMistake(ex);
      results.forEach((res, i) => {
        expect(res.hit, `${name} mistake#${i} 未触发预期错误（实际: ${res.codes.join(',')} @${res.at}）`).toBe(true);
      });
    });
  }
});
