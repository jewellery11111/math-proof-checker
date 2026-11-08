// 引擎主循环（计划 Task 7）。纯函数：check(state, step) → CheckResult。
import type { Stmt, Sort } from './types';
import type { ProofState, ExerciseConfig } from './state';
import { initState } from './state';
import type { TheoremLike } from './matcher';
import type { Feedback, ErrorCode } from './feedback';
import { fb, mkMsg } from './feedback';
import { alphaEqualSym } from './matcher';
import { stmtToZh } from './render';
import { conjuncts } from './matcher';

export interface TemplateContext {
  state: ProofState;
  chapter: ChapterDefs;
}

export interface SlotSpec {
  key: string;
  label: string;
  kind: 'stmt' | 'term' | 'ident' | 'sort' | 'expr' | 'thmId';
  required?: boolean;
}

export interface TemplateHandler {
  id: string;
  label: string;
  zhPattern: string;
  slotSpecs: SlotSpec[];
  check(ctx: TemplateContext, slots: Record<string, string>): { state?: ProofState; feedback: Feedback[] };
}

export interface PredDef {
  zhName: string;
  argSorts: (Sort | '*')[];
  definition?: Stmt;
  /** 定义展开时，定义中自由变量按位置对应原子谓词的参数名 */
  paramNames?: string[];
}

export interface ChapterDefs {
  templates: TemplateHandler[];
  theorems: TheoremLike[];
  predicates: Record<string, PredDef>;
  concepts?: {
    archTheoremId?: string;
    supTheoremId?: string;
    bwTheoremId?: string;
  };
}

export interface Step {
  templateId: string;
  slots: Record<string, string>;
}

export interface CheckResult {
  state: ProofState | null;
  feedback: Feedback[];
  ok: boolean;
}

export interface ProofChecker {
  initState(cfg: ExerciseConfig): ProofState;
  check(state: ProofState, step: Step): CheckResult;
}

// 供各模板共享的语境工具
export function chapterTheorem(chapter: ChapterDefs, id: string): TheoremLike | undefined {
  return chapter.theorems.find((t) => t.id === id);
}

export function predicateDef(chapter: ChapterDefs, id: string): { zhName: string; definition?: Stmt } | undefined {
  return chapter.predicates[id];
}

/** 帮助模板做 E1 检查：目标文本里未引入的自由变量名 */
export function varsMissing(known: Iterable<string>, free: string[]): string[] {
  const set = new Set(known);
  return [...new Set(free)].filter((v) => !set.has(v));
}

// Sort 类型仅用于 SlotSpec 标注
export type { Sort };

export function createChecker(chapter: ChapterDefs): ProofChecker {
  const templateMap = new Map(chapter.templates.map((t) => [t.id, t]));
  return {
    initState(cfg: ExerciseConfig): ProofState {
      return initState(cfg);
    },
    check(state: ProofState, step: Step): CheckResult {
      const handler = templateMap.get(step.templateId);
      if (handler === undefined) {
        return {
          ok: false, state: null,
          feedback: [fb.error('E0_UNKNOWN_TEMPLATE', mkMsg('E0_UNKNOWN_TEMPLATE', { id: step.templateId }))],
        };
      }
      if (state.goals.length === 0) {
        return {
          ok: false, state: null,
          feedback: [fb.error('E3_ALREADY_COMPLETE', mkMsg('E3_ALREADY_COMPLETE', {}))],
        };
      }
      // 目标归约：蕴含式目标的前件已是事实时，化为后件（→-elim；经典等价）
      const reduction: Feedback[] = [];
      let working = state;
      for (let guard = 0; guard < 8; guard++) {
        const top = working.goals[working.goals.length - 1]!;
        if (top.stmt.kind !== 'implies') break;
        const ante = top.stmt.antecedent;
        const known = [...working.assumptions, ...working.assertions].some((f) => {
          if (alphaEqualSym(f.stmt, ante)) return true;
          return f.stmt.kind === 'atom' && conjunctsOf(f.stmt).some((c) => alphaEqualSym(c, ante));
        });
        if (!known) break;
        working = { ...working, goals: [...working.goals.slice(0, -1), { ...top, stmt: top.stmt.consequent }] };
        reduction.push(fb.info('OK_STEP', `前提「${stmtToZh(ante)}」已确立，目标化为：${stmtToZh(top.stmt.consequent)}`));
      }
      if (!state.allowedTemplateIds.includes(step.templateId)) {
        return {
          ok: false, state: null,
          feedback: [fb.error('E0_UNKNOWN_TEMPLATE', `本题未启用句式「${handler.label}」。`)],
        };
      }
      let out: { state?: ProofState; feedback: Feedback[] };
      try {
        out = handler.check({ state: working, chapter }, step.slots);
      } catch (e) {
        return {
          ok: false, state: null,
          feedback: [fb.error('E0_UNKNOWN_TEMPLATE', `句式执行出错：${e instanceof Error ? e.message : String(e)}`)],
        };
      }
      const hasError = out.feedback.some((f) => f.severity === 'error');
      const ok = !hasError;
      // ok 时始终回传状态（句式未改变状态则回传原状态），消费端无须判空
      const newState: ProofState | null = ok ? (out.state !== undefined ? out.state : working) : null;
      const feedback = [...reduction, ...out.feedback];
      if (ok && newState !== null && newState.goals.length === 0) {
        feedback.push(fb.ok('OK_MILESTONE_COMPLETE', mkMsg('OK_MILESTONE_COMPLETE', {})));
      }
      return { state: newState, feedback, ok };
    },
  };
}

// —— 供模板使用的反馈码集合别名（TS 类型再导出） ——
export type { ErrorCode, Feedback };

function conjunctsOf(s: Stmt): Stmt[] {
  return conjuncts(s);
}
