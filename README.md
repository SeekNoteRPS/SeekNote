# SeekNote 本地文档知识库

## 功能与范围

导入讲义、论文或 Office 文件后，可以用自然语言检索，并按页码、表格行或章节打开原文核对。SeekNote 会自动识别文件格式，在本机建立索引。导入失败时，页面会提示具体文件和原因。

- **内置格式**　TXT、带文本层的 PDF、DOC/DOCX、PPTX、XLSX、代码文件及 Jupyter Notebook。
- **Markdown 扩展**　通过独立 Connector 支持 `.md` 和 `.markdown`，检索结果保留标题层级。
- **MCP 插件**　向兼容客户端提供文档导入、任务状态和检索工具，使用独立的本地索引。 [插件说明](plugins/README.md)

## 快速开始

在包含 `package.json` 的工程根目录 `./` 执行以下命令。建议使用 Windows、Edge 或 Chrome，以及 Node.js 22.18.x 或 24 及以上版本。首次安装依赖和下载模型需要联网。 [模型下载说明](model/DOWNLOAD.md)

```powershell
npm ci
npm run models:download
npm run dev -- --port 5173 --strictPort
```

打开 `http://127.0.0.1:5173/`，导入 [PDF 示例](tests/app/fixtures/two-pages.pdf)，问「月球档案的访问代码是什么」。检索结果会给出 PDF 第 2 页的 `ORBIT-729`，可打开原文核对。

需要独立运行版时，在工程根目录依次运行 `npm run build` 和 `npm run release`，然后双击 `./release-build/SeekNote-0.1.0/start.cmd`。

## 核心与扩展

SeekNote 按文件后缀选择 Connector，解析后再向量化、入库和检索。当前接口版本为 Connector v1。 [设计文档](docs/DESIGN.docx)

- 运行 `npm run build:extension` 独立构建扩展。编辑 `./public/extensions/extensions.json` 的 `enabled` 后刷新网页，即可启用或禁用 Markdown。切换只需修改清单。
- 用 `./tests/app/fixtures/图书馆指南.md` 验证。启用后查询「自习室怎么预约」可命中 `LIB-2048`。禁用时会提示格式不支持。配置了不兼容版本的扩展会被跳过，TXT 等内置格式仍可使用。
- 编写新扩展可参考 `./extensions/markdown/` 的接口和构建方式。MCP 使用自己的扩展清单，修改后重启服务。 [MCP 配置与接入](plugins/README.md)

## 测试与检查

安装依赖后，在工程根目录执行以下命令。默认用例覆盖正常检索、导入失败及扩展接入。

```powershell
npm run check
npm test
npm run build
npm --prefix plugins ci
npm --prefix plugins run check
npm --prefix plugins test
```

测试说明包含真实模型用例和在临时副本中复现失败的步骤。推送代码或发起 PR 后，GitHub Actions 会运行检查、测试和构建。 [测试说明](tests/README.md) · [CI 配置](.github/workflows/ci.yml) · [GitHub Actions](https://github.com/SeekNoteRPS/SeekNote/actions)

## 参与贡献

在 Issue 中报告问题或提出建议，附上复现步骤。从 `main` 建分支，提交 PR 时说明改动与测试结果。修改 Connector 契约时同步更新设计文档，并在 PR 中说明兼容性影响。维护者复核后合并。 [GitHub Issues](https://github.com/SeekNoteRPS/SeekNote/issues)

## 许可与已知限制

代码和扩展采用 MIT 许可。再分发时请保留第三方声明要求的版权、许可文本及 NOTICE。 [MIT 许可](LICENSE) · [第三方声明](THIRD_PARTY_NOTICES.md)

本版范围外包括 OCR、旧版 PPT/XLS、生成式回答和云同步。DOC 通过本机 Node 接口解析。ChatGPT 与 Copilot 的真实账号接入还待验证。 [宿主验收说明](plugins/clients/HOST-ACCEPTANCE.md)
