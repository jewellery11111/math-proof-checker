// 黄金回归 B：E4-E7（计划 Task 16）
import { describe, it, expect } from 'vitest';
import { chapterDefs } from '../src/chapter';
import { eqBwToAccumulation } from '../src/exercises/eq-bw-to-accumulation';
import { eqAccumulationToCover } from '../src/exercises/eq-accumulation-to-cover';
import { eqCoverToSup } from '../src/exercises/eq-cover-to-sup';
import { archFromSup } from '../src/exercises/arch-from-sup';
import { runGolden, runMistake } from './golden.a.test';

const cases = [
  { name: 'E4 致密性 ⇒ 聚点', ex: eqBwToAccumulation },
  { name: 'E5 聚点 ⇒ 有限覆盖', ex: eqAccumulationToCover },
  { name: 'E6 有限覆盖 ⇒ 确界原理', ex: eqCoverToSup },
  { name: 'E7 确界原理 ⇒ 阿基米德性质', ex: archFromSup },
] as const;

describe('黄金证明 B 组', () => {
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

void chapterDefs;
