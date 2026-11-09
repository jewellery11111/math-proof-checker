// API 客户端（计划 Task 19）
import type { Stmt, ProofState, CheckResult } from '@proof/core';

export interface SlotSpec {
  key: string;
  label: string;
  kind: 'stmt' | 'term' | 'ident' | 'sort' | 'expr' | 'thmId';
  required?: boolean;
}

export interface TemplateView {
  id: string;
  label: string;
  zhPattern: string;
  slotSpecs: SlotSpec[];
}

export interface ExerciseListItem {
  id: string;
  title: string;
  statementZh: string;
}

export interface ExerciseView {
  id: string;
  title: string;
  statement: Stmt;
  theoremNames: string[];
  templates: TemplateView[];
  hints: string[];
  initialState: ProofState;
}

async function json<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error ?? `请求失败（${res.status}）`);
  }
  return res.json() as Promise<T>;
}

export function fetchExercises(): Promise<ExerciseListItem[]> {
  return fetch('/api/exercises').then((r) => json<ExerciseListItem[]>(r));
}

export function fetchExercise(id: string): Promise<ExerciseView> {
  return fetch(`/api/exercises/${encodeURIComponent(id)}`).then((r) => json<ExerciseView>(r));
}

export function postCheck(body: {
  exerciseId: string;
  state: ProofState;
  step: { templateId: string; slots: Record<string, string> };
}): Promise<CheckResult> {
  return fetch('/api/check', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }).then((r) => json<CheckResult>(r));
}
