<a name="-kintalk邻语-nostr-评论服务"></a>

<p align="center">
  <a href="README.md">English</a> · <strong>简体中文</strong>
</p>

<p align="center">
  <img src="site/assets/landscape.svg" width="214" alt="">
</p>

<h1 align="center"><img src="site/assets/icon.svg" width="30" alt=""> KinTalk 邻语</h1>

<p align="center">
  <strong>给静态网站加上评论。</strong><br>
  邻语是一个 Nostr 中继，负责保存和推送带签名的留言与回复。<br>
  文章仍在你的网站上。即使你的电脑关机，读者也能继续讨论。
</p>

<p align="center">
  <a href="https://kintalk.eachroot.org/zh/#demo">在线演示</a> ·
  <a href="#静态网站接入">给网站加评论</a> ·
  <a href="#自建中继">自建中继</a>
</p>

## 静态网站接入

[KinTalk-kit 网页组件](https://github.com/eachroot/kintalk-kit/blob/main/README.zh-CN.md) 在文章下方显示讨论，默认连接 [EachRoot（森邻）](https://github.com/eachroot) 的公共中继 `wss://kintalk.eachroot.com/`。站主无需部署服务器。

- **用 KinPage（邻页）发布**　[启用「Nostr 评论」插件和站点评论](https://docs.eachroot.org/zh/kintalk/kinpage.html)，然后重新发布。邻页会把组件随站点一起发布，请跳过下面的脚本，避免重复加载。
- **自己维护网页模板**　把下面这行代码放在 HTTPS 文章模板的正文之后，每页只插入一次。[查看嵌入指南](https://docs.eachroot.org/zh/kintalk/embed.html)

```html
<script src="https://cdn.eachroot.com/kintalk/v1/comments.js" defer></script>
```

用新窗口打开已发布的文章，正文下方应当**只有一个讨论区**。读者无需账号或扩展即可用访客身份留言，也可以选择 Nostr 签名器。留言和回复公开可见。清除站点数据会丢失本机的访客身份，已经公开的留言仍可能保留。[访客身份与隐私](https://docs.eachroot.org/zh/kintalk/threads.html)

<a name="快速开始"></a>

## 自建中继

如果想自己保存讨论、决定哪些文章可以接收留言，可以运行自己的邻语中继。即使脚本从公共 CDN 加载，组件也能连接到你的中继。

<a name="1-初始化登记表并启动服务"></a>

### 1. 启动本地中继

在装有 [Docker Engine 和 Compose v2](https://docs.docker.com/engine/install/ubuntu/) 的 Linux 主机上，进入仓库根目录运行以下命令。构建镜像时需要访问 GitHub、Docker Hub 和 Alpine 软件源。

```bash
test -e config/topics.txt || cp config/topics.example.txt config/topics.txt
docker compose config --quiet
docker compose up -d --build --wait
curl -fsS -H 'Accept: application/nostr+json' http://127.0.0.1:7777/
```

查看 NIP-11 响应，确认 `supported_nips` 包含数字 `11`。默认名称是 `KinTalk`。健康检查依据的是 `supported_nips`，可以自定义中继名称。

<a name="2-本机验收"></a>

### 2. 验证测试文章的留言和回复

[验收脚本](tools/probe.mjs) 需要 Node.js 22.4+ 和 npm。只在自己管理的测试中继上运行。下面的文章标识与[示例登记表](config/topics.example.txt)一致。如果已有登记表，请换成其中允许的专用测试文章标识。若唯一的规则是 `site *`，请将 `write` 改为 `write-open`。每次运行都要使用新的记录文件名。

```bash
npm ci && npm test
topic='https://journal.example/30ee7516-4a16-4e7c-bb21-8bdf9c8cff01/'
node tools/probe.mjs write ws://127.0.0.1:7777/ "$topic" evidence.json
docker compose restart relay && docker compose up -d --wait
node tools/probe.mjs read ws://127.0.0.1:7777/ evidence.json
```

写入测试会检查实时推送和写入策略。重启中继后，读取测试应能找回原留言和回复，并验证两者的签名。

### 3. 连接网站

1. 按[文章登记表与配置说明](docs/zh-CN/configuration.md)替换 `config/topics.txt` 里的示例，登记自己的文章或站点，并按文档检查规则是否生效。
2. [配置 HTTPS 和 WebSocket](docs/zh-CN/deployment.md)，验证公网入口。[域名规划](docs/zh-CN/deployment.md#kintalk-域名规划)列出了官网、托管脚本、NIP-11 查询和中继分别使用的地址。
3. 把组件的 `data-relay` 或邻页站点设置中的中继地址改为自己的 `wss://` 地址。迁移时保留原文章标识。更换中继不会自动复制历史留言。[迁移与回滚](docs/zh-CN/kinpage-migration.md)

<a name="核心特性"></a>

## 中继如何工作

<p align="center">
  <picture>
    <source media="(max-width: 640px), (min-width: 768px) and (max-width: 920px)" srcset="docs/assets/relay-mobile.svg">
    <img src="docs/assets/relay.svg" alt="KinTalk-kit 和邻页通过 WSS 连接 Nginx 的 443 端口。Nginx 转发给 strfry，后者调用 Go 写入策略，把通过检查的评论存入 LMDB。">
  </picture>
</p>

网页中的 KinTalk-kit 和邻页通过 WSS 连接 [Nginx](deploy/nginx.conf) 的 `443` 端口。Nginx 将请求转发到 `127.0.0.1:7777` 上的 [strfry](https://github.com/hoytech/strfry/tree/e96f967323b5a8ce375e0f3417d17722d8e15402)。中继将事件保存在 LMDB 数据卷中。运行中继无需邻页、IPFS、Node.js 或 Cloudflare 账号。读者在本地签名，私钥由自己保管。

其他客户端也可以接入。发送留言或回复时，请使用 `kind:1111` 事件，并遵循 KinTalk 支持的 [NIP-22 网页评论规则](docs/zh-CN/protocol.md)。

- **写入策略**　strfry 完成验签后，调用 `/app/comment-policy` 执行 [Go 写入策略](policy/main.go)，检查文章登记规则、NIP-22 标签和父评论，并在内存中执行限流。
- **容器配置**　[Compose](compose.yaml) 仅向宿主机回环地址映射端口，以非 root 用户运行中继，根文件系统只读，移除全部 Linux capabilities。[Dockerfile](Dockerfile) 固定基础镜像摘要与 strfry 提交。

<a name="文档导航"></a>

## 运维指南

| 文档 | 内容 |
| --- | --- |
| [文章登记表与配置](docs/zh-CN/configuration.md) | `topic`、`site` 和 `site *` 规则、文章标识 255 字节上限、重载检查与环境变量 |
| [公网部署](docs/zh-CN/deployment.md) | DNS、防火墙、Certbot、Nginx 和 WSS 验收 |
| [接入邻页与迁移](docs/zh-CN/kinpage-migration.md) | 插件设置、重放[试点归档](trial/README.md)、切换与回滚 |
| [备份与升级](docs/zh-CN/operations.md) | `strfry export` 备份、隔离环境中的 `import` 恢复演练、升级与监控 |
| [协议与限制](docs/zh-CN/protocol.md) | 支持的 NIP-22 `kind:1111` 事件、按 UTC 自然分钟限流、尚未支持的功能 |

## 本地开发与测试

```bash
go test ./...
go vet ./...
npm ci && npm test
```

## 许可证与致谢

- 上游中继 [strfry](https://github.com/hoytech/strfry) 使用 [GPL-3.0](https://github.com/hoytech/strfry/blob/master/LICENSE) 许可证。
- [原 Cloudflare Worker 试点](trial/README.md)沿用其 [MIT 许可证](trial/LICENSE)。
