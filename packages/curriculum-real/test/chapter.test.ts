import { describe, it, expect } from 'vitest';
import { chapterDefs, THEOREMS, PREDICATES } from '../src/chapter';
import { freeStmtVars, BUILTIN_PREDS } from '@proof/core';

const EXPECTED_TEMPLATES = [
  'take_any', 'assume_stmt', 'choose_witness', 'let_def',
  'claim_stmt', 'suffices', 'conclude_stmt', 'obtain_exists', 'note_calc',
  'assume_not', 'contradiction_end',
  'cases_stmt', 'case_decl', 'qed_step',
  'cite_theorem',
  'cite_arch', 'let_range', 'obtain_sup', 'let_recursive', 'take_subsequence', 'assume_cover',
];

describe('chapterDefs', () => {
  it('模板全集 21 条', () => {
    const ids = chapterDefs.templates.map((t) => t.id).sort();
    expect(ids).toEqual([...EXPECTED_TEMPLATES].sort());
  });

  it('定理引用的谓词都已注册', () => {
    for (const th of THEOREMS) {
      const stmts = [...th.premises, th.conclusion];
      const preds = new Set<string>();
      const walk = (s: typeof stmts[number]): void => {
        switch (s.kind) {
          case 'atom': preds.add(s.pred); break;
          case 'and': case 'or': s.parts.forEach(walk); break;
          case 'implies': walk(s.antecedent); walk(s.consequent); break;
          case 'not': walk(s.inner); break;
          case 'forall': case 'exists': walk(s.body); break;
        }
      };
      stmts.forEach(walk);
      for (const p of preds) {
        if (BUILTIN_PREDS.has(p)) continue;
        expect(chapterDefs.predicates[p], `定理 ${th.id} 的谓词 ${p} 未注册`).toBeDefined();
      }
    }
  });

  it('定理自由变量都在 argVars 中', () => {
    for (const th of THEOREMS) {
      const argNames = new Set(th.argVars.map((v) => v.name));
      const stmts = [...th.premises, th.conclusion];
      for (const s of stmts) {
        for (const v of freeStmtVars(s)) {
          expect(argNames.has(v), `定理 ${th.id} 的自由变量 ${v} 不在 argVars 中`).toBe(true);
        }
      }
    }
  });

  it('关键定理齐备（含阿基米德性质作为定理库成员）', () => {
    const ids = THEOREMS.map((t) => t.id);
    for (const id of ['archimedean', 'supremum_principle', 'monotone_convergence', 'nested_intervals', 'bolzano_weierstrass', 'accumulation_point', 'heine_borel', 'cauchy_criterion', 'sup_upper_bound', 'sup_least', 'sup_lt_not_bound', 'range_nonempty', 'seq_bound_to_range_bound', 'range_le_upper', 'range_mem_index', 'monotone_le', 'nat_bound_up', 'sup_least_on_nat', 'antisym']) {
      expect(ids, `缺少定理 ${id}`).toContain(id);
    }
  });

  it('谓词表含定义展开所需条目', () => {
    expect(PREDICATES.find((p) => p.id === '收敛')?.definition).toBeDefined();
    expect(PREDICATES.find((p) => p.id === '为上确界')?.definition).toBeDefined();
    expect(PREDICATES.find((p) => p.id === '非空')?.definition).toBeDefined();
    expect(PREDICATES.find((p) => p.id === '为闭区间套')?.definition).toBeDefined();
    expect(PREDICATES.find((p) => p.id === '是开覆盖')?.definition).toBeDefined();
    expect(PREDICATES.find((p) => p.id === '有聚点')?.definition).toBeDefined();
  });

  it('concepts 绑定三条定理', () => {
    expect(chapterDefs.concepts?.archTheoremId).toBe('archimedean');
    expect(chapterDefs.concepts?.supTheoremId).toBe('supremum_principle');
    expect(chapterDefs.concepts?.bwTheoremId).toBe('bolzano_weierstrass');
  });
});
