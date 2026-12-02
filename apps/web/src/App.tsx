// App（计划 ③b Task 4 改造为 v2 入口）：主界面占位题列表 + 实验台/录入按钮 + work/lab 渲染分支。
// v1 页面组件文件全部保留（回滚安全），仅本接线点切换到 v2 API/store/页面组件；
// 前端零判定逻辑：一切成败以服务器 feedback 为准，这里只做请求与状态分发
import { useReducer, useEffect } from 'react';
import { initialV2State, v2Reducer } from './store-v2';
import { fetchV2Exercises, fetchV2Exercise, fetchV2Lab, postV2Check, postV2LabCheck } from './api-v2';
import type { LedgerStep } from '@proof/core';
import { WorkPage } from './components/v2/WorkPage';
import { LabPage } from './components/v2/LabPage';

export function App() {
  const [state, dispatch] = useReducer(v2Reducer, initialV2State());

  const load = () => {
    fetchV2Exercises()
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

  // —— 主界面（spec §1.1/§9）：右上「实验台」+「录入题目」空按钮，题目区只放 3 道占位题 ——
  if (state.phase === 'pick') {
    return (
      <main className="page">
        <header className="v2-home-bar">
          <h1>数学分析证明练习</h1>
          <div className="v2-home-actions">
            <button
              type="button"
              className="v2-lab-btn"
              onClick={() => {
                fetchV2Lab()
                  .then((view) => dispatch({ type: 'openLab', view }))
                  .catch((err: Error) => dispatch({ type: 'loadError', message: err.message }));
              }}
            >
              实验台
            </button>
            {/* 录入题目为空按钮（spec §12 暂缓项）：禁用占位，功能另立项 */}
            <button type="button" className="v2-entry-btn" disabled title="录入题目功能尚未开放">录入题目</button>
          </div>
        </header>
        <ul className="pick-list">
          {state.exercises.map((e) => (
            <li key={e.id}>
              <button
                className="pick-btn"
                onClick={() => {
                  fetchV2Exercise(e.id)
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

  // —— 实验台：lab 无 exerciseId，检查走 /api/v2/lab/check；「回到主页」重拉占位题列表 ——
  if (state.phase === 'lab') {
    const submit = (step: LedgerStep) => {
      // 在途标记先行（终审 Important #2）：pending 期间 UI 禁用提交入口，
      // 防连点后旧账本随第二步上送、乱序响应回退可见账本
      dispatch({ type: 'submitStart' });
      postV2LabCheck({ state: state.ledger, step })
        .then((result) => dispatch({ type: 'labStepChecked', step, result }))
        .catch((e: Error) => dispatch({ type: 'submitFailed', message: `服务器通信失败，请重试：${e.message}` }));
    };
    return (
      <LabPage
        ledger={state.ledger}
        steps={state.steps}
        pending={state.pending}
        submitError={state.submitError}
        onSubmit={submit}
        onHome={() => { dispatch({ type: 'backToPick' }); load(); }}
      />
    );
  }

  // —— 解题页：work 态三栏；qed / 放弃反证是独立回调（都汇入同一 postV2Check 通道） ——
  const submit = (step: LedgerStep) => {
    // 在途标记先行（终审 Important #2）：同 lab——连点保护由 pending + 按钮 disabled 承担
    dispatch({ type: 'submitStart' });
    postV2Check({ exerciseId: state.current.id, state: state.ledger, step })
      .then((result) => dispatch({ type: 'stepChecked', step, result }))
      .catch((e: Error) => dispatch({ type: 'submitFailed', message: `服务器通信失败，请重试：${e.message}` }));
  };

  return (
    <WorkPage
      view={state.current}
      ledger={state.ledger}
      steps={state.steps}
      pending={state.pending}
      submitError={state.submitError}
      onSubmit={submit}
      onQed={() => submit({ kind: 'qed' })}
      onAbortRefute={() => submit({ kind: 'abortRefutation' })}
      onBack={() => { dispatch({ type: 'backToPick' }); load(); }}
    />
  );
}
