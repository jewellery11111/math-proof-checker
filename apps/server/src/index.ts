// server 入口：API + 静态托管 web/dist（计划 Task 18 / 部署 §9）
import Fastify from 'fastify';
import fastifyStatic from '@fastify/static';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { registerRoutes } from './routes.ts';

const here = dirname(fileURLToPath(import.meta.url));
const DEFAULT_DIST = join(here, '../../web/dist');

export async function buildServer(opts: { webDist?: string | null } = {}) {
  const app = Fastify({ logger: false });
  registerRoutes(app);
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
