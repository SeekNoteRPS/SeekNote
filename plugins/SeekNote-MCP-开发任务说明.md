# SeekNote MCP 开发与验收说明

| 项目 | 约定 |
| --- | --- |
| 适用工程 | `SeekNote_SortAI_含独立插件_最终交付/project`，网页工程已完成。MCP 后续代码与测试在 `project/plugins/` 内独立维护 |
| 基线标识 | 外层 `版本信息.json` 记录的 `projectCommit` 为 `8ca34e8515c300de0b5aa935fe42422ae5288215`。该值用于定位原交付基线，后续发布时以实际提交和产物哈希为准 |
| 文档用途 | 开发分工、接口联调、交接和验收。本文件中“待实现”的路由及工具是开发约定 |
| 状态日期 | 2026-12-06 |

## 1. 首版交付范围

用户能在 ChatGPT 或 VS Code + GitHub Copilot 选择一个或多个文档，将文件存入自己的默认知识库，查看逐文件导入结果，并通过问题检索原文片段。SeekNote 后端统一负责解析、切片、向量化、入库和检索。两个宿主连接同一个 MCP 服务，获得同一个授权空间内的文档 ID 和原文位置。

| 能力 | 外部宿主首版 | SeekNote 应用或后端 |
| --- | --- | --- |
| 选文件、提交导入 | 宿主负责文件选择。MCP 工具提交导入 | 后端自动从 Connector 注册表选择解析器，处理文件并入库 |
| 查看导入状态 | 可查任务与逐文件状态、进度、失败原因 | 服务端保存状态并返回真实页数或分块数 |
| 检索 | 输入问题，获取原文片段及出处 | GTE 向量检索、BM25、RRF 和 GTE 重排 |
| 知识空间 | 默认使用服务端分配的知识库。已授权的接入方也可显式传入空间 ID | 后端映射身份、默认空间和授权空间 |
| 文档列表和删除 | 由本地管理员通过插件命令处理 | 已提供按空间列出文档与按文档 ID 删除的命令，操作 MCP 后端索引。网页文档管理继续使用浏览器 OPFS |
| 创建、改名及删除空间 | 由部署配置分配可用空间 | 空间的交互管理属于后续范围 |
| 预览和页面交互 | 返回文字片段、来源定位和必要的状态 | SeekNote 网页负责文件预览、文档列表、通知和其他交互 |

**对外提供的内容。** 一个可访问的 `/mcp` 地址、授权步骤、三个工具的接口文档、ChatGPT 和 Copilot 的配置说明，以及可复现的导入和检索样例。VS Code 另外有文件上传入口。模型、SQLite、上传文件缓存及扩展注册均由服务端管理。扫描 PDF 的 OCR、旧版 `.ppt` 和 `.xls`、论文推荐及浏览器索引迁移留待后续。

## 2. 当前实现与证据

| 代码位置（相对 `project/`） | 当前事实 | 后续怎么接 |
| --- | --- | --- |
| `plugins/index.js`、`example.mjs` | 可独立于网页运行的 Node 文档入口。接收文件名和字节，提交单文件索引并检索 | MCP 和后台任务复用 `openDocumentIndex`。批量、身份、状态和传输由外层负责 |
| `plugins/src/registry.js`、`src/core/registry.js`、`src/core/contracts.js` | 共用 Connector v1。Node 已能直调 DOC 解析、通过 Node 版本的 PDF.js 读文本层，并加载受信任的本地扩展清单 | 接收真实文件后自动分派。启动日志和项目说明应体现实际加载的格式与扩展失败项 |
| `src/core/pdf-extraction.js`、`src/core/office.js`、`scripts/doc-service.mjs` | PDF、Office、DOC 的共享提取逻辑。可保留页码、段落、表格、幻灯片和单元格来源 | 工具结果保留原始定位字段。准备每类格式的定向检索断言 |
| `src/core/document-pipeline.js`、`src/core/gte-inference.js`、`src/core/retrieval.js` | 插件复用了从原网页工程提取的父子切片、向量编码、融合和重排逻辑 | 沿用随工程交付的本地 GTE INT8。后端以实际模型及索引规格管理数据 |
| `plugins/src/sqlite.js`、`src/services/store.js`、`src/services/engineRuntime.js` | Node 文件型 SQLite/FTS5 持久化，Web Worker 使用自己的 OPFS 索引。当前两个运行入口各自管理数据。索引提交使用事务 | 任务和文件暂存可单独存放。两端宿主共用后端索引。保持现有网页运行入口 |
| `extensions/markdown/`、`public/extensions/extensions.json` | Markdown 有独立实现、构建入口及注册清单 | 补齐最终版启用、禁用、运行失败和契约测试的可复查证据 |
| 历史 E5 浏览器 SDK | 第一轮移出旧目录及专用测试 | 新插件仅使用包内的 GTE 文档核心和独立配置 |

已有本地验证覆盖 TXT、Markdown、PDF、DOC、DOCX、PPTX、XLSX 的真实解析和向量化入库，以及 PDF 第 2 页定向检索、重启后检索、同空间去重、空间隔离和禁用 Markdown 后拒绝新的 Markdown 导入。最终版路径上的 PDF 示例已实际运行，现有 69 项 Node 测试当时全部通过，网页生产构建也已静态通过。**本地 MCP 和远程 HTTP 均已在本机验证。目前仍需公网环境及真实双宿主接入记录。** 本地验证的空间隔离只说明索引按空间查询，用户级授权须由对外服务实现。

从 `project/plugins/` 复现 PDF 闭环。已验证 Node.js 22.18.0。插件具有自己的锁文件。模型目录可单独指定，在交付工程中可直接复用已有权重。

```powershell
$seekNoteDemoDb = Join-Path $env:TEMP 'seeknote-core-example.sqlite'
npm ci
$env:SEEKNOTE_MODEL_DIR = (Resolve-Path ../model).Path
node example.mjs $seekNoteDemoDb test/fixtures/two-pages.pdf "lunar archive access code ORBIT-729"
```

预期返回 `ORBIT-729` 原文及 `source.page = 2`。用相同数据库重复执行应返回 `duplicate: true`，且文档 ID 保持一致。该命令的运行结果属于 Node 核心验证。

## 3. 运行结构与调用契约

```mermaid
flowchart LR
    A["ChatGPT 附件"] -->|"宿主文件引用"| M["SeekNote /mcp"]
    B["VS Code 选文件"] --> U["POST /uploads"]
    U -->|"uploadIds"| C["GitHub Copilot"]
    C --> M
    M --> P["鉴权与空间映射"]
    U --> P
    P --> J["文件暂存、导入任务与检索编排"]
    J --> I["openDocumentIndex"]
    I --> R["Connector 注册表"]
    R -->|"格式解析与原文位置"| I
    I --> G["本地 GTE 与 SQLite / FTS5"]
    G --> I
    I --> J
    J --> M
```

### 3.1 已实现的独立 Node 接口

| 接口 | 现有行为 |
| --- | --- |
| `openDocumentIndex({ databasePath, modelDirectory?, manifestPath? })` | 打开一个索引实例。默认读项目模型和扩展清单。传 `manifestPath: null` 时加载内置解析器 |
| `formats()`、`extensionFailures` | 查已注册的格式及大小限制，获取清单加载失败项 |
| `importDocument({ spaceId, fileName, bytes, onProgress? })` | 一次处理一个文件。输入为 `Uint8Array`，返回 `{ documentId, chunks, duplicate }`。回调阶段为 `parsing`、`embedding`、`indexing` |
| `searchDocuments({ spaceId, query, topK? })` | 查询长度 1–1000 字符，`topK` 取 1–5，默认 5。返回 `documentId`、`fileName`、`snippet`、`sectionPath`、`source` 和 `relevance` |
| `close()` | 等待已提交的调用后释放模型及数据库。同一个数据库在服务进程中复用一个索引实例 |

### 3.2 MCP 接口与当前状态

**第二轮已通过本地验证。** `server.mjs` 通过 stdio 提供三个工具，本地导入参数为 `localFiles[]`。调用仅能读取服务配置的导入目录。任务状态进入 SQLite，重启后可继续处理未终结的条目。本地与远程工具共用文档核心。

**第三轮 HTTP 服务已通过本地验证。** 插件现在提供远程传输入口、OAuth 身份与空间校验、multipart 暂存和宿主附件适配。公网 HTTPS、实际 OAuth 登录、真实宿主文件链接及双端交叉检索进入第四轮验收。

用同一个 `/mcp` 提供 Streamable HTTP。使用与目标宿主实测兼容的 MCP SDK，锁定版本。工具需要输入校验、输出 schema、结构化结果和宿主可读的文本。在宿主侧按写入性质标识导入工具，查询状态和检索保持只读。 [MCP 工具规范](https://modelcontextprotocol.io/specification/2026-07-28/server/tools) · [MCP 传输规范](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports)

| 工具 | 入参 | 成功返回与行为 |
| --- | --- | --- |
| `import_documents` | `spaceId?`、`uploadIds[]` 或 `files[]` 二选一、`idempotencyKey?` | `jobId`、已授权的 `spaceId`、批次 `status` 和 `files[]`。收到真实文件后持久化任务并返回，解析和入库在后台进行 |
| `get_import_status` | `jobId` | 返回批次状态和逐文件记录。逐项使用稳定的 `itemId`，可带 `fileName`、`progress`、`documentId`、`duplicate` 或 `error` |
| `search_documents` | `spaceId?`、`query`、`topK?` | 返回 `{ hits: [...] }`。直接采用现有 Node 查询限制和来源结构。找不到结果时返回空数组。缺失的标题路径使用空数组 |

`spaceId` 缺省时取调用者已配置的默认空间。显式空间也需校验归属或共享授权。跨平台演示为两个测试身份配置同一个演示知识库。现有 Node 接口按传入的空间查索引，网络入口负责身份校验。

`POST /uploads` 是 VS Code 选文件命令使用的受认证字节入口，接受 multipart 文件并返回逐文件的 `uploadId` 或错误。引用绑定上传身份和目标空间，并有有效期。上传只是暂存，随后由 Copilot 调用 `import_documents` 排队入库。ChatGPT 文件引用由专用适配器读取为暂存文件，两条路径统一进入同一任务处理流程。

### 3.3 JSON 示例

以下是新 MCP 工具的预期输入和输出，ID 均为示例。

Copilot 调用 `import_documents`。

```json
{
  "uploadIds": ["up_001", "up_002"],
  "idempotencyKey": "demo-import-01"
}
```

`import_documents` 返回任务。

```json
{
  "jobId": "job_001",
  "spaceId": "course-demo",
  "status": "queued",
  "files": [
    {"itemId": "item_01", "fileName": "规则.pdf", "stage": "queued"},
    {"itemId": "item_02", "fileName": "空白.pdf", "stage": "queued"}
  ]
}
```

`get_import_status` 使用 `{"jobId":"job_001"}` 查询，批次完成后可能部分成功。

```json
{
  "jobId": "job_001",
  "spaceId": "course-demo",
  "status": "partial",
  "files": [
    {
      "itemId": "item_01",
      "fileName": "规则.pdf",
      "stage": "ready",
      "progress": {"chunksDone": 7, "chunksTotal": 7},
      "documentId": "doc_001",
      "duplicate": false
    },
    {
      "itemId": "item_02",
      "fileName": "空白.pdf",
      "stage": "failed",
      "error": {"code": "no_extractable_text", "message": "未提取到可索引的文本", "retryable": false}
    }
  ]
}
```

`search_documents` 使用 `{"query":"验收材料交到哪里","topK":3}` 查询。

```json
{
  "hits": [
    {
      "documentId": "doc_001",
      "fileName": "规则.pdf",
      "snippet": "请将验收材料提交到课程仓库。",
      "sectionPath": ["材料提交"],
      "source": {"kind": "pdf", "page": 2},
      "relevance": 0.8
    }
  ]
}
```

## 4. 后台任务、错误及文件来源

### 4.1 状态与恢复

1. **接收。** 根据宿主身份确定空间，检查批次和单文件限制，接收字节或核验已暂存引用。ChatGPT 短时效文件链接应在请求期间转成后端可读的暂存文件。只有具有持久化任务记录的批次才能返回 `jobId`。可识别的单文件输入错误单独记录，允许同批其余文件继续。
2. **执行。** 用 `importDocument` 处理单文件。阶段为 `queued → parsing → embedding → indexing → ready`，任何处理阶段都可进入 `failed`。将回调里的 `page/pages` 或 `chunksDone/chunksTotal` 保存为进度。有些阶段没有可计算的总量，返回阶段即可。去重命中可以直接结束为 `ready` 并标记 `duplicate`。
3. **完成。** 收到索引事务已提交的成功返回后，将条目标为 `ready`。只要还有项未终结，批次保持 `queued` 或 `running`。终结后全部就绪为 `completed`，部分成功为 `partial`，全部失败为 `failed`。
4. **重试。** 同一身份及空间的同一个幂等键重发相同输入时返回原任务 ID。幂等键对应不同输入时返回冲突。不同任务提交相同内容由现有 Node 核心按空间和内容哈希去重。发生中断后，重跑尚未完成的条目会复用可能已提交的文档。暂存文件已不可读时，将对应条目标为可重试失败并提示重新上传。
5. **清理暂存。** 对待使用的临时上传引用设置有效期。任务已接收的文件保留至处理完成或到达约定重试期限。暂存站点及日志均使用非公开数据路径，交付说明明确文件保留和清理行为。

```mermaid
sequenceDiagram
    participant Host as 外部宿主
    participant MCP as SeekNote MCP
    participant Job as 任务记录与文件暂存
    participant Core as Node 文档核心
    participant DB as SQLite / FTS5
    Host->>MCP: import_documents
    MCP->>MCP: 校验身份和目标空间
    MCP->>Job: 暂存文件并持久化导入任务
    MCP-->>Host: jobId 和逐文件初始状态
    Job->>Core: 逐文件执行 importDocument
    Core-->>Job: 保存解析和向量化进度
    Core->>DB: 原子提交文档及索引
    DB-->>Core: 已提交
    Core-->>Job: documentId，标记 ready
    Host->>MCP: get_import_status(jobId)
    MCP->>Job: 查授权任务
    MCP-->>Host: 逐文件结果
    Host->>MCP: search_documents(query)
    MCP->>Core: 查询已授权空间
    Core-->>MCP: 命中片段和位置
    MCP-->>Host: hits
```

### 4.2 错误约定

工具级无效参数、权限不足或服务不可用由工具错误表达。导入任务接受后产生的单文件错误进入 `files[].error`，使同批正常文件可继续处理。公开错误返回稳定 `code`、可读 `message` 和 `retryable`。具体异常和堆栈写入服务端排查日志。

| 候选公开错误码 | 来源或含义 | 用户怎么处理 |
| --- | --- | --- |
| `unsupported_format` | 核心 `unsupported_type`，格式未注册 | 改用支持格式，或由管理员启用对应 Connector |
| `file_too_large` | 文件超过解析器限制或 PDF 超过页数上限 | 减小文件或拆分 |
| `invalid_document` | `parse_failed` 或文件签名、结构损坏 | 核对格式，重新导出并上传 |
| `encrypted_document`、`ocr_required`、`no_extractable_text` | 口令保护、需要 OCR、无可提取文本 | 使用获得授权的可读版本，或先做 OCR |
| `upload_expired` | 临时引用失效且未成功接收文件字节 | 重新选择文件 |
| `invalid_request`、`idempotency_conflict` | 输入字段无效或幂等键与已有输入冲突 | 修正输入后重试 |
| `access_denied` | 当前身份无权操作引用、任务或空间 | 使用有权限的账号或知识空间 |
| `model_unavailable`、`storage_error` | 模型加载或推理失败、索引写入失败 | 由部署方恢复，再按任务返还的指示重试 |

### 4.3 格式、来源和边界

| 文件 | 首版支持及来源要求 |
| --- | --- |
| TXT、Markdown | UTF-8 文本，Markdown 保留标题路径。Markdown 取决于 Connector 是否启用 |
| PDF | 支持文本层，返回 `source.page` 和可用的 `bbox`。加密、空文档、纯扫描或无法抽取的图片页按解析结果报错 |
| DOC | Word 97–2003 二进制文档，返回 `source.paragraph` |
| DOCX | 正文返回段落编号，表格返回 `table`、`row` |
| PPTX | 文本按 `source.slide` 定位 |
| XLSX | 返回 `sheet`、`range`、可用的 `row` 和公式缓存缺失提示 |
| 代码文件 | 当前内置解析器还登记部分代码后缀。以 `formats()` 返回清单为准，正式宣称支持前补对应验收 |

沿用现有解析限制。PDF 与上述 Office 格式单文件上限为 20 MiB，PDF 最多 500 页。Office 解包仍受现有总展开大小和单 XML 大小限制。其他格式使用 Connector 声明或默认的 2 MiB。上传层可以设置符合实际运行资源的批次上限，并在接入说明注明。选择和检索仅使用调用者有权访问的数据。宿主文件适配器校验下载来源和有效期，限制大小、耗时和跳转，用户输入的任意 URL、本机磁盘路径和扩展代码不作为外部工具参数。

## 5. 宿主接入约定

本轮已提供 [VS Code 安装与配置说明](clients/vscode/README.md)、[ChatGPT 接入说明](clients/chatgpt/README.md)和[双宿主验收表](clients/HOST-ACCEPTANCE.md)。本地 HTTP 测试已验证双向查询。目标账号的登录与附件传递待现场确认。

### ChatGPT

1. 用目标账号和工作区从自定义 MCP 入口连接可达的 `/mcp`。先验证登录、发现工具、读工具调用及写入确认。可选受控 HTTPS 或宿主支持的 Secure MCP Tunnel，具体以账号实测结果为准。 [OpenAI 自定义 MCP 接入指南](https://developers.openai.com/api/docs/guides/custom-mcp-server)
2. 在 `import_documents` 的顶层声明 `files`，通过 `_meta["openai/fileParams"]` 将其标记为文件参数。对象 schema 声明 `file_id`、`download_url`、`file_name` 和 `mime_type`。前两项必填，后两项可选。若直接选择的对话附件无法传给工具，使用受支持的插件文件选择或上传组件实现最小入口，再核对真实字节是否可读。 [OpenAI 文件输入和上传组件](https://developers.openai.com/plugins/reference#file-apis)
3. 演示独立选择 PDF，调用导入和状态工具，再检索并核对页码。记录目标账号类型、接入路径和实际支持的文件入口。

### VS Code + GitHub Copilot

1. 按实际测试的 Copilot 配置方式连接同一个 `/mcp`。交付配置模板和授权说明，记录 VS Code 版本、Copilot 版本和使用的配置入口。 [VS Code MCP 接入](https://code.visualstudio.com/docs/agent-customization/mcp-servers) · [Copilot MCP 配置参考](https://code.visualstudio.com/docs/agents/reference/mcp-configuration)
2. 提供 `SeekNote: 选择文档` 命令。用系统文件选择器取文件字节，通过已认证的 `POST /uploads` 获得 `uploadIds`，再在 Copilot 会话中提交这些引用并调用导入工具。说明手动复制引用的操作，自动带入对话可后续增加。 [VS Code 文件选择 API](https://code.visualstudio.com/api/references/vscode-api#window.showOpenDialog)
3. 演示选择 DOCX 或 XLSX，提交导入并查看状态。在 ChatGPT 查询同一文档，核对文档 ID 和来源。

本地可用 Inspector 或独立 MCP 客户端联调工具。双宿主目标用实际客户端验收。配置任务由部署环境负责人提供可授权的入口与凭据，开发者无需个人 Cloudflare 账号权限即可在本地联调。

## 6. 课程扩展契约

MCP 证明两个宿主可以复用一套服务。课程的独立扩展由 Connector 单独验收，验证新增格式或处理能力可以按公开契约接入。

- Connector v1 默认导出 `id`、`apiVersion: 1`、`extensions`、`extract`，可选 `maxBytes`。接收 `{ fileName, bytes, onProgress }`，返回 `{ sections }`。每段包含 `sectionPath: string[]`、`text: string`，可附带 `source`。
- Markdown 模块使用 `npm --prefix extensions/markdown run build` 独立构建。记录产物位置及如何通过受信任清单中的 `id/apiVersion/enabled/entry` 注册。演示禁用后重新导入同一样例应返回格式不支持，使用独立库或有明确清理过程的测试库核对结果。
- 扩展无法加载时在启动信息中看到原因，内置 TXT 仍可导入。扩展在解析某份文件时抛出错误，该文件进入失败结果，其余文件按原流程处理。
- 由核心模块开发者之外的组员负责独立扩展的接入或改进。交付公开契约、接入步骤、失败处理和至少一条集成或契约测试。扩展按配置加载，不需要人工勾选某一格式。

## 7. 可直接分派的任务

| 编号 | 当前状态及负责人方向 | 实施内容 | 完成条件 |
| --- | --- | --- | --- |
| T0 宿主探测 | 待实测。宿主接入负责人 | 确认两账号许可、接入方式、认证方式和真实文件传递路径 | 两个目标宿主都能发现并调用同一个测试服务，分别提交测试文件。记录账号类型、软件版本、认证和限制 |
| T1 核心基线 | **第一轮已独立运行并通过本机验证。** 核心负责人 | 保留 `openDocumentIndex` 和现有七种格式，校对核心版本和本地示例 | 接手时可复现 PDF 第 2 页、重启后持久化和同空间去重。提供独立包安装、模型配置和验证命令 |
| T2 独立 Connector | Markdown 已接入，正式验收资料待补。扩展负责人 | 补齐启停、故障、真实格式定位测试和公开接入说明 | 能独立构建，配置接入后新的 Markdown 可导入。禁用或故障时现象与说明一致，TXT 保持可用 |
| T3 对外服务 | 第三轮已实现并通过本地 HTTP 验证。核心与接口负责人 | 实现 `/mcp`、认证、空间映射、`/uploads`、持久任务和三个工具 | 在本地通过契约和集成测试。混合批次、去重、权限检查和重启恢复均可复现 |
| T4 双宿主联调 | 接入入口已交付，本地交叉验证通过。真实宿主实测待办。宿主接入负责人 | ChatGPT 文件适配、VS Code 文件命令、两端配置与交叉查询 | ChatGPT 导入的 PDF 可在 Copilot 检索。Copilot 导入的 DOCX/XLSX 可在 ChatGPT 检索。记录同一服务版本及文档 ID |
| T5 验收发布 | 独立打包与本机复验完成。真实宿主记录待补。全组 | 更新文档、本地测试命令、独立产物和发布记录 | 从干净副本可复现，交付两个宿主的真实运行证据及课程要求的协作、设计与制品记录 |

T0 和 T2 可与 T3 并行推进。T4 在 T0 与 T3 满足前提后执行。T5 汇总前面各任务的证据。三名组员可分别负责核心与公共接口、独立扩展与格式、外部接入与联调。每人都应完成代码或测试改动并审查其他成员至少一次，记录具体意见及处理结果。

### 五轮执行安排

| 轮次 | 范围 | 轮次完成条件 |
| --- | --- | --- |
| 第一轮 | 独立插件包、复用核心、安装与复现基线 | 插件目录离开网页源码仍可安装和运行。验证 SQLite、各格式、Markdown 和真实 GTE 检索 |
| 第二轮（已完成） | 本地 MCP 与导入任务 | 本地客户端发现三个工具，可导入、查询逐文件状态、检索及复现典型失败 |
| 第三轮（本地验证已完成） | 远程传输、授权与文件适配 | Streamable HTTP、知识空间授权、暂存上传和附件适配已通过本机集成验证 |
| 第四轮（本地验证已完成，待公网验收） | 双宿主接入 | ChatGPT 与 VS Code + Copilot 完成双向导入和交叉检索，取得真实宿主证据 |
| 第五轮（本地发布完成，待现场记录） | 回归与课程交付 | 独立 Connector 证据、本地回归记录、版本产物和复现材料齐全 |

第一轮从最终版网页核心提取可复用源码到本插件内部，并移除插件副本中的网页预览与浏览器运行依赖。原工程路径用于追溯提取来源，运行时直接加载插件包内的 `src/` 和 `extensions/`。旧浏览器 SDK 和专用测试从当前工程交付范围移出。后续以本插件的锁文件、测试及构建入口为准。

## 8. 验收和发布记录

| 验收项 | 操作与通过标准 | 记录材料 |
| --- | --- | --- |
| 本地真实核心 | 有文本的两页 PDF 导入后检索特征句，命中第 2 页。重启后去重和检索结果保持。逐个导入 TXT、Markdown 和 Office 样例 | 运行命令、模型版本、样例名、文档 ID、结果及来源 |
| 格式定位 | 从 DOC/DOCX 命中可定位的正文或表格。PPTX 命中指定幻灯片。XLSX 命中指定工作表和范围 | 语料、查询、期望位置和实际返回 |
| 批次和故障 | 正常文档与无文本、损坏、超限、未支持文件混合提交。成功项可检索，失败项逐条反馈。可核对 PDF 页数和分块过程 | 脱敏任务参数、阶段、结果与错误码 |
| 中断和隔离 | 同一请求重发、并发重复导入及重启后处理验证。无权限身份无法读取上传引用、状态、知识内容。已授权两个宿主可访问共同演示空间 | 测试断言和脱敏记录 |
| 独立扩展 | Markdown 独立打包，按同一组 fixture 观察启用、禁用和故障。TXT 照常运行 | 扩展包、注册配置、契约测试和对照结果 |
| 双宿主复用 | 一端导入，另一端检索，再反向演示。相同文档在两个宿主的文档 ID 和定位一致 | 宿主与服务版本、两套配置、脱敏工具请求与返回 |
| Web 与工程交付 | 在插件目录或独立副本完成安装、检查、契约测试和打包，保留本地运行结果。网页工程沿用既有交付 | 命令和结果、课程验收材料 |

交接包至少包括 MCP 服务源码和可运行产物、锁文件、配置示例、启动步骤、模型与数据库位置说明、两个宿主的接入文档及测试 fixture。若独立运行包引用工程公共逻辑，打包或安装依赖时须把所需代码一起交付，并从干净目录验证。

插件接入、验证和复现记录维护在本插件目录。可运行产物在插件的 `release/` 中，运行 `npm run release:build` 可重新生成。课程总交付所需设计与发布材料由交付负责人统一归档，并记录本地验证、成员贡献及审查。根据任务书在仓库外 `release/RELEASE.md` 留存最终 Commit、Tag 目标、制品 SHA-256 和启动结果。保留一个能在临时副本中故意触发失败并恢复通过的测试例子。

## 9. 参考材料

- SeekNote 交付根目录《大作业任务书》《项目选题与参考案例》《项目交付模板与检查清单》。
- [当前 Node 文档入口说明](README.md)。
