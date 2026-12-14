# 运维：备份、恢复与升级

[English](../operations.md) | **简体中文**

## 1. 日常备份

建议每日使用 [strfry export](https://github.com/hoytech/strfry#exporting-data) 导出完整签名事件，将导出文件、登记表、构建版本和部署配置一起备份到另一台机器。**不要将数据库、TLS 证书、生产登记表或备份提交到 Git。**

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

## 2. 独立恢复演练

使用独立的 Compose 项目名、临时端口（`RELAY_PORT=17778`）和空卷进行恢复演练（以下命令延用上一步的 `backup`，需要 `jq`）。

> [!WARNING]
> 管理命令 `strfry import` 默认验签且绕过在线写入策略，**只允许导入已核验的本站备份**，不能直接导入任意公共事件流。导入后应检查日志中的解析错误、拒绝数和重复数。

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

> 复验需使用该备份包含的探针证据文件。

## 3. 升级与监控

- 普通 `docker compose down` 会保留命名卷 `db`；**避免使用 `down -v` 删除生产数据**。
- 升级前先在独立卷测试恢复，保留旧镜像、旧数据库和配置；若上游更换数据库格式，请按上游升级说明导出和导入。
- 建议持续监控：本机 `/metrics`、磁盘剩余空间、TLS 证书到期时间、策略拒绝率、备份新鲜度及外部只读探测。
