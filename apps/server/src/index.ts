// server 入口：API + 静态托管 web/dist（计划 Task 18 / 部署 §9）
import Fastify from 'fastify';
import fastifyStatic from '@fastify/static';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { registerRoutes, registerV2Routes } from './routes.ts';
import { createCheckerHost } from './checker-host.ts';

const here = dirname(fileURLToPath(import.meta.url));
const DEFAULT_DIST = join(here, '../../web/dist');

export async function buildServer(opts: { webDist?: string | null } = {}) {
  const app = Fastify({ logger: false });
  registerRoutes(app);
  // v2 宿主（计划 Task 2）：构造不 spawn——首次 call 才拉起子进程（惰性），v1 请求零开销；
  // v2 路由经 /api/v2/* 使用之，server 关闭时回收子进程
  const checkerHost = createCheckerHost();
  registerV2Routes(app, checkerHost);
  app.addHook('onClose', async () => checkerHost.dispose());
  const dist = opts.webDist ?? DEFAULT_DIST;
  if (opts.webDist !== null && existsSync(dist)) {
    await app.register(fastifyStatic, { root: dist });
  }
  return app;
}

const isDirectRun = process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1];
if (isDirectRun) {
  const port = Number(process.env.PORT ?? 8787);
  const app = await buildServer();
  await app.listen({ port, host: '0.0.0.0' });
  console.log(`proof-practice server listening on http://0.0.0.0:${port}`);
}
