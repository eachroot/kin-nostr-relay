<p align="center">
  <strong>English</strong> · <a href="README.zh-CN.md">简体中文</a>
</p>

<p align="center">
  <img src="site/assets/landscape.svg" width="214" alt="">
</p>

<h1 align="center"><img src="site/assets/icon.svg" width="30" alt=""> KinTalk</h1>

<p align="center">
  <strong>Comments for static sites.</strong><br>
  KinTalk is the Nostr relay that stores signed comments and delivers replies.<br>
  Your articles stay on your site. Readers can keep talking when your computer is off.
</p>

<p align="center">
  <a href="https://kintalk.eachroot.org/#demo">Live demo</a> ·
  <a href="#add-comments-to-a-static-site">Add comments</a> ·
  <a href="#self-host-the-relay">Self-host the relay</a>
</p>

## Add comments to a static site

[KinTalk-kit](https://github.com/eachroot/kintalk-kit) displays the discussion on your page. It connects to the [EachRoot](https://github.com/eachroot) relay at `wss://kintalk.eachroot.com/` by default. You can use it without running a server.

- **Publishing with KinPage?** [Enable the Nostr Comments plugin and site comments](https://docs.eachroot.org/kintalk/kinpage.html), then republish. KinPage includes the widget with your site. Skip the script below so the widget loads only once.
- **Editing your own templates?** Add this line once, just after the article in your HTTPS template. [See the embed guide](https://docs.eachroot.org/kintalk/embed.html).

```html
<script src="https://cdn.eachroot.com/kintalk/v1/comments.js" defer></script>
```

Open a published article in a new window. You should see **one discussion below the article**. Readers can post as guests without an account or extension, or choose a Nostr signer. Comments and replies are public. Clearing site data removes the local guest identity, but public copies can remain. [Guest identity and privacy](https://docs.eachroot.org/kintalk/threads.html)

<a name="quick-start"></a>

## Self-host the relay

Run KinTalk if you want to store the discussion yourself and decide which articles can receive comments. The widget can use your relay even if you load the script from the public CDN.

<a name="1-initialize-the-registry--start"></a>

### 1. Start a local relay

On a Linux host with [Docker Engine and Compose v2](https://docs.docker.com/engine/install/ubuntu/), run these commands from the repository root. The build needs access to GitHub, Docker Hub and Alpine package repositories.

```bash
test -e config/topics.txt || cp config/topics.example.txt config/topics.txt
docker compose config --quiet
docker compose up -d --build --wait
curl -fsS -H 'Accept: application/nostr+json' http://127.0.0.1:7777/
```

The NIP-11 response should include `11` in `supported_nips`. The default name is `KinTalk`. The health check uses `supported_nips`, so you can change the name.

<a name="2-local-verification"></a>

### 2. Verify a test discussion

Use Node.js 22.4+ and npm for the [verification probe](tools/probe.mjs). Run it only against your own test relay. The topic below matches [the example registry](config/topics.example.txt). For an existing registry, use a dedicated test topic it accepts. If your only rule is `site *`, use `write-open` in place of `write`. Choose a fresh filename for each run.

```bash
npm ci && npm test
topic='https://journal.example/30ee7516-4a16-4e7c-bb21-8bdf9c8cff01/'
node tools/probe.mjs write ws://127.0.0.1:7777/ "$topic" evidence.json
docker compose restart relay && docker compose up -d --wait
node tools/probe.mjs read ws://127.0.0.1:7777/ evidence.json
```

The write probe checks live delivery and policy enforcement. After the restart, the read probe should find the same comment and reply and verify both signatures.

### 3. Connect your site

1. Replace the sample entry in `config/topics.txt` with the [article or site rules](docs/configuration.md) for your deployment. Follow the reload checks there.
2. [Configure HTTPS and WebSockets](docs/deployment.md) and verify the public endpoint. The [domain plan](docs/deployment.md#kintalk-domain-plan) separates the website, versioned script, NIP-11 endpoint and relay.
3. Set the widget’s `data-relay` or the KinPage site relay to your `wss://` URL. Keep the original article IDs when moving a site. Changing relays does not copy old messages. [Migration and rollback](docs/kinpage-migration.md)

<a name="key-features"></a>

## How the relay works

<p align="center">
  <picture>
    <source media="(max-width: 640px), (min-width: 768px) and (max-width: 920px)" srcset="docs/assets/relay-mobile.svg">
    <img src="docs/assets/relay.svg" alt="KinTalk-kit and KinPage connect over WSS to Nginx on port 443. Nginx forwards to strfry, which calls the Go write policy and stores accepted comments in LMDB.">
  </picture>
</p>

KinTalk-kit and KinPage connect over WSS to [Nginx](deploy/nginx.conf) on port `443`. Nginx forwards requests to [strfry](https://github.com/hoytech/strfry/tree/e96f967323b5a8ce375e0f3417d17722d8e15402) on `127.0.0.1:7777`. The relay stores events in an LMDB volume. It runs independently of KinPage, IPFS, Node.js and Cloudflare. Readers sign locally and keep their private keys.

Other clients can also connect. To post comments or replies, send `kind:1111` events that follow the [NIP-22 web comment rules supported by KinTalk](docs/protocol.md).

- **Write policy.** After strfry verifies a signature, the [Go policy](policy/main.go) at `/app/comment-policy` checks the article registry, NIP-22 tags, parent comments and in-memory rate limits.
- **Container.** [Compose](compose.yaml) binds only to loopback, runs the relay as a non-root user with a read-only root filesystem and drops all Linux capabilities. The [Dockerfile](Dockerfile) pins the base image digests and strfry commit.

<a name="documentation"></a>

## Operator guides

| Guide | What it covers |
| --- | --- |
| [Configuration](docs/configuration.md) | `topic`, `site` and `site *` rules, the 255-byte topic limit, reload checks and environment variables |
| [Public deployment](docs/deployment.md) | DNS, firewall, Certbot, Nginx and WSS probes |
| [KinPage and migration](docs/kinpage-migration.md) | Plugin setup, replaying [trial archives](trial/README.md), cutover and rollback |
| [Backup and upgrades](docs/operations.md) | `strfry export`, isolated `import` drills, upgrades and monitoring |
| [Protocol and limits](docs/protocol.md) | Supported NIP-22 `kind:1111` events, UTC-minute limits and unsupported features |

<a name="development--testing"></a>

## Development and tests

```bash
go test ./...
go vet ./...
npm ci && npm test
```

<a name="license--acknowledgments"></a>

## Licenses and acknowledgments

- The upstream [strfry](https://github.com/hoytech/strfry) relay uses [GPL-3.0](https://github.com/hoytech/strfry/blob/master/LICENSE).
- The original [Cloudflare Worker trial](trial/README.md) retains its [MIT license](trial/LICENSE).
