// 全库验收（计划 Task 17）：引用完整性 + 黄金/错误回归已在 golden.* 覆盖
import { describe, it, expect } from 'vitest';
import { EXERCISES, getExercise, studentView } from '../src/exercises';
import { chapterDefs, THEOREMS } from '../src/chapter';
import { freeStmtVars, BUILTIN_PREDS } from '@proof/core';

describe('registry', () => {
  it('id 唯一', () => {
    const ids = EXERCISES.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('templateIds 与 whitelistTheoremIds 都能解析', () => {
    const templateIds = new Set(chapterDefs.templates.map((t) => t.id));
    const theoremIds = new Set(THEOREMS.map((t) => t.id));
    for (const e of EXERCISES) {
      for (const tid of e.templateIds) {
        expect(templateIds.has(tid), `${e.id} 的句式 ${tid} 不存在`).toBe(true);
      }
      for (const wid of e.whitelistTheoremIds) {
        expect(theoremIds.has(wid), `${e.id} 的定理 ${wid} 不存在`).toBe(true);
      }
    }
  });

  it('题干陈述中的章节谓词都已注册', () => {
    const walk = (s: typeof EXERCISES[number]['statement'], preds: Set<string>): void => {
      switch (s.kind) {
        case 'atom': preds.add(s.pred); break;
        case 'and': case 'or': s.parts.forEach((p) => walk(p, preds)); break;
        case 'implies': walk(s.antecedent, preds); walk(s.consequent, preds); break;
        case 'not': walk(s.inner, preds); break;
        case 'forall': case 'exists': walk(s.body, preds); break;
      }
    };
    for (const e of EXERCISES) {
      const preds = new Set<string>();
      walk(e.statement, preds);
      for (const p of preds) {
        if (BUILTIN_PREDS.has(p)) continue;
        expect(chapterDefs.predicates[p], `${e.id} 题干谓词 ${p} 未注册`).toBeDefined();
      }
    }
  });

  it('每题至少一条提示与一条参考证明', () => {
    for (const e of EXERCISES) {
      expect(e.hints.length, `${e.id} 缺提示`).toBeGreaterThanOrEqual(3);
      expect(e.referenceSteps.length, `${e.id} 缺参考证明`).toBeGreaterThan(0);
      expect(e.mistakes.length, `${e.id} 缺常见错误`).toBeGreaterThan(0);
    }
  });

  it('studentView 不含参考证明与错误数据', () => {
    const ex = getExercise('app-sup-unique')!;
    const view = studentView(ex);
    expect(view.theoremNames.length).toBeGreaterThan(0);
    expect(view.templates.length).toBeGreaterThan(0);
    expect(JSON.stringify(view)).not.toContain('referenceSteps');
    expect(JSON.stringify(view)).not.toContain('mistakes');
  });

  it('共 11 道题（6 等价链 + 阿基米德 + 4 应用）', () => {
    expect(EXERCISES.length).toBe(11);
    expect(freeStmtVars(EXERCISES[0]!.statement).length).toBeGreaterThanOrEqual(0);
  });
});
