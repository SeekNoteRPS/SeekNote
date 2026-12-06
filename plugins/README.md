# SeekNote MCP 插件

本目录是可以单独复制和安装的 Node 文档服务。输入文件名和字节后，按已注册的 Connector 自动分派，完成解析、父子切片、GTE INT8 向量化及 SQLite/FTS5 入库。检索返回原文片段、文档 ID 和来源。当前版本提供本地业务接口、stdio MCP 与受 OAuth 保护的 Streamable HTTP。

## 独立运行

从本目录执行命令。Node.js 22.18.0 已实测。安装依赖使用本目录锁文件。

```powershell
npm ci
npm run check
npm test
npm run build:extension
```

真实推理从插件自己的 `model/` 或环境变量 `SEEKNOTE_MODEL_DIR` 指定的位置读取本地模型。目录内需有 `gte-multilingual-base/` 和 `gte-multilingual-reranker-base/`，包含各自的配置、词元化文件和 `onnx/model_int8.onnx`。如果当前目录在最终版的 `project/plugins` 内，可以直接指定交付版已有权重。

```powershell
$env:SEEKNOTE_MODEL_DIR = (Resolve-Path ../model).Path
npm run check
npm run test:model
$seekNoteDemoDb = Join-Path $env:TEMP 'seeknote-plugin-example.sqlite'
node example.mjs $seekNoteDemoDb test/fixtures/two-pages.pdf "lunar archive access code ORBIT-729"
```

独立分发时将 `SEEKNOTE_MODEL_DIR` 指向实际的模型目录。模型权重单独管理。示例预期命中 PDF 第 2 页的 `ORBIT-729`。相同数据库重复执行应返回原文档 ID。数据库是独立的 Node 文件索引。

## 对接入口

- `openDocumentIndex({ databasePath, modelDirectory?, manifestPath? })` 打开索引。默认使用本目录的 Connector 清单。以 `manifestPath: null` 启动只加载内置解析器。
- `formats()` 列出实际加载的解析器和限制，`extensionFailures` 列出失败的扩展。
- `importDocument({ spaceId, fileName, bytes, onProgress? })` 接收 `Uint8Array`，反馈解析、向量化和提交阶段，返回 `{ documentId, chunks, duplicate }`。文件再次导入时复用索引。
- `searchDocuments({ spaceId, query, topK? })` 提供原文片段及来源。最多 5 条结果，默认 5。
- `close()` 等待已提交的调用并关闭资源。同一 Node 进程中的一个文件索引复用同一实例。

服务调用者负责验证身份及传入有权访问的 `spaceId`。首版对外提供的是导入、任务状态和检索。本地任务、上传、认证和 MCP 适配代码都维护在本插件目录。 [开发与验收说明](SeekNote-MCP-开发任务说明.md)


## 第二轮本地 MCP

服务通过 stdio 接收 MCP 客户端调用。客户端直接启动 `node server.mjs`。标准输出用于 MCP 消息，运行日志写入标准错误。当前固定为一个本地空间。

| 环境变量 | 含义 |
| --- | --- |
| `SEEKNOTE_MODEL_DIR` | 本地 GTE 模型目录，缺省使用插件的 `model/` |
| `SEEKNOTE_DATA_DIR` | SQLite 索引和任务数据目录，缺省为当前目录下的 `.seeknote-data/`。同一目录由一个服务进程持有 |
| `SEEKNOTE_INBOX_DIR` | 本轮允许导入的本地文件目录，缺省为数据目录下的 `inbox/` |
| `SEEKNOTE_SPACE_ID` | 此服务进程允许访问的空间，缺省为 `local` |

在插件目录执行以下命令可用真实 MCP 客户端和本地模型复验，无需先启动服务。

```powershell
npm ci
$env:SEEKNOTE_MODEL_DIR = (Resolve-Path ../model).Path
npm test
npm run test:mcp
```

自行接入 stdio 客户端时，将命令设为 `node`，参数设为本插件下 `server.mjs` 的绝对路径。在客户端配置中使用实际的模型、数据和导入目录。将样例复制到导入目录，再按顺序调用以下工具。

| 工具 | 本轮调用参数示例 |
| --- | --- |
| `import_documents` | `{"localFiles":["two-pages.pdf"], "idempotencyKey":"pdf-demo"}` |
| `get_import_status` | `{"jobId":"上一步返回的任务 ID"}` |
| `search_documents` | `{"query":"lunar archive access code ORBIT-729","topK":3}` |

每批最多 8 个文件、40 MiB，单文件继续受解析器的限制。`localFiles` 必须是导入目录下的文件名。任务数据库保存实际阶段和进度，处理完成后清除对应的暂存字节。服务重启会恢复尚未完成的任务。原文件仍由导入目录的使用者管理。

### Tool messages and progress

- Tool names, descriptions, and ChatGPT invocation labels use English. Tool results, per-file messages, and supported progress notifications follow the optional `locale` (`en` or `zh-CN`), then the client request locale (`_meta["openai/locale"]`), then English. Document excerpts remain in their source language.
- `import_documents` returns a `jobId` after submitting the files. `get_import_status` reports the current status and a message for each file. A cold model starts in `loading_model`; page and chunk counters appear only when measured. Only `ready` files are searchable, including duplicates already in the index.
- `search_documents` waits for required local models and returns excerpts with source locations. A client that includes an MCP progress token can receive search and model-loading notifications on its active request. Other clients can use the invocation label and the final result message.

本地工具与 HTTP 工具共用同一文档核心。 [MCP SDK stdio 指南](https://ts.sdk.modelcontextprotocol.io/server#stdio)


## 第三轮远程 HTTP

启动入口为 `npm run start:http`。服务默认监听 `127.0.0.1:3071`。正式接入时由部署方提供外部 HTTPS 地址和转发入口，公开的 `resourceUrl` 应为这个地址的 `/mcp`。本服务作为 OAuth 资源服务器验证令牌。OAuth 登录、客户端注册、PKCE 和令牌签发由身份提供方处理。 [MCP 授权规范](https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization) · [OpenAI 插件认证要求](https://developers.openai.com/plugins/build/auth)

### 服务配置

1. 从 `http-config.example.json` 复制一份本机配置。填写实际的 `resourceUrl`、`issuer`、`jwksUrl` 和 `requiredScope`。令牌应包含匹配的 `iss`、针对完整 `resourceUrl` 的 `aud`、账号的 `sub`、有效的 `exp` 及相应作用域。
2. `subjects` 以该发行方令牌中的 `sub` 为键。为每个账号配置默认 `spaceId`，按需要通过 `spaces` 额外授权已有空间。两平台使用不同账号时，可授予相同的演示知识库。文档按授权空间检索，上传引用及任务详情仍归提交的账号。
3. `fileHosts` 填入可信平台下载链接的实际 HTTPS 主机名，使用精确匹配。处于配置核验之前可保留空列表，此时 multipart 路径仍可用。附件下载不跟随重定向。上传接口只接收 multipart 字节，远程 MCP 不接收本机文件路径。
4. 同一数据目录只启动一个服务进程。若本地 stdio 和 HTTP 需要同时运行，为它们指定不同的数据目录。每个目录的任务、索引和临时上传都用各自的 SQLite 文件。

```powershell
$env:SEEKNOTE_HTTP_CONFIG = (Resolve-Path ./http-config.local.json).Path
$env:SEEKNOTE_MODEL_DIR = (Resolve-Path ../model).Path
$env:SEEKNOTE_DATA_DIR = Join-Path $env:TEMP 'seeknote-http-demo'
npm run start:http
```

| 入口 | 行为 |
| --- | --- |
| `POST /mcp` | Streamable HTTP，一次请求一个 MCP 连接，提供三个已有工具。需要 OAuth Bearer 令牌 |
| `GET /.well-known/oauth-protected-resource/mcp` | 发布受保护资源元数据。未认证请求返回指向该位置的挑战 |
| `POST /uploads?spaceId=<可选空间>` | multipart 表单用 `files` 字段重复传入文档。逐文件返回 `uploadId`、`fileName` 和 `expiresAt`（Unix 毫秒），或返回该文件的错误 |

上传引用绑定账号和空间，15 分钟后过期。每批最多 8 个文件、40 MiB，单文件还受解析器限制。调用导入时使用 `{"uploadIds":["..."]}` 或 `{"files":[{"file_id":"...","download_url":"..."}]}`，二选一。ChatGPT `files` 是带 `openai/fileParams` 标记的附件字段，文件名与 MIME 可选。缺失时尝试读下载响应的元数据或识别 PDF、DOC、OOXML 内容特征。无法识别则返回该文件的错误。 [OpenAI 附件参数](https://developers.openai.com/plugins/reference#file-apis)

批次成功创建后，保存 `jobId` 查询进度。工具支持可选的 `idempotencyKey`，作用范围为账号和空间，重复提交相同引用返回原任务，引用变更需使用新的幂等键。过期引用或需重试的失败项可以重新选择文件并发起新任务。

### 本地验证范围

`npm run test:http` 启动本地 HTTP 服务和测试签名密钥端点，使用 MCP SDK 客户端验证授权、multipart、暂存引用、上传后检索以及共享空间。宿主附件下载使用模拟响应验证适配、主机校验和缺失文件名的情况。真实 ChatGPT 附件链接、OAuth 登录界面及 Copilot 配置由第四轮用目标账号验收。


## 第四轮宿主接入

- **VS Code + Copilot。** 安装 [SeekNote Upload VSIX](clients/vscode/seeknote-upload-0.1.0.vsix)，通过命令面板选择文件。扩展上传内容后生成可复制给 Copilot 的导入参数。Copilot 使用自己的 MCP OAuth 连接调用导入和检索。 [安装及配置说明](clients/vscode/README.md)
- **ChatGPT。** 将同一个 HTTPS MCP 服务添加为自定义插件，通过 `files` 字段发送所选附件。 [ChatGPT 接入说明](clients/chatgpt/README.md)
- **验证。** `npm run test:http` 现在覆盖 DOCX 和 PDF 的双向查询。VS Code 的上传模块连接了真实的本地 HTTP 服务，ChatGPT 附件在测试中使用模拟的下载响应。VSIX 已在隔离的桌面 VS Code 中安装，扩展命令激活和 Copilot CLI 读取配置已验证。公网 OAuth、真实附件透传和两个已登录会话的交叉检索按 [双宿主验收表](clients/HOST-ACCEPTANCE.md) 记录。



## 本地文档管理

在插件目录操作。先停止使用目标数据目录的 MCP 服务，避免管理操作和导入同时写入索引。命令可通过 `--data-dir` 指定服务实际使用的目录，省略时读取 `SEEKNOTE_DATA_DIR`，再回退到当前目录的 `.seeknote-data/`。

```powershell
$env:SEEKNOTE_DATA_DIR = (Resolve-Path 'MCP 服务的数据目录').Path
npm.cmd run admin -- list --space course-demo
npm.cmd run admin -- delete --space course-demo --id '列表返回的文档 ID'
```

`list` 返回选定空间里的文件名、文档 ID、格式、大小、分块数和入库时间。`delete` 按空间和完整文档 ID 删除，输出里的 `deleted: true` 表示事务已提交。重复删除或传入其他空间的 ID 时返回 `deleted: false`。

删除会一并清理已提交的文本块、向量和关键词索引。原文件由上传者或宿主管理。导入任务历史仍记录当时的执行结果，待处理的导入会在服务恢复后继续处理。

## 生成和复验发布包

在插件目录运行 `npm ci`、`npm run check`、`npm test` 和 `npm run release:build`。打包输出放在 `release/`。可通过 `SEEKNOTE_RELEASE_DIR` 指定自定义产物位置。

- `seeknote-mcp-0.6.0.tgz` 包含服务源码、两个启动入口、客户端说明、VSIX、测试样例与锁定依赖信息。解包后在 `package/` 内运行 `npm ci`。
- `seeknote-connector-markdown-1.0.0.tgz` 是独立 Connector。解包后将模块放入受信任的扩展目录，配置清单里的 `entry` 指向其 `index.js`，随后重启插件。
- `SHA256SUMS.txt` 包含两个产物的 SHA-256。`MODEL-ASSETS.json` 记录两个 GTE INT8 模型文件的目录、尺寸和 SHA-256。模型单独放置，通过 `SEEKNOTE_MODEL_DIR` 指向模型目录，再运行 `npm run verify:models`。
- 指定模型目录后，使用 `npm run test:model`、`npm run test:mcp` 和 `npm run test:http` 执行本地回归。

## 来源和边界

网页通过浏览器 Worker 访问自己的 OPFS 索引。插件通过 Node 入口读写独立的 SQLite 索引。两个入口沿用 Connector v1 解析契约，当前分别维护调用边界。插件的 stdio、HTTP 和本地管理命令使用同一套 Node 业务方法，在指向同一数据目录时访问同一个索引。

`src/core/`、`src/services/store.js`、`src/config/` 来自最终版 SeekNote 的文档核心。DOC 解析提取自 `scripts/doc-service.mjs`。Markdown 来自 `extensions/markdown/`，保留单独构建入口。保留 MIT 许可和项目原样例作为复验材料。

插件运行时从包内加载 Connector、解析、切片、编码、存储和检索模块。网页 OPFS、预览和 Worker 仍由原工程维护。旧 E5 插件已从当前交付移出。各轮的实现和验证见 [CHANGELOG.md](CHANGELOG.md)。
