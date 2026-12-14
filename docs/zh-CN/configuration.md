# 文章登记表与配置说明

[English](../configuration.md) | **简体中文**

## 1. 准备 `config/topics.txt`

在项目根目录初始化白名单登记表：

```bash
test -e config/topics.txt || cp config/topics.example.txt config/topics.txt
```

首次本机验收可直接使用示例文件；**公网启用前务必编辑 `config/topics.txt`**，移除示例条目并按需登记。每行一条规则，空行与以 `#` 开头的整行注释会被忽略：

```text
topic https://journal.example/30ee7516-4a16-4e7c-bb21-8bdf9c8cff01/
site https://ethna.me/ipns/YOUR_IPNS/
```

## 2. 登记规则说明

| 指令 | 语义与限制 |
| --- | --- |
| `topic <URL>` | 精确允许单篇文章。请查看文章 HTML 中 `data-comment-config` 的 `topic` 值，保留大小写与尾斜杠（浏览器地址栏可能显示别名）。 |
| `site <URL>` | 允许该 HTTPS 根地址下所有直接以**小写 UUID + `/`** 命名的文章，新文章无需逐篇登记。此模式仅校验路径格式，不主动请求或核实文章是否已发布，应由运营者核实站点归属后添加；需严格限制实际文章时请使用 `topic`。 |
| `site *` | 单独占一行时，允许所有 HTTPS 站点的标准小写 UUID 文章直接写入，**不允许与 `topic`/`site <URL>` 白名单混用**。仍执行 Nostr 验签、标签校验、正文与父评论核验及限流，但不验证发帖人域名归属。公共模式验收时可将 `tools/probe.mjs` 的 `write` 替换为 `write-open`，并用非 UUID 文章验证策略拒绝。 |

## 3. 长度与生命周期限制

- 完整文章标识（`#I`）最长 **255 字节**（受限于当前版本 [strfry 索引上限](https://github.com/hoytech/strfry/blob/e96f967323b5a8ce375e0f3417d17722d8e15402/src/constants.h)）。
- `site` 根地址最多 **218 字节**（另为小写 UUID 与尾斜杠预留 37 字节）。
- 空登记表、格式错误或超长条目均会阻止容器启动（[deploy/start.sh](../../deploy/start.sh) 在启动前自动执行 `/app/comment-policy -check`）。
- 中继读取公开；移除登记仅影响后续写入，不会清空历史评论，已发布评论的标识保持不变（特别是 IPNS 部分）。

## 4. 修改登记后生效

修改 `config/topics.txt` 后，先校验配置再重建容器以重新挂载只读文件（保持相同项目名与 `db` 数据卷不变）：

```bash
docker compose run --rm -T --entrypoint /app/comment-policy relay -check
docker compose up -d --force-recreate --wait relay
```

## 5. Compose 与 strfry 参数

- [compose.yaml](../../compose.yaml) 支持环境变量 `RELAY_PORT`（默认 `7777`，仅绑定 `127.0.0.1`）与 `RELAY_TOPICS`（默认 `./config/topics.txt`）。
- [deploy/strfry.conf](../../deploy/strfry.conf) 默认设置：`maxEventSize = 32768`、`maxNumTags = 32`、`maxTagValSize = 255`、`maxFilterLimit = 200`、`allowedKinds = "1111"`、`writePolicy.timeoutSeconds = 4`。
