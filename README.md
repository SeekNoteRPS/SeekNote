# SeekNote 本地文档知识库

SeekNote 面向需要查阅本地资料的使用者。导入讲义、论文和 Office 文档后，用一句话或关键词检索，得到带页码、表格行或标题路径的原文片段，并可打开原文核对。文件不离开本机。

处理路径：选择文件 → 核心按后缀匹配 Connector 解析 → 父子双层切片 → 本机 gte-multilingual-base 编码（CLS 输出的 768 维向量，L2 归一化）→ 单事务写入 SQLite 与 FTS5 → 向量 + BM25 → RRF → gte-multilingual-reranker-base 精排 → 按父段落合并的结果，带面包屑、页码和 PDF 坐标高亮。解析和推理在浏览器后台 Worker 中运行，索引存于本机 SQLite（sqlite-wasm + OPFS），不调用在线 API。有 WebGPU 和 shader-f16 时用 FP16，否则用 INT8。不支持或解析失败的文件逐个提示，同批其他文件照常入库。设计见 [docs/DESIGN.docx](docs/DESIGN.docx)。

## 功能与范围

| 能力 | 提供方 | 内容 |
| --- | --- | --- |
| 内置格式 | 核心内置 Connector | TXT、PDF、Word DOC/DOCX、PPTX、XLSX、代码文件和 Jupyter Notebook 的解析与检索 |
| 扩展格式 | 独立 Markdown Connector，位于 `extensions/markdown/` | `.md`、`.markdown` 按标题层级切分，结果带标题面包屑。未启用时这类文件被跳过并提示不支持 |
| MCP 插件 | 独立 Node 服务，位于 `plugins/` | 向 MCP 客户端提供导入、任务状态查询和检索三个工具，使用自己的 Node SQLite 索引 |

不支持：OCR（扫描页会明确拒绝）、旧版 PPT/XLS、生成式回答（只返回检索证据）、账号与云同步、网页与 MCP 共用索引、扩展热加载和远程扩展地址。

仓库：[SeekNoteRPS/SeekNote](https://github.com/SeekNoteRPS/SeekNote)。

## 快速开始

工程根目录（含 `package.json`）记为 `./`。本页命令都从该目录执行，文档链接相对于本文件。

环境：Windows 10/11，Node.js 22.18+，最新版 Edge 或 Chrome。网页最低要求 Node.js 22.12，插件要求 22.18，已在 22.18.0 和 24.18.0 上验证。首次安装依赖和下载模型需要联网，之后解析和推理不联网。

```powershell
npm ci
npm run models:download                   # 首次运行，下载两个 GTE 模型的 FP16 与 INT8 权重到 ./model/，约 1.9 GB，支持断点续传
npm run dev -- --port 5173 --strictPort   # 启动前自动准备 WASM 运行时并构建 Markdown 扩展
```

也可以启动后在页面「本地处理引擎」窗口的「模型」页按精度下载或移除模型文件，页面下载可通过 `SEEKNOTE_MODEL_MIRROR` 或 `HF_ENDPOINT` 指定镜像地址。

浏览器打开 `http://127.0.0.1:5173/`，导入下表样例后检索。样例位于 `tests/app/fixtures/`。PDF 正文为英文，用于演示中文提问检索英文内容。 [模型下载说明](model/DOWNLOAD.md)

| 导入 | 查询 | 预期结果 |
| --- | --- | --- |
| `借阅规则.txt` | 书到期了还能延长借阅吗 | 命中“到期前可在服务台或自助借还机续借一次”，来源为该 TXT |
| `图书馆指南.md` | 自习室怎么预约 | 命中预约码 `LIB-2048`，面包屑为 `图书馆使用指南` 和 `自习室预约` 两级标题。禁用扩展后该文件被跳过 |
| `two-pages.pdf` | 月球档案的访问代码是什么 | 命中 `ORBIT-729`，来源为 PDF 第 2 页，可打开原文查看高亮 |
| `经费预算.docx` | 光谱仪的预算是多少 | 命中 `73921 元`，来源为第 1 张表，行范围包含第 2 行 |
| `课程汇报.pptx` | 望远镜的口令是什么 | 命中第 3 张幻灯片的 `NEPTUNE-843` |
| `实验数据.xlsx` | 月球样本保存多少天 | 命中 `48271 天`，来源为工作表 `档案指标` 的 `A2:B2` |
| `bad.doc` | 无 | 该文件显示解析失败，同批其他文件照常入库 |

`npm run dev`、`npm run preview` 和 `start.cmd` 都会发送 COOP/COEP 头，以启用多线程 WASM。DOC 使用同源本机 Node 解析服务，随这三种启动方式自动提供，纯静态托管不能提供该接口。

打包：依次执行 `npm run build` 和 `npm run release`，生成独立运行目录 `./release-build/SeekNote-0.1.0/`，内含模型、运行时、Markdown 扩展、DOC 服务和 `examples/` 样例。双击其中的 `start.cmd` 启动，无需安装依赖。

外部服务：网页运行不依赖外部服务。MCP 插件的远程 HTTP 模式需要 OAuth 配置，从 `plugins/http-config.example.json` 复制为 `plugins/http-config.local.json` 后填写，该文件已被 `.gitignore` 排除，令牌和密钥不要提交。本地测试用内置的测试签名端点和模拟附件响应代替真实平台。 [插件说明](plugins/README.md)

## 核心与扩展

核心负责文件选择、格式分派、切片、编码、索引和检索，代码在 `src/core/`、`src/services/`、`src/workers/`。扩展只实现公开的 Connector v1 契约，核心不按具体格式增加分支。架构图、流程图、契约字段和错误码见 [设计文档](docs/DESIGN.docx) 第 4 章。

Connector v1 是一个默认导出的 ES 模块：

```js
export default {
  id: 'markdown', apiVersion: 1, extensions: ['.md', '.markdown'],  // 可选 maxBytes
  async extract({ fileName, bytes, onProgress }) {
    return { sections: [{ sectionPath: ['标题'], text: '正文' }] };  // 每段可选 source
  },
};
```

- **注册与发现。** 引擎 Worker 启动时读取 `/extensions/extensions.json`，只加载同源 `/extensions/` 下 `enabled: true` 的条目，校验 `id`、`apiVersion` 和后缀冲突后注册。导入时按文件后缀匹配 Connector。
- **独立构建。** `npm run build:extension` 把 `extensions/markdown/index.js` 打包到 `public/extensions/markdown/`。`npm ci`、`npm run dev` 和 `npm run build` 会先自动执行这一步。扩展不导入核心的任何模块。
- **接入与禁用。** 编辑扩展清单 `public/extensions/extensions.json`，将 `enabled` 设为 `true` 或 `false` 后刷新页面。核心不需要重新构建，服务不需要重启。打包目录中的清单位于 `extensions/extensions.json`。修改扩展代码后重新执行 `npm run build:extension`。
- **失败处理。** 版本不符、模块缺失、后缀冲突或远程地址都会让该扩展加载失败。页面提示“扩展「markdown」加载失败”，`.md` 文件按不支持跳过，内置格式照常可用。`extract` 抛错或返回结构不合法时，该文件记为 `parse_failed`。
- **模拟失败。** 将清单中的 `apiVersion` 改为 `2` 后刷新页面，应出现上述加载失败提示，TXT 和 PDF 仍可导入和检索。

清单条目示例：

```json
{ "id": "markdown", "apiVersion": 1, "enabled": true, "entry": "./markdown/index.js" }
```

编写新扩展时，可参照 `extensions/markdown/` 的结构：一个只依赖 Web 标准 API 的 `index.js`，加一个把它复制到 `public/extensions/` 的构建脚本，再在清单中登记。启用或禁用扩展后运行 `git status --short`，变化应只有 `public/extensions/extensions.json`。

兼容性：当前只接受 `apiVersion: 1`，不支持同时加载多个版本。新增可选字段不改变版本号。不兼容的契约变更须提高版本号，旧版本扩展会被拒绝加载并提示，不会被静默调用。

MCP 插件使用同一套 Connector v1 契约，清单为 `plugins/extensions/extensions.json`，修改后重启 MCP 服务生效。插件的独立安装、测试、打包以及 ChatGPT、VS Code 接入见 [插件说明](plugins/README.md)。

## 测试与检查

默认用例不需要模型权重，CI 执行同一组命令。

```powershell
npm ci
npm run check                    # 语法、双语文案键和扩展副本一致性
npm test                         # 网页用例 ./tests/app/
npm run build
npm --prefix plugins ci
npm --prefix plugins run check
npm --prefix plugins test        # 插件用例 ./tests/plugin/
```

- **正常处理：** 各格式解析出正确的来源，如 `经费预算.docx` 的第 1 张表第 2 行、`课程汇报.pptx` 的第 3 张、`实验数据.xlsx` 的 `A2:B2`；RRF 融合、精排阈值和向量归一化结果正确。见 `tests/app/core.test.mjs`、`gte.test.mjs`、`store.test.mjs`。
- **边界与失败：** 空文件、非法 UTF-8、超大文件、加密或损坏的 DOC 返回明确错误码；编码中途失败不留下半篇文档；混合批次中失败文件不影响其他文件。见 `tests/app/baseline-core.test.mjs`、`ingestion.test.mjs`。
- **扩展接入：** 启用后 `.md` 带标题路径，禁用后返回 `unsupported_type`；版本不符、模块缺失、后缀冲突和远程地址都被隔离。见 `tests/app/baseline-core.test.mjs` 和 `tests/plugin/connector-release.test.mjs`。

真实模型用例需要 GTE 权重：网页先启动开发服务再运行 `npm run test:e2e`，插件设置 `SEEKNOTE_MODEL_DIR` 后运行 `npm --prefix plugins run test:mcp`。 [测试说明](tests/README.md)

`node tests/app/red-green.mjs` 用于确认测试能发现错误。它会临时把 `src/core/office.js` 中的 DOCX 表格行号加一，确认测试失败，再恢复并确认通过。脚本会改写源码，请在工程的临时副本中运行。

CI 配置在 [.github/workflows/ci.yml](.github/workflows/ci.yml)，每次 push 和 pull request 在 `windows-latest`、Node 22.18.0 上执行上述命令，结果见 [GitHub Actions](https://github.com/SeekNoteRPS/SeekNote/actions)。

## 参与贡献

1. 在 [GitHub Issues](https://github.com/SeekNoteRPS/SeekNote/issues) 报告问题或提出需求，附上复现文件或步骤。小改动可直接在 PR 描述中说明。
2. 从 `main` 新建分支完成改动，提交前在本地通过 `npm run check` 和 `npm test`。改动插件时另跑插件的检查和测试。
3. 向 `main` 发起 PR，写明改动内容和验证方法。
4. 维护者审查程序行为、边界情况、失败处理和测试。作者修改或回应后，维护者核对新提交，确认后合并。
5. 改动 Connector 契约或 `extensions.json` 格式时，须同步更新 `docs/DESIGN.docx` 和本 README，并在 PR 中说明对已有扩展的影响。

## 许可与已知限制

工程使用 [MIT 许可](LICENSE)，MCP 插件和 Markdown Connector 同为 MIT。MIT 允许自由复用 Connector 契约、扩展和插件，也与主要依赖的 MIT、Apache-2.0、BSD、ISC 许可兼容。

关键依赖的义务：

- Apache-2.0 依赖，如 `@huggingface/transformers`、`pdfjs-dist`、`@sqlite.org/sqlite-wasm`、`docx-preview`：分发时保留许可文本和 NOTICE。
- 两个 GTE 模型来自 Alibaba-NLP，许可为 Apache-2.0。权重不进 Git，来源说明放在各模型目录中。
- `jszip` 为 MIT 或 GPL-3.0-or-later 双许可，本项目按 MIT 使用。`lightningcss`（MPL-2.0）只在构建时使用。`@img/sharp-win32-x64` 含 LGPL-3.0-or-later 组件，按 npm 原包安装，未作修改。
- 完整依赖清单与许可文本见 [第三方声明](THIRD_PARTY_NOTICES.md) 和 `THIRD_PARTY/`。

| 格式 | 来源定位 | 边界 |
| --- | --- | --- |
| TXT / Markdown | 原文偏移、Markdown 标题 | UTF-8，2 MiB；Markdown 为独立扩展 |
| PDF | 物理页码 | 20 MiB、500 页；扫描页明确拒绝，不做 OCR；文字与图片混排时提示图片未识别 |
| DOCX | 标题、段落、表格编号和行 | 正文与表格；不还原物理页码，不识别公式和图片 |
| DOC | 原文件名、提取正文段落 | Word 97–2003；加密文件拒绝，不还原表格网格和物理分页 |
| PPTX | 幻灯片编号、标题 | 按演示顺序读取文字和文本表格；不识别图片及 SmartArt 内部内容 |
| XLSX | 表名、单元格范围、数据行、列名 | 使用已保存值，不执行公式；缓存缺失时标注；首个多非空值行视为单层表头 |

Office 文件最多 20 MiB，展开内容最多 64 MiB，单个 XML 项最多 16 MiB。其他限制：

- 同一时间只有一个浏览器窗口能打开 OPFS 索引，其余窗口退回内存模式并提示，刷新后不保留。
- DOC 依赖同源 Node 解析服务，纯静态托管时不可用。
- 网页与 MCP 插件各自维护索引，两边都使用 768 维向量。网页导入的文档需在 MCP 一侧另行导入才能被检索。
- 索引的结构版本或向量维度与当前代码不一致时，打开时会清空旧索引并提示重新导入文档。
- 只在 Windows 和 Edge/Chrome 上验证。`start.cmd` 是 Windows 脚本，其他系统可在打包目录执行 `node scripts/serve.mjs`，未经验证。
- 扩展只接受同源本地模块和 `apiVersion: 1`，启用或禁用后需刷新页面或重启 MCP 服务。
- ChatGPT 和 Copilot 的真实账号登录与附件回传尚未完成验收。 [宿主验收说明](plugins/clients/HOST-ACCEPTANCE.md)
