// v2 账本操作：全部不可变（spec §4）
import type { LedgerState, PropColor, PropBadge, PropEntry, RelEdge, VarEntry } from './types';

export function declareVar(st: LedgerState, v: VarEntry): LedgerState {
  // 分枝内新建变量自动登记，回滚时删除
  const marked = st.branch === null ? st : { ...st, branch: { ...st.branch, newVars: [...st.branch.newVars, v.name] } };
  return { ...marked, vars: { ...marked.vars, [v.name]: v } };
}

export function declareProp(st: LedgerState, entry: PropEntry): LedgerState {
  const vars = entry.owner && st.vars[entry.owner]
    ? { ...st.vars, [entry.owner]: { ...st.vars[entry.owner]!, props: [...st.vars[entry.owner]!.props, entry.id] } }
    : st.vars;
  // 分枝内声明的命题自动登记，回滚时删除
  const marked = st.branch === null ? st : { ...st, branch: { ...st.branch, propIds: [...st.branch.propIds, entry.id] } };
  return { ...marked, props: { ...marked.props, [entry.id]: entry }, order: [...marked.order, entry.id], vars };
}

export function setColor(st: LedgerState, id: string, color: PropColor, badge: PropBadge = null): LedgerState {
  const cur = st.props[id];
  if (cur === undefined) throw new Error(`setColor: 未知命题 ${id}`);
  return { ...st, props: { ...st.props, [id]: { ...cur, color, badge } } };
}

export function recordEdge(st: LedgerState, edge: RelEdge): LedgerState {
  return { ...st, edges: [...st.edges, edge] };
}

export function activateVar(st: LedgerState, name: string, byProp: string): LedgerState {
  const v = st.vars[name];
  if (v === undefined) throw new Error(`activateVar: 未知变量 ${name}`);
  // 激活前状态自动进回滚表
  const marked = st.branch === null
    ? st
    : { ...st, branch: { ...st.branch, activated: [...st.branch.activated, name], prevVarState: { ...st.branch.prevVarState, [name]: v.active } } };
  return { ...marked, vars: { ...marked.vars, [name]: { ...v, active: true, activatedBy: byProp } } };
}

export function isEstablished(st: LedgerState, id: string): boolean {
  return st.props[id] !== undefined && st.props[id]!.color !== 'gray';
}

export function visiblePropIds(st: LedgerState): string[] {
  return st.order;
}

export function branchError(st: LedgerState): string | null {
  return st.branch === null ? null : '反证分支进行中：请先完成矛盾语句或放弃反证。';
}

export function openBranch(st: LedgerState, targetPropId: string): LedgerState {
  if (st.branch !== null) throw new Error('branch already open');
  return {
    ...st, refutationTarget: targetPropId,
    branch: { propIds: [], edgeCount: st.edges.length, activated: [], newVars: [], prevVarState: {} },
  };
}

function rollback(st: LedgerState): LedgerState {
  const branch = st.branch!;
  const props = { ...st.props };
  const order = st.order.filter((id) => !branch.propIds.includes(id));
  for (const id of branch.propIds) delete props[id];
  const vars = { ...st.vars };
  for (const name of branch.activated) {
    const v = vars[name]!;
    vars[name] = { ...v, active: branch.prevVarState[name] ?? false, activatedBy: undefined };
  }
  for (const name of branch.newVars) delete vars[name];
  return { ...st, props, order, vars, edges: st.edges.slice(0, branch.edgeCount), branch: null };
}

export function closeBranchWith(st: LedgerState): LedgerState {
  if (st.branch === null) throw new Error('no branch');
  const target = st.refutationTarget!;
  const out = rollback({ ...st, refutationTarget: null });
  return setColor(out, target, 'green');
}

export function abortBranch(st: LedgerState): LedgerState {
  if (st.branch === null) throw new Error('no branch');
  return rollback({ ...st, refutationTarget: null });
}

/** 账本变量排序表（auditor sortEnv / parse env 共用） */
export function envOfState(st: LedgerState): Record<string, import('../types').Sort> {
  return Object.fromEntries(Object.values(st.vars).map((v) => [v.name, v.sort]));
}
