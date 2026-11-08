// 证明状态（计划 Task 5）
import type { Sort, Stmt, Term } from './types';

export interface VarBinding {
  name: string;
  sort: Sort;
  kind: 'quantified' | 'assumed' | 'defined' | 'recursive';
  definedAs?: Term;
  /** let_recursive 的构造备注（引擎不验证其内容） */
  recNote?: string;
}

export interface Fact {
  stmt: Stmt;
  unverified?: boolean;
  from: string;
}

export interface Goal {
  stmt: Stmt;
  requiresCaseDecl?: Stmt;
  /** claim_stmt 压入时的断言原文（子目标被量词改写后完成时，父层断言取原文） */
  claim?: Stmt;
}

export interface ProofState {
  goals: Goal[];
  vars: Record<string, VarBinding>;
  assumptions: Fact[];
  assertions: Fact[];
  /** 与 goals 对齐：goals[i] 进入时 assertions.length */
  marks: number[];
  allowedTheoremIds: string[];
  allowedTemplateIds: string[];
}

export interface ExerciseConfig {
  id: string;
  title: string;
  statement: Stmt;
  whitelistTheoremIds: string[];
  templateIds: string[];
}

export function initState(cfg: ExerciseConfig): ProofState {
  return {
    goals: [{ stmt: cfg.statement }],
    vars: {},
    assumptions: [],
    assertions: [],
    marks: [0],
    allowedTheoremIds: [...cfg.whitelistTheoremIds],
    allowedTemplateIds: [...cfg.templateIds],
  };
}

export function currentGoal(s: ProofState): Goal | null {
  return s.goals[s.goals.length - 1] ?? null;
}

export function allFacts(s: ProofState): Fact[] {
  return [...s.assumptions, ...s.assertions];
}

/** 不可变更新：压入目标并同步 marks */
export function pushGoal(s: ProofState, goal: Goal): ProofState {
  return {
    ...s,
    goals: [...s.goals, goal],
    marks: [...s.marks, s.assertions.length],
  };
}

/** 不可变更新：弹出栈顶目标并同步 marks */
export function popGoal(s: ProofState): ProofState {
  return {
    ...s,
    goals: s.goals.slice(0, -1),
    marks: s.marks.slice(0, -1),
  };
}
