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
