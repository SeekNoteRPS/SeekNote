# SeekNote 本地文档知识库

同一入口支持 TXT、独立 Markdown Connector、PDF、Word DOC/DOCX、PPTX、XLSX。全部在浏览器后台 Worker 与本机 SQLite（sqlite-wasm + OPFS）中运行，无云端依赖：多线程并行解析 → 父子双层切片 → 本机 gte-multilingual-base 编码（768 维截取前 384 维并重新归一化）→ 单事务写入 SQLite 与 FTS5 → 向量 + BM25 → RRF → gte-multilingual-reranker-base 精排。有 WebGPU 和 shader-f16 时用 FP16，否则用 INT8。结果按父段落合并，带面包屑、页码和 PDF 坐标高亮。设计见 [docs/DESIGN.md](docs/DESIGN.md)。

## 启动

要求 Node.js 22.12+，本次使用 24.18.0。首次安装依赖需要网络，文件解析和模型推理不调用在线 API。

```powershell
cd project
npm ci
npm run dev -- --port 5173 --strictPort
```

打开 http://127.0.0.1:5173/ 。首次可运行 npm run models:download，或从 ../release/SeekNote-0.1.0/models/ 将两个 GTE 模型目录合并复制到本工程的 model/。模型权重随独立运行版交付。dev、preview 与发行启动器都会发送 COOP/COEP 头，以启用多线程 WASM。DOC 使用同源本机 Node 解析服务，随 dev、preview 与正式启动器自动提供；纯静态托管不能提供该接口。

## 格式与边界

| 格式 | 来源 | 边界 |
| --- | --- | --- |
| TXT / Markdown | 原文偏移、Markdown 标题 | UTF-8，2 MiB；Markdown 为独立扩展 |
| PDF | 物理页码 | 20 MiB、500 页；扫描页明确拒绝，未接入 OCR；混合文字图片时提示图片未识别 |
| DOCX | 标题、段落、表格编号和行 | 正文与表格；不声称还原物理页码或识别公式图片 |
| DOC | 原文件名、提取正文段落 | 真实 Word 97–2003；加密拒绝，不声称恢复旧版表格网格或物理分页 |
| PPTX | 幻灯片编号、标题 | 按 presentation 顺序；文字、文本表格；不识别图片及 SmartArt 内部内容 |
| XLSX | 表名、单元格范围、数据行、列名 | 使用已保存值，不执行公式；缓存缺失时标注；首个多非空值行视为单层表头 |

Office 最多 20 MiB，展开内容最多 64 MiB，单 XML 项最多 16 MiB。旧版 PPT/XLS 和 OCR 暂缓。索引保存在浏览器 OPFS 中的 SQLite，刷新后仍在；同一时间只有一个窗口能打开这个索引，其余窗口退回内存模式并提示。未接入 seekdb，不生成回答。

## 验证与发布

```powershell
npm run check
npm test
npm run build
npm run test:browser
npm run test:ux
npm run test:e2e        # 可加 FP16
npm run release
```

全部 AI 测试文件统一在 ai-tests/。详见 ai-tests/README.md 和 docs/VERIFICATION.md。npm run release 生成 release-build/SeekNote-0.1.0/，内含模型、运行时、Markdown 及已打包 DOC 服务；运行 start.cmd，无需 npm install。

## 可复用接口插件

独立 SeekNote MCP 插件位于 [plugins/](plugins/README.md)，提供文档导入、任务状态查询和检索。进入插件目录可独立安装、测试和打包。插件使用自己的 Node SQLite 索引。外部客户端和 ChatGPT 演示步骤见 [插件说明](plugins/README.md#第四轮宿主接入)。

## SortAI 与历史记录

SortAI 是实现参考。参考提交 a3f738174577ac6d9587c1bf462439bf26674bb9，主要参照 document-parser-worker/src/extractors.js 的逐页 PDF、正文和表格、工作表提取思路。SeekNote 不引入其云端数据库、模型网关和对象存储。

项目源码、测试和 Git 历史见 [SeekNote GitHub 仓库](https://github.com/SeekNoteRPS/SeekNote)。CI 配置见 [.github/workflows/ci.yml](.github/workflows/ci.yml)，实际运行结果见仓库 Actions。课程提交 ZIP 内的同级 release/ 保存运行制品、模型权重和 RELEASE.md。

## 许可与协作

工程使用 MIT 许可。依赖的许可和来源见 [第三方声明](THIRD_PARTY_NOTICES.md) 与 THIRD_PARTY/。模型的来源说明随权重交付。

组员在各自分支提交可验证的改动。审查人核对行为、边界或接口，记录意见、作者处理和复核结论，再合并。可使用本地分支审查，实际记录请写在下表。

## 成员贡献与 AI 核验

| 姓名与学号 | 实质改动和 Commit | 审查对象、具体意见及处理结果 | AI 建议、采用情况及验证结果 |
| --- | --- | --- | --- |
| 由各成员据实填写 | 待填写 | 待填写 | 待填写，未使用则注明 |
