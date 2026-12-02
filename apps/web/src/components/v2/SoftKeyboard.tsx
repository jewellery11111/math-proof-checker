// v2 软键盘（计划 ③b Task 3 / Review Focus #1）：向「最近聚焦的文本框」光标处插入符号
// 设计缘由：表单输入框众多且随时增减（句式分发），键盘不与某个输入框绑定，
// 而是靠 document 级 focusin 追踪最近聚焦目标——点击按键不丢插入上下文
import { useEffect, useRef } from 'react';

// spec §3.1 判定子集，恰好两行（Global Constraints）：上行逻辑/关系/算术，下行括号/数集/杂项
export const SOFT_KEYS: string[][] = [
  ['∀', '∃', '∈', '⊂', '∩', '∪', '¬', '⟶', '⟹', '≤', '≥', '≠', '<', '>', '=', '+', '-', '*', '/', '**'],
  ['(', ')', '|', 'abs(', 'ℕ', 'ℚ', 'ℤ', 'ℝ', 'ℝ⁺', 'ℚ⁺', 'ℕ*', '∅', '∞', '→'],
];

export function SoftKeyboard(): JSX.Element {
  // 最近聚焦的 input/textarea。用 ref 而非 state：插入是纯 DOM 操作，记录无需触发重渲染
  const latest = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);

  useEffect(() => {
    // focusin 会冒泡（focus 不冒泡），document 级一处监听即可覆盖全页所有输入框
    const onFocusin = (e: FocusEvent): void => {
      const t = e.target;
      if (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement) latest.current = t;
    };
    document.addEventListener('focusin', onFocusin);
    // 卸载必须解绑：work/lab 页切换后残留监听器仍会把焦点记到已卸载页面的元素上
    return () => document.removeEventListener('focusin', onFocusin);
  }, []);

  const insert = (sym: string): void => {
    const el = latest.current;
    if (el === null) return;
    const start = el.selectionStart ?? el.value.length;
    const end = el.selectionEnd ?? start;
    // 受控组件不能直接写 value（会被 React 按旧 state 重渲染覆盖）——须经原型原生 setter 赋值
    // 再派发 input 事件，让 React 的 onChange 把新值同步进 state；非受控输入该路径同样生效。
    // 这正是计划软键盘规则的两条路径（e2e 表单受控、本组件测试为真实 DOM）
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const next = el.value.slice(0, start) + sym + el.value.slice(end);
    Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(el, next);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    // 光标推到插入符号之后，连续按键按序追加；顺带还焦点给输入框
    el.setSelectionRange(start + sym.length, start + sym.length);
    el.focus();
  };

  return (
    <div className="v2-soft-keyboard">
      {/* 按键 type="button"：防止在表单里触发隐式提交；testid 按计划约定 soft-key-<符号> */}
      {SOFT_KEYS.map((row, ri) => (
        <div key={ri} className="v2-soft-row">
          {row.map((k) => (
            <button key={k} type="button" className="v2-soft-key" data-testid={`soft-key-${k}`} onClick={() => insert(k)}>
              {k}
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}
