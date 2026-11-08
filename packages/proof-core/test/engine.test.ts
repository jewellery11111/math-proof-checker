import { describe, it, expect } from 'vitest';
import { createChecker } from '../src/engine';
import type { TemplateHandler, ChapterDefs } from '../src/engine';
import { initState } from '../src/state';
import { atom } from '../src/statement';

const noop: TemplateHandler = {
  id: 'noop', label: '空步', zhPattern: '空步。', slotSpecs: [],
  check: (ctx) => ({
    state: { ...ctx.state, goals: ctx.state.goals.slice(0, -1), marks: ctx.state.marks.slice(0, -1) },
    feedback: [{ code: 'OK_STEP', severity: 'success', message: 'ok' }],
  }),
};
const chapter: ChapterDefs = { templates: [noop], theorems: [], predicates: {} };
const cfg = { id: 'e', title: 't', statement: atom('p'), whitelistTheoremIds: [], templateIds: ['noop'] };

describe('engine.check', () => {
  it('未知 templateId 不崩溃（Review Focus #1）', () => {
    const c = createChecker(chapter);
    const r = c.check(initState(cfg), { templateId: 'nope', slots: {} });
    expect(r.ok).toBe(false);
    expect(r.state).toBeNull();
    expect(r.feedback[0]!.code).toBe('E0_UNKNOWN_TEMPLATE');
  });
  it('完成后继续提交报 E3_ALREADY_COMPLETE（Review Focus #3）', () => {
    const c = createChecker(chapter);
    const s0 = initState(cfg);
    const r1 = c.check(s0, { templateId: 'noop', slots: {} });
    expect(r1.ok).toBe(true);
    const r2 = c.check(r1.state!, { templateId: 'noop', slots: {} });
    expect(r2.ok).toBe(false);
    expect(r2.feedback[0]!.code).toBe('E3_ALREADY_COMPLETE');
  });
  it('目标清空时追加里程碑反馈', () => {
    const c = createChecker(chapter);
    const r = c.check(initState(cfg), { templateId: 'noop', slots: {} });
    expect(r.feedback.some((f) => f.code === 'OK_MILESTONE_COMPLETE')).toBe(true);
  });
  it('本题未启用的句式被拒绝', () => {
    const c = createChecker(chapter);
    const cfg2 = { ...cfg, templateIds: [] };
    const r = c.check(initState(cfg2), { templateId: 'noop', slots: {} });
    expect(r.ok).toBe(false);
    expect(r.feedback[0]!.code).toBe('E0_UNKNOWN_TEMPLATE');
  });
  it('handler 抛异常被捕获为错误反馈而非崩溃', () => {
    const bad: TemplateHandler = { ...noop, id: 'bad', check: () => { throw new Error('boom'); } };
    const c = createChecker({ templates: [bad], theorems: [], predicates: {} });
    const r = c.check(initState({ ...cfg, templateIds: ['bad'] }), { templateId: 'bad', slots: {} });
    expect(r.ok).toBe(false);
    expect(r.state).toBeNull();
    expect(r.feedback[0]!.message).toContain('boom');
  });
});
