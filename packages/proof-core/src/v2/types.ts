// v2 命题账本核心类型（spec §3/§4/§5）
import type { Sort, Stmt, Term } from '../types';

export type PropColor = 'gray' | 'yellow' | 'blue' | 'green';
export type PropBadge = 'unverified-link' | 'cad-verified' | null;

/** 条件声明参数四分类（spec §3.2 表）：形参 / 引用现有 / 绑定现有项 / 命题内新建 */
export type ParamKind = 'formal' | 'ref' | 'bound' | 'new';
export interface ParamDecl {
  name: string;
  sort: Sort;
  kind: ParamKind;
  /** bound：绑定的项（声明时即代入公式）；new：初始化项（可无） */
  initTerm?: Term;
}

export type PropSource =
  | 'declared' | 'translation' | 'refutation' | 'judgment' | 'theorem' | 'notice' | 'construct';

export interface PropEntry {
  id: string;
  /** 变量绑定性质（定理函数/构造产出，如 s.p、Iₙ.init）；独立 lem 命题为空 */
  owner?: string;
  params: ParamDecl[];
  formula: Stmt;            // 形参以自由变量出现
  color: PropColor;
  badge: PropBadge;
  source: PropSource;
}

/** 命题关系边：多前提合取推出一结论；仅审计通过的边入账（裁决 Q9） */
export interface RelEdge { premises: string[]; conclusion: string; }

export interface VarEntry {
  name: string;
  sort: Sort;
  /** 灰命题里的 * 新变量激活前不可用于审计与函数参数（spec §3.2） */
  active: boolean;
  /** 激活来源命题（兼作 ∃-见证绑定，audit 规则 8 用） */
  activatedBy?: string;
  initTerm?: Term;
  props: string[];
}

export interface LedgerConfig {
  /** 条件命题等价组：直译审计 + 证毕条件关（每组内任一成员一致即过） */
  conditionGroups: Stmt[][];
  /** 结论命题等价组：证毕结论关（每组内存在绿色成员即过） */
  conclusionGroups: Stmt[][];
  allowedTheoremFns: string[];
}

export interface BranchFrame {
  propIds: string[];
  edgeCount: number;                       // 进枝时 edges.length
  activated: string[];
  newVars: string[];                       // 分枝内新建变量名（回滚删除）
  prevVarState: Record<string, boolean>;   // 回滚恢复用
}

export interface LedgerState {
  props: Record<string, PropEntry>;
  order: string[];                         // 声明顺序（右栏展示）
  edges: RelEdge[];
  vars: Record<string, VarEntry>;
  branch: BranchFrame | null;              // 反证分枝，单层
  refutationTarget: string | null;         // 反证语句 q 空位命题（矛盾语句审计用）
  cfg: LedgerConfig;
}

/** v2 语句步骤（引擎输入；文本解析见 v2/statements.ts） */
export type LedgerStep =
  | { kind: 'decl'; text: string }
  | { kind: 'construct'; text: string }
  | { kind: 'judge'; premises: string[]; conclusion: string }
  | { kind: 'translate'; conclusion: string }
  | { kind: 'refute'; target: string; negate: string; inlineDecl?: string }
  | { kind: 'contradiction'; left: string; right: string; qed: string }
  | { kind: 'notice'; prop: string }
  | { kind: 'theoremFn'; fn: string; args: string[]; outVar: string; premises: string[]; conclusion?: string }
  | { kind: 'qed' }
  | { kind: 'abortRefutation' };

/** 断言闭包（spec §3.2）：formal 折 ∀、new 折 ∃；ref/bound 保持自由（bound 已在声明时代入） */
export function assertedForm(entry: PropEntry): Stmt {
  let s: Stmt = entry.formula;
  // 逆序折叠：∃ 新变量在内层、∀ 形参在外层，各组内保持声明序（"∀ 形参 → ∃ 新变量"）
  for (let i = entry.params.length - 1; i >= 0; i--) {
    const prm = entry.params[i]!;
    if (prm.kind === 'new') s = { kind: 'exists', var: prm.name, sort: prm.sort, body: s };
  }
  for (let i = entry.params.length - 1; i >= 0; i--) {
    const prm = entry.params[i]!;
    if (prm.kind === 'formal') s = { kind: 'forall', var: prm.name, sort: prm.sort, body: s };
  }
  return s;
}

export function initLedger(cfg: LedgerConfig): LedgerState {
  return {
    props: {}, order: [], edges: [], vars: {},
    branch: null, refutationTarget: null, cfg,
  };
}
