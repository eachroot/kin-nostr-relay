# KinTalk 单篇文章试点

试点 Worker 源自 KinPage 提交 `fe3a3c2` 的 `windows/testdata/nostr-trial-relay.mjs`，原项目的 [MIT 许可](LICENSE) 随附。正式自建流程见 [strfry 部署说明](../README.md)。

一个 Worker 同时提供 Notebook 合成文章和 `/relay`，一个 SQLite Durable Object 持久化该文章的签名评论。试点只支持一个讨论串，最多 24 个连接，每个连接只保留一个订阅。最多保存 100 条评论，每个公钥最多 12 条。截止时间到达后，中继返回 HTTP 410，已存数据和静态页面仍然保留。测试结束后应单独清理测试资源。

## 准备快照

准备 PowerShell、Node.js 22.4+ 和已能运行测试的 KinPage Windows 仓库。先在中继仓库根目录执行 `npm ci`，再进入 `trial/`。仅传入自己生成的合成测试快照。网页使用 KinTalk 的单文件脚本 `comments.js`，两份 Noble 许可证随页面提供。Worker 使用中继仓库锁定的 `@noble/curves` 验证签名。

```powershell
$windows = Resolve-Path '../../planet-windows-open-source/windows'
$env:KINPAGE_NOSTR_TRIAL_ORIGIN = 'https://trial.example.org'
$env:KINPAGE_NOSTR_TRIAL_OUTPUT = Join-Path $PWD 'site'
$env:KINPAGE_NOSTR_TRIAL_ARTICLE = [guid]::NewGuid().ToString().ToUpperInvariant()
$env:KINPAGE_NOSTR_TRIAL_RELAY = $null
$env:KINPAGE_NOSTR_TRIAL_ARCHIVE = '0'
Push-Location $windows
try { go test -count=1 -run '^TestNostrTrialSnapshot$' . } finally { Pop-Location }
if ($LASTEXITCODE -ne 0) { throw '生成快照失败' }
$deadline = [datetime]::UtcNow.AddHours(24).ToString('o')
node prepare.mjs ./site $deadline
if ($LASTEXITCODE -ne 0) { throw '打包失败' }
npx --yes wrangler@4.155.0 deploy --dry-run
```

输出目录必须全新。打包器从文章配置读取并核对 `topic` 和 `relay`，只打包指定文件，截止时间最多为未来 72 小时。每次构建应先确认生成成功，再使用 `generated/` 下的结果。

## 本机验收

在本目录启动 Wrangler。

```powershell
npx --yes wrangler@4.155.0 dev --local --ip 127.0.0.1 --port 8787
```

在另一个终端进入本目录执行探测。写入探测会保存两个签名事件，复测时换用新文件名。停止并重新启动上面的 Wrangler 后，单独运行最后一行验证持久化。

```powershell
$topic = node --input-type=module -e "import { topic } from './generated/snapshot.mjs'; console.log(topic)"
node ../tools/probe.mjs write ws://127.0.0.1:8787/relay $topic generated/probe.json
node ../tools/probe.mjs read ws://127.0.0.1:8787/relay generated/probe.json
```

## 可选的公网联调

网页固定连接快照中的 WSS 地址。在浏览器测试发帖前，先把示例域名替换为自己独立的 `https://<worker>.<subdomain>.workers.dev`，重新生成快照并打包。确认当前账号、试验服务名和有效期后，执行 `npx --yes wrangler@4.155.0 deploy --name <worker>` 会公开发布页面和中继。请使用未占用的服务名。详见 [Cloudflare Durable Objects](https://developers.cloudflare.com/durable-objects/get-started/) 和 [Wrangler 命令](https://developers.cloudflare.com/workers/wrangler/commands/workers/)。

打开 `/field-note/`，用两个测试签名器分别留言和回复。验证归档时保留原来的域名、文章 ID 和截止时间，换用新的输出目录，设置 `KINPAGE_NOSTR_TRIAL_ARCHIVE=1` 后重跑同一个 Go 测试。它会从公网中继读取并批准全部通过验签的试点事件，至少需要两条。核对内容后重新打包并更新同一测试 Worker，关闭 JavaScript 检查静态归档。禁止上传真实资料库、私钥和未审核的用户数据。
