// v2 store 单元测试（计划 ③b Task 1）：纯 reducer 行为，T1 五条必测 + 在途保护语义
//（终审修复波：qedDone 死状态已删——完成横幅由 WorkPage 从 steps 的成功 qed 记录独立推导）
import { describe, it, expect } from 'vitest';
import { initLedger } from '@proof/core';
import type { LedgerConfig } from '@proof/core';
import { initialV2State, v2Reducer } from '../src/store-v2';
import type { V2AppState } from '../src/store-v2';
import type { V2ExerciseView, LabView, V2CheckResult } from '../src/api-v2';

// 最小账本配置：空条件/结论组 + 空定理白名单
const CFG: LedgerConfig = { conditionGroups: [], conclusionGroups: [], allowedTheoremFns: [] };

const view: V2ExerciseView = {
  id: 'e2-1', title: '例 1', statementZh: '∀n∈ℕ,(n>0)',
  initialState: initLedger(CFG),
  allowedTheorems: [],
};

// 夹具：work 态现场（ledger 为最小 LedgerState，无步骤，不在途）
function workState(): V2AppState {
  return { phase: 'work', current: view, ledger: view.initialState, steps: [], pending: false };
}

// 引擎成功返回的新账本（模拟推进：多了一条命题）
const okDecl: V2CheckResult = {
  ok: true,
  state: { ...view.initialState, order: ['P1'] },
  feedback: [{ code: 'OK_STEP', severity: 'success', message: 'ok' }],
};

// 引擎失败：state=null，仅反馈
const badDecl: V2CheckResult = {
  ok: false, state: null,
  feedback: [{ code: 'E0_PARSE_ERROR', severity: 'error', message: '不行' }],
};

// 成功但不改账本的步骤（如 qed 未通过 / 纯提示步）
const okNoState: V2CheckResult = {
  ok: true, state: null,
  feedback: [{ code: 'OK_STEP', severity: 'success', message: 'ok' }],
};

describe('v2Reducer', () => {
  it('①openExercise 进入 work 且 ledger=initialState', () => {
    const s = v2Reducer(initialV2State(), { type: 'openExercise', view });
    expect(s.phase).toBe('work');
    if (s.phase === 'work') {
      expect(s.ledger).toEqual(view.initialState);
      expect(s.steps).toEqual([]);
      expect(s.pending).toBe(false); // 新开题目不在途：提交入口可用
    }
  });
  it('②stepChecked 成功且 state 非空 → 推进 ledger 并记录步骤', () => {
    const s = v2Reducer(workState(), {
      type: 'stepChecked', step: { kind: 'decl', text: '命题 P1：n>0' }, result: okDecl,
    });
    if (s.phase !== 'work') throw new Error('not work');
    expect(s.ledger).toEqual(okDecl.state);
    expect(s.steps).toHaveLength(1);
    expect(s.steps[0]!.step.kind).toBe('decl');
    expect(s.steps[0]!.feedback[0]!.code).toBe('OK_STEP');
  });
  it('③stepChecked 失败（result.ok=false）→ 保留现场仅记步骤', () => {
    const before = workState();
    const s = v2Reducer(before, {
      type: 'stepChecked', step: { kind: 'decl', text: '命题 P1：n>0' }, result: badDecl,
    });
    // before 与 s 同步收窄（终审 M3：V2AppState 联合类型上直接取 .ledger 是 TS2339）
    if (before.phase !== 'work') throw new Error('not work');
    if (s.phase !== 'work') throw new Error('not work');
    expect(s.ledger).toEqual(before.ledger);
    expect(s.steps).toHaveLength(1);
    expect(s.steps[0]!.feedback[0]!.severity).toBe('error');
  });
  it('④stepChecked 成功但 state=null → ledger 不变', () => {
    const before = workState();
    const s = v2Reducer(before, {
      type: 'stepChecked', step: { kind: 'qed' }, result: okNoState,
    });
    if (before.phase !== 'work') throw new Error('not work');
    if (s.phase !== 'work') throw new Error('not work');
    expect(s.ledger).toEqual(before.ledger);
    expect(s.steps).toHaveLength(1);
  });
  it('⑤lab 初始化动作进入 lab 态', () => {
    const labView: LabView = { cfg: CFG, initialState: initLedger(CFG) };
    const s = v2Reducer(initialV2State(), { type: 'openLab', view: labView });
    expect(s.phase).toBe('lab');
    if (s.phase === 'lab') {
      expect(s.ledger).toEqual(labView.initialState);
      expect(s.steps).toEqual([]);
    }
  });
  it('⑥labStepChecked 成功且 state 非空 → 推进 lab 账本并记录步骤（Task 4 新动作）', () => {
    const labView: LabView = { cfg: CFG, initialState: initLedger(CFG) };
    const lab = v2Reducer(initialV2State(), { type: 'openLab', view: labView });
    const s = v2Reducer(lab, {
      type: 'labStepChecked', step: { kind: 'decl', text: 'lem P1 = n>0' }, result: okDecl,
    });
    if (s.phase !== 'lab') throw new Error('not lab');
    expect(s.ledger).toEqual(okDecl.state);
    expect(s.steps).toHaveLength(1);
    expect(s.steps[0]!.step.kind).toBe('decl');
    expect(s.steps[0]!.feedback[0]!.code).toBe('OK_STEP');
  });
  it('⑦labStepChecked 失败 / state=null → lab 保留现场仅记步骤', () => {
    const labView: LabView = { cfg: CFG, initialState: initLedger(CFG) };
    const lab = v2Reducer(initialV2State(), { type: 'openLab', view: labView });
    const fail = v2Reducer(lab, {
      type: 'labStepChecked', step: { kind: 'decl', text: 'lem P1 = n>0' }, result: badDecl,
    });
    if (fail.phase !== 'lab') throw new Error('not lab');
    expect(fail.ledger).toEqual(labView.initialState); // 失败不回滚推进
    expect(fail.steps).toHaveLength(1);
    const noState = v2Reducer(lab, {
      type: 'labStepChecked', step: { kind: 'qed' }, result: okNoState,
    });
    if (noState.phase !== 'lab') throw new Error('not lab');
    expect(noState.ledger).toEqual(labView.initialState);
    expect(noState.steps).toHaveLength(1);
  });
  it('⑧submitFailed 对 lab 态同样保留现场（work/lab 同哲学；openLab 重开时清除）', () => {
    const labView: LabView = { cfg: CFG, initialState: initLedger(CFG) };
    const lab = v2Reducer(initialV2State(), { type: 'openLab', view: labView });
    const s = v2Reducer(lab, { type: 'submitFailed', message: '服务器通信失败' });
    if (s.phase !== 'lab') throw new Error('not lab');
    expect(s.submitError).toBe('服务器通信失败');
    expect(s.ledger).toEqual(labView.initialState); // 现场保留
    // 重新进入实验台：submitError 清零
    const reopened = v2Reducer(s, { type: 'openLab', view: labView });
    if (reopened.phase !== 'lab') throw new Error('not lab');
    expect(reopened.submitError).toBeUndefined();
  });
  it('⑨submitStart 置 pending 且重复置位幂等；结果动作复位（终审 Important #2：连点提交保护）', () => {
    const started = v2Reducer(workState(), { type: 'submitStart' });
    if (started.phase !== 'work') throw new Error('not work');
    expect(started.pending).toBe(true);
    // 连点第二次提交：请求动作重复 dispatch 不产生第二次在途语义（UI 由 pending 持续禁用入口，
    // 杜绝第二步携带旧账本上送、乱序响应回退可见账本）
    const again = v2Reducer(started, { type: 'submitStart' });
    if (again.phase !== 'work') throw new Error('not work');
    expect(again.pending).toBe(true);
    // 结果到达即复位（成功推进账本的同时 pending 归 false，提交入口重新可用）
    const done = v2Reducer(again, {
      type: 'stepChecked', step: { kind: 'decl', text: '命题 P1：n>0' }, result: okDecl,
    });
    if (done.phase !== 'work') throw new Error('not work');
    expect(done.pending).toBe(false);
    expect(done.ledger).toEqual(okDecl.state);
  });
  it('⑩lab 在途同规则：submitStart 置位，submitFailed 复位（网络失败不得锁死提交入口）', () => {
    const labView: LabView = { cfg: CFG, initialState: initLedger(CFG) };
    const lab = v2Reducer(initialV2State(), { type: 'openLab', view: labView });
    if (lab.phase !== 'lab') throw new Error('not lab');
    expect(lab.pending).toBe(false);
    const started = v2Reducer(lab, { type: 'submitStart' });
    if (started.phase !== 'lab') throw new Error('not lab');
    expect(started.pending).toBe(true);
    const failed = v2Reducer(started, { type: 'submitFailed', message: '服务器通信失败' });
    if (failed.phase !== 'lab') throw new Error('not lab');
    expect(failed.pending).toBe(false);
    expect(failed.submitError).toBe('服务器通信失败');
  });
  it('qed 步成功推进 ledger：steps 记录 qed+成功反馈，供 WorkPage 推导完成横幅（qedDone 死状态已删）', () => {
    const qedResult: V2CheckResult = {
      ok: true, state: view.initialState,
      feedback: [{ code: 'OK_PROVED', severity: 'success', message: '证毕' }],
    };
    const s = v2Reducer(workState(), { type: 'stepChecked', step: { kind: 'qed' }, result: qedResult });
    if (s.phase !== 'work') throw new Error('not work');
    expect(s.ledger).toEqual(qedResult.state);
    // 横幅推导所需的两要素都在 steps 里：qed 步 + success 反馈（WorkPage.tsx 独立推导）
    expect(s.steps).toHaveLength(1);
    expect(s.steps[0]!.step.kind).toBe('qed');
    expect(s.steps[0]!.feedback[0]!.severity).toBe('success');
  });
});
