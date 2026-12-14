# Configuration & Topic Registry

**English** | [简体中文](zh-CN/configuration.md)

## 1. Initialize `config/topics.txt`

Create the allowlist registry in the repository root:

```bash
test -e config/topics.txt || cp config/topics.example.txt config/topics.txt
```

The example file works for initial local verification. **Before public deployment, edit `config/topics.txt`** to remove the example entry and register your own rules. Each line defines one rule; blank lines and `#` comments are ignored:

```text
topic https://journal.example/30ee7516-4a16-4e7c-bb21-8bdf9c8cff01/
site https://ethna.me/ipns/YOUR_IPNS/
```

## 2. Registry Directives

| Directive | Semantics & Constraints |
| --- | --- |
| `topic <URL>` | Allows a single article by exact match. Check `topic` in `data-comment-config` inside the article HTML, preserving case and the trailing slash (the browser address bar may show an alias). |
| `site <URL>` | Allows any article under this HTTPS root whose path ends with a **lowercase UUID + `/`**, so new articles require no per-article registration. This mode only checks path shape and does not fetch or verify whether an article is published; operators should verify site ownership before adding it. Use `topic` to strictly restrict individual articles. |
| `site *` | When placed on its own line, allows standard lowercase UUID articles on any HTTPS site without registration. **Cannot be combined with `topic` or `site <URL>` rules.** Nostr signatures, tag structure, content, parent checks, and rate limits are still enforced, though domain ownership cannot be verified. For public-mode verification, replace `write` with `write-open` in `tools/probe.mjs` and confirm non-UUID articles are rejected. |

## 3. Length & Lifecycle Limits

- The full article identifier (`#I`) is capped at **255 bytes** due to [strfry's index limit](https://github.com/hoytech/strfry/blob/e96f967323b5a8ce375e0f3417d17722d8e15402/src/constants.h).
- A `site` root URL can be at most **218 bytes** (reserving 37 bytes for the lowercase UUID and trailing slash).
- An empty registry, malformed lines, or oversized entries will prevent the container from starting ([deploy/start.sh](../deploy/start.sh) runs `/app/comment-policy -check` before starting `strfry`).
- Reads are public. Removing an entry only blocks future writes and does not delete existing comments; published comment identifiers remain unchanged (especially IPNS paths).

## 4. Reloading Changes

After editing `config/topics.txt`, validate the file and recreate the container to re-mount the read-only bind while preserving the project name and `db` volume:

```bash
docker compose run --rm -T --entrypoint /app/comment-policy relay -check
docker compose up -d --force-recreate --wait relay
```

## 5. Compose & strfry Settings

- [compose.yaml](../compose.yaml) supports `RELAY_PORT` (default `7777`, bound to `127.0.0.1`) and `RELAY_TOPICS` (default `./config/topics.txt`).
- [deploy/strfry.conf](../deploy/strfry.conf) sets `maxEventSize = 32768`, `maxNumTags = 32`, `maxTagValSize = 255`, `maxFilterLimit = 200`, `allowedKinds = "1111"`, and `writePolicy.timeoutSeconds = 4`.
