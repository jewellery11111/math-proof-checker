// Playwright 配置（计划 Task 21）：构建 web + 启动 server + 冒烟
import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  use: { baseURL: 'http://localhost:8787' },
  webServer: {
    command: 'sh -c "COREPACK_ENABLE_DOWNLOAD_PROMPT=0 pnpm --filter @proof/web build && COREPACK_ENABLE_DOWNLOAD_PROMPT=0 pnpm --filter @proof/server start"',
    port: 8787,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
