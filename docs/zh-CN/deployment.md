# 公网部署与 Nginx WSS 反向代理

[English](../deployment.md) | **简体中文**

[KinTalk 接入指南](https://kintalk.eachroot.org/zh/#guide) 介绍评论服务。公开的 Nostr 评论使用 `wss://kintalk.eachroot.com/`，站主也可以选择自己的中继。

## 1. 主机、DNS 与防火墙准备

- 准备常在线的 Linux 主机，安装 [Docker Engine 与 Compose v2](https://docs.docker.com/engine/install/ubuntu/)，配置持久磁盘与时间同步（NTP）。
- 将域名 A 记录指向 Linux 主机（以下示例为 DNS 直连 `kintalk.eachroot.com` 与 `cdn.eachroot.com`）。请先把下方命令和配置中的两个域名替换成自己的域名。
- 防火墙开放 TCP `443` 并保留运维入口，**禁止对公网映射 `7777` 端口**。
- 若启用 IPv6，请先配置好监听与防火墙规则再发布 AAAA 记录。
- 若前置 Cloudflare 等代理，需先核对代理模式和通配 Worker 路由，且仅信任已核验的上游地址以还原真实客户端 IP。

## 2. 签发 TLS 证书

签发受信任的 TLS 证书并配置自动续期。例如已有 Nginx 服务且 `80` 端口可用于 HTTP-01 验证时，可参考 [Certbot 指南](https://eff-certbot.readthedocs.io/en/stable/using.html)：

```bash
sudo certbot certonly --nginx -d kintalk.eachroot.com -d cdn.eachroot.com
```

若仅开放 `443` 端口，可使用 DNS-01 验证，并确认证书路径及续期后的 Nginx 重载配置。

## 3. 配置 Nginx 反向代理

根据实际域名与证书路径调整 [deploy/nginx.conf](../../deploy/nginx.conf) 后装入 Nginx 的 `http` 块（注意不要覆盖已存在的虚拟主机配置）。

浏览器访问根路径 `/` 时会看到[静态首页](../../deploy/index.html)。Nginx 将 [WebSocket 升级](https://nginx.org/en/docs/http/websocket.html) 和 NIP-11 请求转发给 strfry，覆盖 `X-Real-IP` 请求头，限制请求频率（`3r/s`、`burst=12`）与单 IP 并发连接数（`16`）。独立的 CDN 域名仅提供 `/kintalk/v1/comments.js`。官方中继将普通浏览器访问引导至产品官网。包括 `/metrics` 在内的其他路径均返回 `404`。

```bash
sudo install -D -m 0644 deploy/index.html /var/www/comments/index.html
sudo install -D -m 0644 deploy/v1/comments.js /var/www/comments/kintalk/v1/comments.js
sudo install -m 0644 deploy/nginx.conf /etc/nginx/conf.d/kin-nostr-relay.conf
sudo nginx -t && sudo systemctl reload nginx
curl -fsSI -H 'Accept: text/html' https://kintalk.eachroot.com/
curl -fsSI https://cdn.eachroot.com/kintalk/v1/comments.js
curl -fsS -H 'Accept: application/nostr+json' https://kintalk.eachroot.com/
```

## 4. 公网验收

仅对自己管理的中继执行写探针。请先替换示例域名和测试文章标识。白名单模式使用 `write`，`site *` 模式改用 `write-open`。组件自动生成的文章标识可从渲染后评论区的 `data-topic` 属性获取。

```bash
topic='https://journal.example/30ee7516-4a16-4e7c-bb21-8bdf9c8cff01/'
node tools/probe.mjs write wss://relay.example.org/ "$topic" evidence-public.json
```

验收检查项：
- 确认 `/metrics` 对公网返回 `404`。
- 若站点启用了 CSP，确保 `connect-src` 允许该 `wss://` 地址。
