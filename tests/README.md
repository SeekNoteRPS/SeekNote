# SeekNote 测试说明

下面的命令在工程根目录（包含 `package.json`、`plugins/` 和 `tests/` 的目录）执行。建议使用 Windows 和与 CI 相同的 Node.js 22.18.0。示例采用 PowerShell。

## 默认检查与测试

首次在工程根目录安装两套依赖，随后执行静态检查和默认测试：

```powershell
npm.cmd ci
npm.cmd --prefix plugins ci
npm.cmd run check
npm.cmd test
npm.cmd --prefix plugins run check
npm.cmd --prefix plugins test
```

| 测试目录 | 覆盖内容 |
| --- | --- |
| `tests/app/` | 文件解析和出处、失败处理、导入队列、SQLite 检索和模型路由 |
| `tests/plugin/` | MCP 解析与入库、任务恢复、文档管理、HTTP 参数校验，以及 Markdown 扩展的启用、禁用和错误隔离 |

默认测试使用样例文件和测试向量，无需下载模型或启动服务。GitHub Actions 还会执行 `npm.cmd run build` 对应的网页生产构建。

## 网页端到端测试

本机需安装 Microsoft Edge。完成根目录依赖安装后，在第一个终端准备 GTE 权重并启动开发服务：

```powershell
npm.cmd run models:download
npm.cmd run dev -- --port 5173 --strictPort
```

服务启动后，在第二个终端回到同一工程根目录执行：

```powershell
npm.cmd run test:e2e
```

脚本使用无头 Edge 访问 `http://127.0.0.1:5173`，默认选择 INT8，验证样例导入、带出处的检索、PDF 命中高亮和刷新后仍可检索。若测试其他端口或已启动的独立运行版，先在第二个终端将 `SEEKNOTE_URL` 设为实际地址。`npm.cmd run test:e2e -- FP16` 请求使用 FP16。实测精度取决于 WebGPU 支持情况，FP16 不可用或预热失败时会回退到 INT8。

## MCP 真实模型测试

安装 `plugins/` 的依赖后，在工程根目录将 `SEEKNOTE_MODEL_DIR` 指向同时包含两个模型子目录 `gte-multilingual-base/` 和 `gte-multilingual-reranker-base/` 的父目录。两个模型均需有 INT8 权重。下例使用开发工程下载的权重，也可指向独立运行版的 `models/`。

```powershell
$env:SEEKNOTE_MODEL_DIR = (Resolve-Path './model').Path
npm.cmd --prefix plugins run test:model
npm.cmd --prefix plugins run test:mcp
npm.cmd --prefix plugins run test:http
```

- `test:model` 检查本地模型参与的文档导入和检索。
- `test:mcp` 自行启动 STDIO 服务，验证工具发现、导入、状态查询和检索。
- `test:http` 自行启动本机 HTTP 服务，用测试身份和模拟的宿主附件响应验证授权、上传和检索。真实 ChatGPT 与 Copilot 账号的接入状态见 [宿主验收说明](../plugins/clients/HOST-ACCEPTANCE.md)。

## 验证测试能够发现错误

在另行复制且已执行 `npm.cmd ci` 的工程根目录运行 `node tests/app/red-green.mjs`。脚本会临时修改 `src/core/office.js`，使 DOCX 表格行号偏移一行，确认相关测试失败，再还原源码并确认同一测试通过。完成时终端会显示 `Deliberate DOCX row error failed tests; restoration passed.`。
