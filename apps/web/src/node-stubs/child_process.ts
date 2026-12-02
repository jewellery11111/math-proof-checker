// 浏览器端 node:child_process 占位（计划 ③b Task 1 引入）：
// core 包根 re-export 了 v2 CAD 通道（z3-adapter），其顶层 import node:child_process
// 会被 web 打包连带拖入，vite 把 node 内建折成 __vite-browser-external 空壳，
// rollup 对具名导出（spawn）直接报错 → build 失败（main 上即已如此，非本任务改动引入）。
// 浏览器端永远不该 spawn 进程（z3 只在服务器跑），故此占位仅在误用时抛错；
// vite.config.ts 以 alias 指到本文件，服务器/node 环境不受影响。
export const spawn = (..._args: unknown[]): never => {
  throw new Error('浏览器端不可用：z3 子进程只能在服务器端调用');
};
export const spawnSync = spawn;
