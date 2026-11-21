import { describe, it, expect } from 'vitest';
import { gt, vr } from '../../src/statement';
import { initLedger, assertedForm } from '../../src/v2/types';
import type { LedgerState, PropEntry, VarEntry } from '../../src/v2/types';
import {
  declareProp, declareVar, activateVar, setColor, recordEdge,
  isEstablished, visiblePropIds, openBranch, closeBranchWith, abortBranch, branchError,
} from '../../src/v2/ledger';
import { emptyCfg, mkLedger, num0, prop } from './helpers';

describe('声明与激活', () => {
  it('declareProp 入账保序，owner 变量性质链追加', () => {
    let st = mkLedger();
    st = declareVar(st, { name: 's', sort: 'Real', active: true, props: [] });
    st = declareProp(st, { id: 's.p', owner: 's', params: [], formula: gt(vr('s', 'Real'), num0()), color: 'blue', badge: null, source: 'theorem' });
    expect(st.order).toEqual(['s.p']);
    expect(st.vars['s']!.props).toEqual(['s.p']);
  });
  it('* 新变量激活前 isEstablished 不可见（变量由承载命题激活）', () => {
    let st = mkLedger();
    st = declareVar(st, { name: 'x0', sort: 'Real', active: false, props: [] });
    st = declareProp(st, prop('S'));
    st = setColor(st, 'S', 'blue');
    st = activateVar(st, 'x0', 'S');
    expect(st.vars['x0']!.active).toBe(true);
    expect(st.vars['x0']!.activatedBy).toBe('S');
  });
});

describe('反证分枝', () => {
  it('closeBranchWith：目标命题改绿、分枝命题/边回滚、激活回滚', () => {
    let st = mkLedger();
    st = declareProp(st, prop('T', 'gray'));            // 反证目标（枝外）
    st = declareVar(st, { name: 'x0', sort: 'Real', active: false, props: [] });
    st = openBranch(st, 'T');
    st = declareProp(st, prop('S', 'gray'));
    st = setColor(st, 'S', 'blue');
    st = activateVar(st, 'x0', 'S');
    st = recordEdge(st, { premises: ['S'], conclusion: 'S' });
    st = closeBranchWith(st);
    expect(st.props['S']).toBeUndefined();
    expect(st.order).toEqual(['T']);
    expect(st.edges).toEqual([]);
    expect(st.vars['x0']!.active).toBe(false);          // 激活回滚
    expect(st.props['T']!.color).toBe('green');         // refutationTarget 并入
    expect(st.refutationTarget).toBeNull();
    expect(st.branch).toBeNull();
  });
  it('abortBranch：同样的回滚但不改任何颜色', () => {
    let st = mkLedger();
    st = declareProp(st, prop('T'));
    st = openBranch(st, 'T');
    st = declareProp(st, prop('S'));
    st = setColor(st, 'S', 'blue');
    st = abortBranch(st);
    expect(st.props['S']).toBeUndefined();
    expect(st.props['T']!.color).toBe('gray');
  });
  it('未开枝时 close/abort 与 branchError', () => {
    const st = mkLedger();
    expect(branchError(st)).toBeNull();
    expect(() => closeBranchWith(st)).toThrow();
    expect(() => abortBranch(st)).toThrow();
  });
});
