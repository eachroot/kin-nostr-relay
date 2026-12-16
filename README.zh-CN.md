# <img src="site/assets/icon.svg" width="32" height="32" alt=""> KinTalk（邻语）· Nostr 评论服务

[English](README.md) | **简体中文**

KinTalk 是 [EachRoot（森邻）](https://github.com/eachroot) 的开源 Nostr 评论中继，为 [KinTalk-kit 网页组件](https://github.com/eachroot/kintalk-kit) 和其他兼容客户端提供服务。中继基于 [strfry](https://github.com/hoytech/strfry/tree/e96f967323b5a8ce375e0f3417d17722d8e15402) 与自定义 Go 写入策略构建。读者通过浏览器直接连接中继，使用 WSS 读取评论、留言和回复。文章仍由原站点托管，站长电脑关机后，读者也能继续参与讨论。

```text
已发布文章页 ── WSS ──┐
                      Nginx :443 ── 127.0.0.1:7777 ── strfry ── LMDB 数据卷
KinPage 同步 ── WSS ──┘                                  └── Go 写入策略 (/app/comment-policy)
```

## 静态网站接入

访客无需账号或扩展即可公开留言和回复。浏览器会在首次发言时为本站保存身份，清除站点数据后会失去该身份。读者也可主动选择已有的 Nostr 签名器。[访客身份与隐私](https://docs.eachroot.org/zh/kintalk/threads.html)

将下面这行代码放在 HTTPS 文章模板正文之后。可查看[在线示例](https://kintalk.eachroot.org/zh/#demo)和[独立组件源码](https://github.com/eachroot/kintalk-kit)。

```html
<script src="https://cdn.eachroot.com/kintalk/v1/comments.js" defer></script>
```

KinTalk-kit 默认连接 `wss://kintalk.eachroot.com/`，可用 `data-relay` 指定其他中继。KinPage 启用插件和站点评论后，文章页从本站加载随站点发布的脚本。无需依赖公共 CDN，也无需再插入上面的代码。

[KinTalk 部署说明](docs/zh-CN/deployment.md#kintalk-域名规划)介绍接入指南、托管脚本、NIP-11 与评论中继。

## 核心特性

- **轻量独立**：运行服务无需 Node.js、桌面程序、IPFS、Cloudflare 账号或读者私钥。
- **容器安全加固**：[compose.yaml](compose.yaml) 以非 root 用户运行、只读根文件系统、丢弃全部 Capabilities，且仅向宿主回环地址 `127.0.0.1` 映射端口；[Dockerfile](Dockerfile) 固定基础镜像摘要与上游 `strfry` 提交。
- **严格写入控制**：[policy/main.go](policy/main.go) 通过 `strfry` 的 `writePolicy` 校验已验签事件，强制执行文章白名单、NIP-22 标签结构、父评论核验与进程内限流。

## 快速开始

> 面向安装了 [Docker Engine 与 Compose v2](https://docs.docker.com/engine/install/ubuntu/) 的 Linux 主机。构建镜像需能访问 GitHub、Docker Hub 与 Alpine 软件源；仅验收脚本需要 Node.js 22.4+ 与 npm。

### 1. 初始化登记表并启动服务

```bash
test -e config/topics.txt || cp config/topics.example.txt config/topics.txt
docker compose config --quiet
docker compose up -d --build --wait
curl -fsS -H 'Accept: application/nostr+json' http://127.0.0.1:7777/
```

检查 NIP-11 响应中的默认名称 `KinTalk`，并确认 `supported_nips` 包含数字 `11`。容器根据 `supported_nips` 检查服务状态，自托管时可自定义中继名称。公网启用前，请按 [文章登记表与配置说明](docs/zh-CN/configuration.md) 编辑 `config/topics.txt`。

### 2. 本机验收

使用 [tools/probe.mjs](tools/probe.mjs) 在专用测试文章上验证写入、实时推送、重启持久化与签名复验：

```bash
npm ci && npm test
topic='https://journal.example/30ee7516-4a16-4e7c-bb21-8bdf9c8cff01/'
node tools/probe.mjs write ws://127.0.0.1:7777/ "$topic" evidence.json
docker compose restart relay && docker compose up -d --wait
node tools/probe.mjs read ws://127.0.0.1:7777/ evidence.json
```

## 文档导航

| 文档 | 内容 |
| --- | --- |
| [文章登记表与配置说明](docs/zh-CN/configuration.md) | `topic` / `site` / `site *` 规则、255 字节索引限制、热更新校验与环境变量 |
| [公网部署与 Nginx WSS](docs/zh-CN/deployment.md) | DNS 与防火墙、Certbot TLS 证书、[deploy/nginx.conf](deploy/nginx.conf) 反代与公网探测 |
| [接入 KinPage 与数据迁移](docs/zh-CN/kinpage-migration.md) | KinPage 插件配置、从 [trial/](trial/README.md) 试点归档迁入（`replay`）及切换回滚 |
| [运维：备份、恢复与升级](docs/zh-CN/operations.md) | `strfry export` 备份、独立卷 `import` 恢复演练、升级注意事项与监控指标 |
| [协议边界与安全限制](docs/zh-CN/protocol.md) | NIP-22 `kind:1111` 校验规则、UTC 分钟限流参数与当前版本未开放能力 |

## 本地开发与测试

```bash
go test ./...
go vet ./...
npm ci && npm test
```

## 许可证与致谢

- 上游中继 [strfry](https://github.com/hoytech/strfry) 采用 [GPL-3.0](https://github.com/hoytech/strfry/blob/master/LICENSE) 许可证。
- [trial/](trial/README.md) 保留的原 Cloudflare Worker 单篇试点遵循其 [MIT 许可证](trial/LICENSE)。
