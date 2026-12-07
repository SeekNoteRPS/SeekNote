# SeekNote 本地文档知识库

## 用户、场景与范围

复习或写作业时，可以把讲义、论文和 Office 文件导入 SeekNote，再用自然语言或关键词查找原文。系统在本机按文件后缀选择 Connector，解析并建立索引。结果可定位到 PDF 页码、Office 表格行或文档章节。导入失败时，页面会指出具体文件和原因。

- **内置格式**　TXT、带文本层的 PDF、DOC/DOCX、PPTX、XLSX、代码文件及 Jupyter Notebook。
- **独立扩展**　Markdown Connector 增加 `.md` 和 `.markdown` 的解析能力，检索结果保留标题层级。独立 MCP 插件向兼容客户端提供文档导入、任务状态和检索，使用自己的索引。
- **本次范围**　本机导入和带出处的检索。OCR、旧版 PPT/XLS、生成式回答、云同步和插件市场在本版范围之外。

工程从已有的 SeekNote 前端原型开始，保留知识空间和界面布局，新增多格式文档解析、本机索引与检索、Connector v1 接口及独立 MCP 插件。源码可通过 GitHub 浏览或克隆。 [源代码仓库](https://github.com/SeekNoteRPS/SeekNote)

## 快速开始

从独立运行版开始时，在 Windows 上安装 Node.js 22.12 或更高版本，在运行目录双击 `start.cmd`，再打开 `http://127.0.0.1:5173/`。发行版内含样例和模型。

### 从源码运行

建议使用 Windows、Microsoft Edge 或 Chrome，以及与 CI 相同的 Node.js 22.18.0。首次安装依赖和下载模型需要联网。以下命令在包含 `package.json` 的工程根目录执行，示例使用 PowerShell。 [模型下载说明](model/DOWNLOAD.md)

```powershell
npm.cmd ci
npm.cmd run models:download
npm.cmd run dev -- --port 5173 --strictPort
```

### 核对一次导入与检索

1. 打开 `http://127.0.0.1:5173/`，导入 `two-pages.pdf`，点击开始处理。 [PDF 示例](tests/app/fixtures/two-pages.pdf)
2. 问「月球档案的访问代码是什么」。预期找到 `ORBIT-729`，打开结果可在 PDF 第 2 页核对出处。
3. 将 `bad.doc` 与正常文件放在同一批次处理。预期页面指出该 DOC 解析失败，正常文件仍可入库。 [损坏文件样例](tests/app/fixtures/bad.doc)

独立运行目录可在准备好模型后，从工程根目录依次执行 `npm.cmd run build` 和 `npm.cmd run release` 重新生成。生成后双击 `release-build/SeekNote-0.1.0/start.cmd`。

## 核心与扩展

核心负责发现、注册和调用 Connector，并将解析结果统一送入切片、索引和检索流程。独立 Markdown Connector 按公开的 Connector v1 契约返回正文和标题路径。接口字段、兼容规则及失败行为见设计文档第 4 章。 [系统设计文档](docs/DESIGN.docx) · [Markdown 扩展源码](extensions/markdown)

### 验证扩展接入与失败隔离

1. 在工程根目录执行 `npm.cmd run build:extension`，产物写到 `public/extensions/markdown/index.js`。源码已改动时重新构建扩展，之后切换开关只需编辑清单并刷新网页。 [网页扩展清单](public/extensions/extensions.json)
2. 在 Markdown 条目中将 `enabled` 设为 `false`，刷新网页。在新知识空间导入 `图书馆指南.md`，预期提示格式不支持。将 `enabled` 改回 `true`，刷新后重新导入，问「自习室怎么预约」，预期命中 `LIB-2048`。 [Markdown 验证样例](tests/app/fixtures/图书馆指南.md)
3. 保持启用并临时将同一条目的 `apiVersion` 改为 `2`，刷新后核对扩展加载失败提示，再用 TXT 验证内置解析仍可用。
4. 恢复配置前执行 `git diff --name-only`。若演示前工作区干净，预期只列出 `public/extensions/extensions.json`。核对后将 `apiVersion` 恢复为 `1` 并刷新。切换配置无需修改核心源码、重启开发服务或重新打包应用。

MCP 插件使用自己的清单。修改后需重启插件。接入资料包含本地 STDIO 样例、HTTP 配置示例和使用测试身份的本地验证流程。 [MCP 插件说明](plugins/README.md)

## 测试与检查

在工程根目录执行。首次测试前先完成根目录的 `npm.cmd ci`，并按下列命令安装插件依赖。默认测试无需模型权重或运行中的服务。

```powershell
npm.cmd --prefix plugins ci
npm.cmd run check
npm.cmd test
npm.cmd run build
npm.cmd --prefix plugins run check
npm.cmd --prefix plugins test
```

- **正常路径**　断言样例解析、检索结果和原文出处。
- **边界与失败**　断言损坏或不支持的文件提示、导入失败后的处理，以及同批正常文件的入库行为。
- **扩展接入**　用独立构建的 Markdown Connector 验证启用、禁用和不兼容配置的隔离。

网页静态检查覆盖 JavaScript 语法、双语文案和扩展构建一致性。需要演示测试能发现错误时，在已安装依赖的临时工程副本中运行 `node tests/app/red-green.mjs`。脚本临时偏移 DOCX 表格行号，验证测试失败，再恢复源码并验证通过。 [完整测试说明](tests/README.md)

GitHub Actions 在推送和 PR 时运行检查、默认测试及生产构建。 [CI 配置](.github/workflows/ci.yml) · [成功运行记录](https://github.com/SeekNoteRPS/SeekNote/actions/runs/47846475705)

## 协作与贡献入口

在 Issue 写明输入样例、复现步骤和预期结果。从上游 `main` 建分支，PR 说明改动、测试结果及兼容性影响。由另一位成员审查，作者处理或解释意见后由审查人复验，CI 通过后由非作者组员合并。修改 Connector 契约时同步更新设计文档。 [GitHub Issues](https://github.com/SeekNoteRPS/SeekNote/issues)

Issue #1 记录了一个 XLSX 兼容问题。工作表关系使用不同的合法命名空间前缀时会报解析失败，记录中有复现输入和修复建议，复核仍待完成。 [Issue #1 复现记录](https://github.com/SeekNoteRPS/SeekNote/issues/1#issuecomment-7485317857)

## 许可与已知限制

SeekNote 代码和独立扩展采用 MIT 许可，便于使用、修改和再分发。分发时保留 MIT 版权和许可文本，并按第三方声明保留相应的来源、许可和 NOTICE。 [MIT 许可](LICENSE) · [第三方声明](THIRD_PARTY_NOTICES.md)

扫描 PDF 需要文字层才能检索。DOC 依赖本机 Node 解析服务，网页和 MCP 各自保存索引。MCP 已有本机 HTTP 和模拟附件用例，真实 ChatGPT 与 Copilot 账号登录、附件传递和交叉检索仍待验收。 [宿主验收说明](plugins/clients/HOST-ACCEPTANCE.md)
