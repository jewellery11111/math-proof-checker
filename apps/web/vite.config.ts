import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: [
      // 打包修复（计划 ③b Task 1）：core 包根连带导出的 z3-adapter 顶层 import
      // node:child_process，vite 的浏览器外置空壳缺具名导出导致 build 失败。
      // 指向本地抛错占位（见 src/node-stubs/child_process.ts），仅影响浏览器产物。
      {
        find: 'node:child_process',
        replacement: fileURLToPath(new URL('./src/node-stubs/child_process.ts', import.meta.url)),
      },
    ],
  },
  server: { proxy: { '/api': 'http://localhost:8787' } },
});
