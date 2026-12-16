# <img src="site/assets/icon.svg" width="32" height="32" alt=""> KinTalk

**English** | [简体中文](README.zh-CN.md)

KinTalk is the open-source Nostr comment relay in [EachRoot](https://github.com/eachroot). It serves [KinTalk-kit](https://github.com/eachroot/kintalk-kit) and other compatible clients on static websites. It runs on [strfry](https://github.com/hoytech/strfry/tree/e96f967323b5a8ce375e0f3417d17722d8e15402) and a custom Go write policy. Readers connect directly to the relay over WSS to read comments and post replies. Articles stay on the original site, and discussions remain available when the author's computer is offline.

```text
Published Articles ── WSS ──┐
                            Nginx :443 ── 127.0.0.1:7777 ── strfry ── LMDB Volume
KinPage Sync       ── WSS ──┘                                  └── Go Write Policy (/app/comment-policy)
```

## Add comments to a static site

Readers can post public comments and replies as guests without an account or extension. A guest identity is stored in that browser for the current site. Clearing site data loses the identity. Readers can also select an existing Nostr signer. [Guest identity and privacy](https://docs.eachroot.org/kintalk/threads.html)

Place this line after the article in your HTTPS page template. [Try KinTalk](https://kintalk.eachroot.org/#demo) or [build it from source](https://github.com/eachroot/kintalk-kit).

```html
<script src="https://cdn.eachroot.com/kintalk/v1/comments.js" defer></script>
```

KinTalk-kit connects to `wss://kintalk.eachroot.com/` by default. Set `data-relay` for a different relay. When the plugin and site comments are enabled, KinPage publishes the script with the site. Those pages load it locally without a CDN or an extra script tag.

[KinTalk deployment](docs/deployment.md#kintalk-domain-plan) covers the guide, versioned script, NIP-11 and the WebSocket relay.

## Key Features

- **Lightweight & Standalone**: Requires no Node.js, desktop apps, IPFS, Cloudflare accounts, or reader private keys at runtime.
- **Hardened Container**: [compose.yaml](compose.yaml) runs as a non-root user with a read-only root filesystem, all Linux capabilities dropped, and ports bound strictly to `127.0.0.1`. [Dockerfile](Dockerfile) pins base image digests and the upstream `strfry` commit.
- **Strict Write Policy**: [policy/main.go](policy/main.go) validates pre-verified events via `strfry`'s `writePolicy`, enforcing article allowlists, NIP-22 tag structure, parent comment checks, and in-memory rate limits.

## Quick Start

> Targets a Linux host with [Docker Engine and Compose v2](https://docs.docker.com/engine/install/ubuntu/). Building requires access to GitHub, Docker Hub, and Alpine package repositories; Node.js 22.4+ and npm are only needed to run verification probes.

### 1. Initialize the Registry & Start

```bash
test -e config/topics.txt || cp config/topics.example.txt config/topics.txt
docker compose config --quiet
docker compose up -d --build --wait
curl -fsS -H 'Accept: application/nostr+json' http://127.0.0.1:7777/
```

In the NIP-11 response, look for the default name `KinTalk` and the number `11` in `supported_nips`. The health check uses `supported_nips` so you can customize the relay name. Before public exposure, edit `config/topics.txt` according to [Configuration & Topic Registry](docs/configuration.md).

### 2. Local Verification

Use [tools/probe.mjs](tools/probe.mjs) against a dedicated test article to verify writes, real-time push, restart persistence, and signature checks:

```bash
npm ci && npm test
topic='https://journal.example/30ee7516-4a16-4e7c-bb21-8bdf9c8cff01/'
node tools/probe.mjs write ws://127.0.0.1:7777/ "$topic" evidence.json
docker compose restart relay && docker compose up -d --wait
node tools/probe.mjs read ws://127.0.0.1:7777/ evidence.json
```

## Documentation

| Document | Description |
| --- | --- |
| [Configuration & Topic Registry](docs/configuration.md) | `topic` / `site` / `site *` rules, 255-byte index limit, reload checks, and env vars |
| [Public Deployment & Nginx WSS](docs/deployment.md) | DNS & firewall, Certbot TLS certificates, [deploy/nginx.conf](deploy/nginx.conf), and public probing |
| [KinPage Integration & Migration](docs/kinpage-migration.md) | KinPage plugin setup, replaying archived [trial/](trial/README.md) comments, and cutover/rollback |
| [Operations: Backup, Restore & Upgrade](docs/operations.md) | `strfry export` backups, isolated `import` restore drills, upgrades, and monitoring |
| [Protocol Scope & Limitations](docs/protocol.md) | NIP-22 `kind:1111` validation rules, UTC-minute rate limits, and unsupported features |

## Development & Testing

```bash
go test ./...
go vet ./...
npm ci && npm test
```

## License & Acknowledgments

- Upstream relay [strfry](https://github.com/hoytech/strfry) is licensed under [GPL-3.0](https://github.com/hoytech/strfry/blob/master/LICENSE).
- The legacy Cloudflare Worker trial in [trial/](trial/README.md) retains its original [MIT License](trial/LICENSE).
