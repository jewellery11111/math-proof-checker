# 数学分析证明练习 · 实数理论

逐句构建数学分析证明的中文练习工具：每一句即时检查逻辑合法性，给出教学化反馈。
v1 基于「结构化句式 + 规则引擎」（无 Lean 依赖），覆盖**实数理论**一章 11 道题
（六大完备性定理等价链 + 阿基米德性质 + 应用题）。

## 快速开始

```bash
pnpm install
pnpm dev                              # 开发：server:8787（tsx watch）+ web:5173（vite）并行
pnpm --filter @proof/server start     # 仅服务（含静态页）：http://localhost:8787
pnpm -r test                          # 全套测试（400+ 单测 + e2e）
```

## 文档

- **[用户指南（操作手册）](docs/用户指南.md)** —— 面向学生：证明流程、句式对照、填空格式、错误码速查
- [设计文档](docs/superpowers/specs/2026-11-08-proof-practice-design.md)
- [实现计划](docs/superpowers/plans/2026-11-08-proof-practice-v1.md)
- [部署手册（Ubuntu 24.04）](deploy/deploy.md)

## 结构

```
packages/proof-core        规则引擎（纯函数，ProofChecker 接口，预留 Lean/LLM 扩展点）
packages/curriculum-real   实数理论知识库（谓词/定理/11 题，黄金证明回归）
apps/server                Fastify API + 静态托管
apps/web                   三栏做题界面（React）
```
