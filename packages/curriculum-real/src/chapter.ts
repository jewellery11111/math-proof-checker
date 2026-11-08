// 「实数理论」章节定义：模板全集 + 定理 + 谓词 + 概念绑定（计划 Task 14）
import {
  structuralTemplates, reasoningTemplates, contradictionTemplates, casesTemplates, citeTemplates, conceptTemplates,
} from '@proof/core';
import type { ChapterDefs } from '@proof/core';
import { PREDICATES, predicateMap } from './predicates';
import { THEOREMS } from './theorems';

export { PREDICATES, THEOREMS };

/** 背景公理组（展示用；引擎不检查其内容） */
export const AXIOM_IDS = ['field_axioms', 'order_axioms'] as const;

export const chapterDefs: ChapterDefs = {
  templates: [
    ...structuralTemplates,
    ...reasoningTemplates,
    ...contradictionTemplates,
    ...casesTemplates,
    ...citeTemplates,
    ...conceptTemplates,
  ],
  theorems: THEOREMS,
  predicates: predicateMap,
  concepts: {
    archTheoremId: 'archimedean',
    supTheoremId: 'supremum_principle',
    bwTheoremId: 'bolzano_weierstrass',
  },
};
