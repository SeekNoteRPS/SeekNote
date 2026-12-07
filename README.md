# SeekNote 本地文档知识库

2026-11-28 交付：同一入口支持 TXT、独立 Markdown Connector、PDF、Word DOC/DOCX、PPTX、XLSX。原文和问题均经本机 multilingual-e5-small 编码为 384 维向量，按知识空间及精度隔离检索。结果保留文件名、章节和来源定位。

## 启动

要求 Node.js 22.12+，本次使用 24.18.0。首次安装依赖需要网络，文件解析和模型推理不调用在线 API。

```powershell
cd project
npm ci
npm run dev -- --port 5173 --strictPort
```

打开 http://127.0.0.1:5173/ 。model/ 已带三档 E5 权重。DOC 使用同源本机 Node 解析服务，随 dev、preview 与正式启动器自动提供；纯静态托管不能提供该接口。

## 格式与边界

| 格式 | 来源 | 边界 |
| --- | --- | --- |
| TXT / Markdown | 原文偏移、Markdown 标题 | UTF-8，2 MiB；Markdown 为独立扩展 |
| PDF | 物理页码 | 20 MiB、500 页；扫描页明确拒绝，未接入 OCR；混合文字图片时提示图片未识别 |
| DOCX | 标题、段落、表格编号和行 | 正文与表格；不声称还原物理页码或识别公式图片 |
| DOC | 原文件名、提取正文段落 | 真实 Word 97–2003；加密拒绝，不声称恢复旧版表格网格或物理分页 |
| PPTX | 幻灯片编号、标题 | 按 presentation 顺序；文字、文本表格；不识别图片及 SmartArt 内部内容 |
| XLSX | 表名、单元格范围、数据行、列名 | 使用已保存值，不执行公式；缓存缺失时标注；首个多非空值行视为单层表头 |

Office 最多 20 MiB，展开内容最多 64 MiB，单 XML 项最多 16 MiB。旧版 PPT/XLS、OCR、外部 GPT/MCP 宿主按 TODO 暂缓。索引在刷新后清空，模型缓存可保留；未接入 seekdb，不生成回答。

## 验证与发布

```powershell
npm run check
npm test
npm run build
npm run test:browser
npm run release
```

全部 AI 测试文件统一在 ai-tests/。详见 ai-tests/README.md 和 docs/VERIFICATION.md。npm run release 生成 release-build/SeekNote-0.1.0/，内含模型、运行时、Markdown 及已打包 DOC 服务；运行 start.cmd，无需 npm install。

## 可复用接口插件

plugins/seeknote-sdk/ 已实现可移植浏览器 SDK，提供统一导入、真实 E5、来源检索、空间/文档管理和 Connector 注册。执行 npm run build:plugin 生成工作区 output/SeekNote_接口插件；该文件夹可整体复制到其他网页项目，不依赖原 SeekNote 页面。接入和类型契约见插件的 README.md、API.md、index.d.ts 和 plugin.json。特定 MCP/GPT 协议仍为后续适配项。

## SortAI 与历史记录

../sortai 为真实 clone 的参考源码，与 project 并列。参考提交 a3f738174577ac6d9587c1bf462439bf26674bb9，主要参照 document-parser-worker/src/extractors.js 的逐页 PDF、正文和表格、工作表提取思路。SeekNote 不引入其云端数据库、模型网关和对象存储。

原 ZIP 无 .git；本次从工作区此前保留的 SeekNote 副本恢复真实 Git 历史，本次另作提交。AI 辅助提交不冒充成员贡献和真人互审，缺失材料见 docs/HUMAN_HANDOFF.md。
