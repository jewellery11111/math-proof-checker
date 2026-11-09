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
