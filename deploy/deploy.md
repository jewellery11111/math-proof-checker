# 部署手册（Ubuntu 24.04，4C/16G/100G）

## 1. 服务器准备
```bash
sudo apt update
sudo apt install -y nodejs npm   # Node ≥ 22（建议 nodesource 或 apt 自带新版）
sudo corepack enable pnpm
```

## 2. 拉代码与构建

> 注：systemd unit 以 www-data 运行，需 `sudo chown -R www-data /opt/proof-practice`（或改 unit 的 User= 为你的用户）。
```bash
sudo mkdir -p /opt/proof-practice && sudo chown $USER /opt/proof-practice
git clone <repo-url> /opt/proof-practice
cd /opt/proof-practice
COREPACK_ENABLE_DOWNLOAD_PROMPT=0 pnpm install
COREPACK_ENABLE_DOWNLOAD_PROMPT=0 pnpm build        # 含 vite 构建 web/dist
```

## 3. systemd 托管
```bash
sudo cp deploy/proof-practice.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now proof-practice
systemctl status proof-practice --no-pager
```

## 4. 防火墙与访问
```bash
sudo ufw allow 8787/tcp    # 若启用 ufw
curl -s http://localhost:8787/api/exercises | head
```
原型期直接 `http://<服务器IP>:8787` 访问。

## 5. 更新流程
```bash
cd /opt/proof-practice
git pull && COREPACK_ENABLE_DOWNLOAD_PROMPT=0 pnpm install && COREPACK_ENABLE_DOWNLOAD_PROMPT=0 pnpm build
sudo systemctl restart proof-practice
```

## 6. 健康检查
```bash
curl -s localhost:8787/api/exercises | head
```

## 7. Z3 求解器安装（CAD 通道依赖）

```bash
sudo apt update && sudo apt install -y z3
z3 --version   # 验证
```

- 引擎默认 PATH 发现 `z3`；可用环境变量 `Z3_PATH` 覆盖二进制路径。
- 版本下限 z3 ≥ 5.4.1（/0=0、Int/Real 隐式提升、裸 -2 接受均为该版本实测约定）。
- z3 缺席时系统照常运行：CAD 判定全部落"无法判定"（E5_NOT_AUDITABLE / 注意语句保持黄），永不误判绿。
- systemd 单元无需改动（z3 为按需子进程）。
- 本机开发环境（macOS）等价安装：`brew install z3`。

## 8. Checker 守护进程（v2 判定服务）

v2 账本判定（`/api/v2/check`）不经 Fastify 主进程跑引擎——z3 审计是同步阻塞调用，放在请求路径会冻住事件循环。主进程只做异步转发，真正的判定在一个**长驻 checker 子进程**里完成（`apps/server/src/checker-host.ts` / `checker-child.ts`）：

- **tsx 子进程**：宿主按 `node --import tsx apps/server/src/checker-child.ts` 拉起子进程（与 server dev 脚本同款加载器），stdin/stdout 按行 JSON-RPC 通信。子进程**无状态**：每个 step 请求自带完整账本状态，不在子进程里持久化任何账本。注意子进程靠 server 进程的 cwd 解析 `tsx` 包——pnpm workspace 下仓库根与 `apps/server` 两种 cwd 均实测可解析（systemd 单元 `WorkingDirectory=/opt/proof-practice` 满足）；改用其它部署布局时需保证 tsx 可从该 cwd 解析。
- **按需自动重启**：首次 v2 请求到达时才 spawn（惰性，v1 请求零开销）；systemd stop 直接结束主进程，checker 子进程靠 stdin EOF 自行退出（结果等价，无孤儿）——stdin 关闭后排空剩余响应再退出。
- **Z3_PATH 透传**：子进程继承 server 进程的环境变量，z3 探测（`process.env.Z3_PATH ?? 'z3' --version`）在子进程内首次请求时执行一次并缓存。systemd 下需要非 PATH 路径的 z3 时：
  ```bash
  sudo systemctl edit proof-practice
  #   [Service]
  #   Environment=Z3_PATH=/usr/local/bin/z3
  sudo systemctl restart proof-practice
  ```
  探测失败（z3 缺席/路径错）时子进程降级 stub 审计器——CAD 落"无法判定"（E5_NOT_AUDITABLE），与 §7 的降级语义一致，永不误判绿。
- **死亡重启语义**：子进程崩溃（如 z3 卡死被杀）后，宿主把在飞请求按原顺序自动重发到新拉起的子进程，请求不丢；单请求最多重试 3 次，超过即拒绝（`ECheckerDead`，API 层返回 502）。宿主本身无单请求 deadline，由 API 路由层兜底 15s 超时（返回 504）。正常运维无需手动干预守护进程；`systemctl restart proof-practice` 会连同子进程一起重建。
