import { describe, it, expect } from 'vitest';
import { gt, vr, num } from '../../src/statement';
import { mkLedger } from './helpers';
import { applyDecl } from '../../src/v2/decl';
import { applyQed } from '../../src/v2/qed';
import { setColor } from '../../src/v2/ledger';

const cfg = {
  conditionGroups: [[gt(vr('x', 'Real'), num('0'))]],
  conclusionGroups: [[gt(vr('y', 'Real'), num('1'))]],
  allowedTheoremFns: [],
};

it('条件与结论齐绿 → OK_PROVED', () => {
  let st = mkLedger(cfg);
  st = applyDecl(st, 'C', [], gt(vr('x', 'Real'), num('0'))).state ?? st;
  st = applyDecl(st, 'K', [], gt(vr('y', 'Real'), num('1'))).state ?? st;
  st = setColor(st, 'C', 'green');
  st = setColor(st, 'K', 'green');
  const r = applyQed(st);
  expect(r.ok).toBe(true);
  expect(r.feedback[0]!.code).toBe('OK_PROVED');
});

it('条件缺失 → E7_QED_CONDITION_MISSING', () => {
  let st = mkLedger(cfg);
  st = applyDecl(st, 'K', [], gt(vr('y', 'Real'), num('1'))).state ?? st;
  st = setColor(st, 'K', 'green');
  const r = applyQed(st);
  expect(r.ok).toBe(false);
  expect(r.feedback[0]!.code).toBe('E7_QED_CONDITION_MISSING');
});

it('结论缺失 → E7_QED_CONCLUSION_MISSING', () => {
  let st = mkLedger(cfg);
  st = applyDecl(st, 'C', [], gt(vr('x', 'Real'), num('0'))).state ?? st;
  st = setColor(st, 'C', 'green');
  const r = applyQed(st);
  expect(r.ok).toBe(false);
  expect(r.feedback[0]!.code).toBe('E7_QED_CONCLUSION_MISSING');
});

it('无条件题（空 conditionGroups）跳过条件关', () => {
  let st = mkLedger({ conditionGroups: [], conclusionGroups: cfg.conclusionGroups, allowedTheoremFns: [] });
  st = applyDecl(st, 'K', [], gt(vr('y', 'Real'), num('1'))).state ?? st;
  st = setColor(st, 'K', 'green');
  expect(applyQed(st).ok).toBe(true);
});
