// 左栏：题目卡（题干/白名单/提示阶梯）
import { useState } from 'react';
import type { ExerciseView } from '../api';
import { stmtToZh } from '@proof/core';
import { Math as MathTex } from './Math';

export function ExerciseCard({ current }: { current: ExerciseView }) {
  const [hintLevel, setHintLevel] = useState(0);
  return (
    <section className="card">
      <h2 className="card-title">{current.title}</h2>
      <div className="statement">
        <MathTex tex={stmtToZh(current.statement)} />
      </div>
      <h3>可用定理</h3>
      <ul className="whitelist">
        {current.theoremNames.map((n) => (
          <li key={n}>{n}</li>
        ))}
      </ul>
      <button className="hint-btn" onClick={() => setHintLevel((l) => Math.min(l + 1, current.hints.length))}>
        提示（{hintLevel}/{current.hints.length}）
      </button>
      <ol className="hints">
        {current.hints.slice(0, hintLevel).map((h, i) => (
          <li key={i}>{h}</li>
        ))}
      </ol>
    </section>
  );
}
