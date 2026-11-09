# HTTPS/域名（可选，原型期可跳过）

## Caddy（最简，自动 HTTPS）
/etc/caddy/Caddyfile:
```
your.domain.com {
    reverse_proxy localhost:8787
}
```
```bash
sudo systemctl reload caddy
```

## nginx
```nginx
server {
    listen 80;
    server_name your.domain.com;
    location / {
        proxy_pass http://localhost:8787;
        proxy_set_header Host $host;
    }
}
```
再配 certbot 补 HTTPS。
