# kin-nostr-relay

独立运行的 Kinpage 网站评论中继。部署在常在线的 Linux 主机后，读者浏览器通过 WSS 直接读写。关闭 Kinpage、关闭站长电脑均不影响中继。文章仍由原站点托管。建议入口为 `wss://comments.ethna.me/`，以下示例使用该名称，部署前请确认域名及主机归属。

```text
已发布文章页 ── WSS ──┐
                      Nginx :443 ── 127.0.0.1:7777 ── strfry ── LMDB 数据卷
Kinpage 同步 ── WSS ──┘                                  └── Go 写入策略
```

- [Compose](compose.yaml) 运行一个非 root 的 strfry 实例，数据保存在独立命名卷。仅向宿主回环地址映射端口。[Dockerfile](Dockerfile) 固定上游源码提交、子模块与基础镜像摘要。构建时需要能访问 GitHub、Docker Hub 和 Alpine 软件源。
- [strfry](https://github.com/hoytech/strfry/tree/e96f967323b5a8ce375e0f3417d17722d8e15402) 负责验签、持久化、订阅、历史查询及回执。[Go 策略](policy/main.go) 通过 [writePolicy](https://github.com/hoytech/strfry/blob/master/docs/plugins.md) 接收已验签的事件。运行服务无需 Node、桌面程序、IPFS、Cloudflare 账号或读者私钥。
- [trial/](trial/README.md) 单独保存原来的 Cloudflare Worker 单篇试点，用于复现旧试验。它的存储、域名和有效期与自建实例互相独立。

## 1. 准备主机和登记表

以下命令面向安装了 [Docker Engine 和 Compose v2](https://docs.docker.com/engine/install/ubuntu/) 的 Linux 主机，在独立项目根目录使用 Bash。准备持久磁盘、时间同步和异机备份位置。示例假定在同一宿主机运行 Nginx。只有验证脚本使用 Node.js 22.4+ 和 npm。

```bash
docker compose version
test -e config/topics.txt || cp config/topics.example.txt config/topics.txt
```

首次本机验收可直接使用示例。公网启用前编辑 `config/topics.txt`，移除示例并按需登记。每行一项，空行及以 `#` 开头的整行注释会被忽略。

```text
topic https://journal.example/30ee7516-4a16-4e7c-bb21-8bdf9c8cff01/
site https://ethna.me/ipns/YOUR_IPNS/
```

- `topic` 精确允许一篇文章。查看文章 HTML 中 `data-comment-config` 的 `topic`，保留大小写和尾斜杠。浏览器地址栏可能显示别名。
- `site` 允许根地址下所有直接以小写 UUID 命名的文章。新文章无需逐篇登记。此模式只校验路径形状，不核实文章是否已发布。由运营者核实站点归属后添加。要严格限制实际文章时使用 `topic`。
- `site *` 单独一行时，所有 HTTPS 站点的标准小写 UUID 文章均可直接使用，无需登记。此模式仍检查 Nostr 签名、文章标识、正文、父评论和写入频率。无法证明文章已发布或发帖人拥有该域名。中继不会主动请求文章地址。为避免意外放开写入，不允许此模式混用白名单。公共模式验收把下文的 `write` 换成 `write-open`，用非 UUID 文章验证策略拒绝。
- 完整文章标识最长 255 字节。站点根最多 218 字节，另为 UUID 与尾斜杠预留 37 字节。超长标签无法进入此版本的 [strfry 索引](https://github.com/hoytech/strfry/blob/e96f967323b5a8ce375e0f3417d17722d8e15402/src/constants.h)。空登记表、格式错误或超长均会阻止启动。
- 读取公开。移除登记只影响后续写入，不会清空原有评论。已发布的评论标识保持不变，特别是 IPNS 部分。

## 2. 启动和本机验收

```bash
docker compose config --quiet
docker compose up -d --build --wait
docker compose ps
curl -fsS -H 'Accept: application/nostr+json' http://127.0.0.1:7777/
```

应看到 `Kinpage Comments`。修改登记后先运行 `docker compose run --rm -T --entrypoint /app/comment-policy relay -check` 验证，通过后运行 `docker compose up -d --force-recreate --wait relay` 重新绑定文件，保留相同项目名及数据库卷。

在专用测试文章执行下列命令。写探针会用两把一次性密钥写入两条公开评论，证据文件只保存签名后的事件。重复写入请换文件名。探针还会检查两个连接间的实时推送、大写 `#I`、`EOSE`、文章隔离，以及非评论、未登记文章和错误签名被拒绝。只读复验会核对原签名、事件 ID 和父子关系，查询范围为最近 200 条。

```bash
npm ci
npm test
topic='https://journal.example/30ee7516-4a16-4e7c-bb21-8bdf9c8cff01/'
node tools/probe.mjs write ws://127.0.0.1:7777/ "$topic" evidence.json
docker compose restart relay
docker compose up -d --wait
node tools/probe.mjs read ws://127.0.0.1:7777/ evidence.json
```

## 3. 通过 Nginx 提供 WSS

1. 用域名的 A 记录指向 Linux 主机。示例按 DNS 直连配置。开放 TCP 443，保留运维入口，禁止对公网映射 7777。若有 IPv6，先配置相应监听和防火墙，再发布 AAAA。使用 Cloudflare 时先核对代理模式和通配 Worker 路由。启用代理还需只信任已核验的上游地址来还原客户端 IP。
2. 签发受信任的 TLS 证书并配置自动续期。例如已有 Nginx 服务且 80 可用于 HTTP 验证时，可以按 [Certbot 指南](https://eff-certbot.readthedocs.io/en/stable/using.html) 使用 `sudo certbot certonly --nginx -d comments.ethna.me`。只开放 443 时可用 DNS 验证。确认证书路径和续期后的 Nginx 重载。
3. 查看 [反代配置](deploy/nginx.conf)，按实际域名和证书路径调整后装入 Nginx 的 `http` 块。它仅转发根路径，覆盖来源 IP 头，支持 [WebSocket 升级](https://nginx.org/en/docs/http/websocket.html)，限制握手频率和并发连接。不要覆盖已存在的虚拟主机配置。

```bash
sudo install -m 0644 deploy/nginx.conf /etc/nginx/conf.d/kin-nostr-relay.conf
sudo nginx -t && sudo systemctl reload nginx
curl -fsS -H 'Accept: application/nostr+json' https://comments.ethna.me/
```

从外部网络对登记的测试文章执行 `node tools/probe.mjs write wss://comments.ethna.me/ "$topic" evidence-public.json`。只在自己管理的节点执行写探针。检查 `/metrics` 对公网返回 404。若站点有 CSP，确保 `connect-src` 允许该 WSS 地址。

## 4. 接入 Kinpage 和切换

1. 在插件管理启用「Nostr 评论」。打开站点设置，启用评论并填写验收过的 WSS 地址。首次选择稳定的 HTTPS 评论根地址。已有站点只改中继，保留原根地址及文章 ID。
2. 迁移旧节点时先转存原始签名事件并核对 ID。旧 Cloudflare 试点的 SQLite 数据不会自动迁移。对原试点可以按文章的 `#I` 查询全部历史直到 `EOSE`，按 ID 去重并核对签名和父子关系。网页的 `comments.json` 仅包含已批准的记录，无法恢复未归档留言。保留事件中的旧地址和原始签名。
3. 重新发布站点。关闭 Kinpage，从公开 HTTPS 文章页用两位读者的 NIP-07 签名器留言和回复。再用新会话打开文章，确认评论归于同一讨论串。重新打开 Kinpage 同步收件箱，批准归档后再次发布，检查静态评论。
4. 切换期间旧快照仍连接旧端点。保留旧端点一段时间，补齐增量并核对 ID。出现故障时恢复旧配置和快照，保留新库中的新增事件。过期的临时 Worker 无法作为在线回退节点。

### 从试点归档迁入

对已经公开且包含所有父评论的单篇试点归档，可以走普通写入策略迁入。先在目标登记原文章标识，设置 `topic` 为原值，确认目标地址和文件归属后执行。仅写入目标节点。

```bash
node tools/probe.mjs replay ws://127.0.0.1:7777/ "$topic" ./comments.json
```

探针预先验签，按父评论在前的顺序发送，保留原始签名、标签和 ID，最后重新查询核对。每篇限 1 至 100 条，目标节点按最近 200 条回读。因限速、超时或中断而部分成功时，稍后重跑会跳过已读到的事件。没有父评论的回复会阻止迁入，应先补齐允许公开的父评论。不要将含有私人资料或待审核内容的文件当作公开归档。

## 5. 备份、恢复与升级

每天使用 [strfry export](https://github.com/hoytech/strfry#exporting-data) 导出完整签名事件。将导出文件、登记表、构建版本和部署配置一起备份到另一台机器。不要将数据库、证书、生产登记表或备份提交到 Git。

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

用独立 Compose 项目和空卷演练。以下命令延用上一步的 `backup`，需要 `jq`。只导入已核验的本站备份。管理命令 `import` 默认验签，绕过在线写入策略，不能直接导入任意公共事件流。检查日志中的解析错误、拒绝数和重复数，并在恢复后比对全部事件 ID、签名和探针。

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

复验需使用该备份包含的探针文件。普通 `down` 保留命名卷。升级前先在独立卷测试恢复，保留旧镜像、旧数据库和配置。若新版本更换数据库格式，按上游升级说明导出和导入。避免使用 `down -v` 删除生产数据。监控本机 `/metrics`、磁盘空间、证书到期、拒绝率、备份新鲜度及外部只读探测。

## 首版边界

实现 Kinpage 发布组件使用的 [NIP-22](https://github.com/nostr-protocol/nips/blob/master/22.md) 网页评论子集。只接受符合当前接入规则的 `kind:1111`、纯文本 1 至 8000 字节，根标签为 `I/K`，直接留言使用 `i/k`，回复使用 `e/k/p`。回复先按 ID 查询已经落库的父评论，并核对文章和父作者。发送者应等待父事件成功回执后再回复。额外标签、撤回事件、跨节点同步和自动注册未开放。

每个 UTC 自然分钟限制同一公钥 12 次、同一来源 IP 60 次进入写入策略。计数保存在进程内，重启即重置。每条回复启动一次本地 `strfry scan`，适合单节点小规模试点。大规模开放前需压测、调整限流并建立反滥用与数据保留策略。中继公开可读，站长的隐藏操作只改变网站展示。签名不会隐藏留言内容。

本地开发使用 `go test ./...`、`go vet ./...`、`npm ci` 和 `npm test`。上游 strfry 的许可证见 [GPL-3.0](https://github.com/hoytech/strfry/blob/master/LICENSE)。
