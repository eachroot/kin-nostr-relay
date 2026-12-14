# Operations: Backup, Restore & Upgrade

**English** | [简体中文](zh-CN/operations.md)

## 1. Daily Backups

Export all signed events daily using [strfry export](https://github.com/hoytech/strfry#exporting-data), and store the export alongside `topics.txt`, version info, and deployment configs on a separate machine. **Never commit databases, TLS certificates, production registries, or backups to Git.**

```bash
set -euo pipefail
umask 077
backup="backups/$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$backup"
docker compose exec -T relay /app/strfry export > "$backup/events.jsonl"
cp config/topics.txt "$backup/"
docker compose exec -T relay /app/strfry --version > "$backup/version.txt"
(cd "$backup" && sha256sum events.jsonl topics.txt version.txt > SHA256SUMS)
```

## 2. Isolated Restore Drill

Practice restores using a separate Compose project name, a temporary port (`RELAY_PORT=17778`), and an empty volume (`jq` required):

> [!WARNING]
> `strfry import` verifies signatures by default and bypasses the live write policy. **Only import verified backups from your own relay**—never import arbitrary public event streams. Inspect logs for parse errors, rejections, and duplicates.

```bash
(
  set -euo pipefail
  (cd "$backup" && sha256sum -c SHA256SUMS)
  export RELAY_TOPICS="$PWD/$backup/topics.txt" RELAY_PORT=17778
  project="restore-$(date +%s)"
  docker compose -p "$project" build relay
  docker compose -p "$project" run --rm -T relay import < "$backup/events.jsonl"
  docker compose -p "$project" up -d --wait
  docker compose -p "$project" exec -T relay /app/strfry export > "$backup/restored.jsonl"
  jq -r '[.id,.sig] | @tsv' "$backup/events.jsonl" | sort > "$backup/original.ids"
  jq -r '[.id,.sig] | @tsv' "$backup/restored.jsonl" | sort > "$backup/restored.ids"
  diff -u "$backup/original.ids" "$backup/restored.ids"
  node tools/probe.mjs read ws://127.0.0.1:17778/ evidence.json
  docker compose -p "$project" down
)
```

> Use the probe evidence file associated with that backup for read verification.

## 3. Upgrades & Monitoring

- Standard `docker compose down` preserves the named `db` volume; **avoid `down -v` in production**.
- Before upgrading, test a restore in an isolated volume and retain the old image, database, and config. If upstream changes the database format, export and re-import per upstream instructions.
- Monitor local `/metrics`, disk space, TLS certificate expiry, policy rejection rates, backup freshness, and external read-only probes.
