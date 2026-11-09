import { useReducer, useEffect } from 'react';
import { reducer, initialState } from './store';
import { fetchExercises, fetchExercise, postCheck } from './api';
import type { Step } from '@proof/core';
import { ExerciseCard } from './components/ExerciseCard';
import { ProofEditor } from './components/ProofEditor';
import { FeedbackPanel } from './components/FeedbackPanel';

export function App() {
  const [state, dispatch] = useReducer(reducer, initialState());

  const load = () => {
    fetchExercises()
      .then((exercises) => dispatch({ type: 'exercisesLoaded', exercises }))
      .catch((e: Error) => dispatch({ type: 'loadError', message: e.message }));
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (state.phase === 'loading') return <p className="muted">加载中……</p>;
  if (state.phase === 'error') {
    return (
      <main className="page">
        <p className="error-text">加载失败：{state.message}</p>
        <button className="submit-btn" onClick={() => { dispatch({ type: 'backToPick' }); load(); }}>重试</button>
      </main>
    );
  }

  if (state.phase === 'pick') {
    return (
      <main className="page">
        <h1>数学分析证明练习 · 实数理论</h1>
        <ul className="pick-list">
          {state.exercises.map((e) => (
            <li key={e.id}>
              <button
                className="pick-btn"
                onClick={() => {
                  fetchExercise(e.id)
                    .then((view) => dispatch({ type: 'openExercise', view }))
                    .catch((err: Error) => dispatch({ type: 'loadError', message: err.message }));
                }}
              >
                {e.title}
              </button>
            </li>
          ))}
        </ul>
      </main>
    );
  }

  const submit = (step: Step) => {
    postCheck({ exerciseId: state.current.id, state: state.proofState, step })
      .then((result) => dispatch({ type: 'stepChecked', step, result }))
      .catch((e: Error) => dispatch({ type: 'submitFailed', message: `服务器通信失败，请重试：${e.message}` }));
  };

  return (
    <main className="page three-col">
      <ExerciseCard current={state.current} />
      <ProofEditor current={state.current} proofState={state.proofState} steps={state.steps} done={state.done} submitError={state.submitError} onSubmit={submit} onBack={() => dispatch({ type: 'backToPick' })} />
      <FeedbackPanel proofState={state.proofState} steps={state.steps} />
    </main>
  );
}
