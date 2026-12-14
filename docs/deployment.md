# Public Deployment & Nginx WSS

**English** | [简体中文](zh-CN/deployment.md)

## 1. Host, DNS & Firewall

- Provision an always-on Linux host with [Docker Engine and Compose v2](https://docs.docker.com/engine/install/ubuntu/), persistent storage, and time sync (NTP).
- Point your domain's A record to the Linux host (examples below use direct DNS for `comments.ethna.me`).
- Open TCP port `443` and keep your admin access open; **never expose port `7777` publicly**.
- If using IPv6, configure the listener and firewall rules before publishing AAAA records.
- If fronting with Cloudflare or another proxy, verify proxy modes and wildcard Worker routes, and only trust verified upstream addresses when restoring client IPs.

## 2. TLS Certificates

Issue a trusted TLS certificate with automatic renewal. If Nginx is already running and port `80` is available for HTTP-01 validation, follow the [Certbot guide](https://eff-certbot.readthedocs.io/en/stable/using.html):

```bash
sudo certbot certonly --nginx -d comments.ethna.me
```

If only port `443` is open, use DNS-01 validation and ensure renewal hooks reload Nginx.

## 3. Nginx Reverse Proxy

Adjust [deploy/nginx.conf](../deploy/nginx.conf) with your domain and certificate paths, then include it inside Nginx's `http` block (without overwriting existing virtual hosts).

The config proxies only the root path `/`, overwrites `X-Real-IP`, supports [WebSocket upgrades](https://nginx.org/en/docs/http/websocket.html), rate-limits handshakes (`3r/s`, `burst=12`) and concurrent connections per IP (`16`), and returns `404` for `/metrics` and any other paths.

```bash
sudo install -m 0644 deploy/nginx.conf /etc/nginx/conf.d/kin-nostr-relay.conf
sudo nginx -t && sudo systemctl reload nginx
curl -fsS -H 'Accept: application/nostr+json' https://comments.ethna.me/
```

## 4. Public Verification

From an external network, run the write probe against a registered test article (only run write probes on relays you manage):

```bash
topic='https://journal.example/30ee7516-4a16-4e7c-bb21-8bdf9c8cff01/'
node tools/probe.mjs write wss://comments.ethna.me/ "$topic" evidence-public.json
```

Checklist:
- Confirm `/metrics` returns `404` publicly.
- If your site uses a Content Security Policy (CSP), ensure `connect-src` allows the `wss://` origin.
