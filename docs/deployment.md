# Public Deployment & Nginx WSS

**English** | [简体中文](zh-CN/deployment.md)

The [KinTalk product page](https://kintalk.eachroot.org/) introduces the service. Use `wss://kintalk.eachroot.com/` for public Nostr events or configure your own relay.

## 1. Host, DNS & Firewall

- Provision an always-on Linux host with [Docker Engine and Compose v2](https://docs.docker.com/engine/install/ubuntu/), persistent storage, and time sync (NTP).
- Point your domain's A record to the Linux host (examples below use direct DNS for `kintalk.eachroot.com` and `cdn.eachroot.com`). Replace both with your own domains before running the commands below.
- Open TCP port `443` and keep your admin access open; **never expose port `7777` publicly**.
- If using IPv6, configure the listener and firewall rules before publishing AAAA records.
- If fronting with Cloudflare or another proxy, verify proxy modes and wildcard Worker routes, and only trust verified upstream addresses when restoring client IPs.

## 2. TLS Certificates

Issue a trusted TLS certificate with automatic renewal. If Nginx is already running and port `80` is available for HTTP-01 validation, follow the [Certbot guide](https://eff-certbot.readthedocs.io/en/stable/using.html):

```bash
sudo certbot certonly --nginx -d kintalk.eachroot.com -d cdn.eachroot.com
```

If only port `443` is open, use DNS-01 validation and ensure renewal hooks reload Nginx.

## 3. Nginx Reverse Proxy

Adjust [deploy/nginx.conf](../deploy/nginx.conf) with your domain and certificate paths, then include it inside Nginx's `http` block (without overwriting existing virtual hosts).

The root path serves [the homepage](../deploy/index.html) to browsers and forwards [WebSocket upgrades](https://nginx.org/en/docs/http/websocket.html) and NIP-11 requests to strfry. Nginx sets `X-Real-IP` and limits requests to 3 per second with a burst of 12 and 16 concurrent connections per IP. The separate CDN host serves only `/kintalk/v1/comments.js`. The official relay directs browser visits to the product site. Other paths, including `/metrics`, return `404`.

```bash
sudo install -D -m 0644 deploy/index.html /var/www/comments/index.html
sudo install -D -m 0644 deploy/v1/comments.js /var/www/comments/kintalk/v1/comments.js
sudo install -m 0644 deploy/nginx.conf /etc/nginx/conf.d/kin-nostr-relay.conf
sudo nginx -t && sudo systemctl reload nginx
curl -fsSI -H 'Accept: text/html' https://kintalk.eachroot.com/
curl -fsSI https://cdn.eachroot.com/kintalk/v1/comments.js
curl -fsS -H 'Accept: application/nostr+json' https://kintalk.eachroot.com/
```

## 4. Public Verification

Only probe relays you manage. Replace the example domain and test article before running these commands. Use `write` for an allowlist and `write-open` for `site *`. To look up a widget-generated ID, inspect the rendered section's `data-topic` attribute.

```bash
topic='https://journal.example/30ee7516-4a16-4e7c-bb21-8bdf9c8cff01/'
node tools/probe.mjs write wss://relay.example.org/ "$topic" evidence-public.json
```

Checklist:
- Confirm `/metrics` returns `404` publicly.
- If your site uses a Content Security Policy (CSP), ensure `connect-src` allows the `wss://` origin.
