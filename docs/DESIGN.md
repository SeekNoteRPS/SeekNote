# SeekNote 系统设计说明

版本 2026-11-28。组号与成员待填写。本文对应当前代码和验证记录。

## 1 需求与范围

单一入口自动解析 TXT、Markdown、PDF、DOC/DOCX、PPTX、XLSX，再执行本机 E5 向量化、知识空间内检索及来源核对。保留原页面暖白背景、灰绿主题、中英文和深浅色。索引仅在页面内存，刷新后重新导入；模型文件可缓存。

未接入 seekdb、生成式回答、OCR、登录、云存储和特定 MCP/GPT 宿主协议。可复用浏览器插件 SDK 已另外实现，见 plugins/seeknote-sdk。旧版 PPT/XLS 暂缓。DOC 正文由同源本机服务解析，不上传外部服务器。

## 2 参考项目与架构

SortAI 仓库为用户指定的 http://csgitlab.whu.edu.cn/sortai/sortai.git，真实参考提交 a3f738174577ac6d9587c1bf462439bf26674bb9。参考 document-parser-worker/src/extractors.js 中的 PDF 逐页、DOCX 正文和表格、XLSX 工作表流程，采用 SeekNote 本机实现，不复制 SortAI 云端模型网关、数据库与对象存储。

数据流：文件队列 → ConnectorRegistry 匹配 → sections 和 source → token 感知分块 → passage 前缀 E5 编码 → 整篇原子入库 → query 前缀编码 → 当前空间余弦排序 → 前三片段与来源展示。

UI 依赖 useKnowledge 调度层，调度层依赖核心注册、分块、索引和推理。Markdown 扩展仅使用公开 Connector v1，不导入宿主内部模块。DOC 的本机服务随 Vite 和正式发行启动器提供。

## 3 接口与来源契约

Connector 包含 id、apiVersion=1、extensions 与 extract({fileName,bytes})，返回 {sections:[{sectionPath:string[],text:string,source?:object}]}。source 可选，兼容既有 TXT/Markdown。

PDF 使用 {kind:'pdf',page}；DOCX 使用 paragraph 或 table、row；DOC 使用提取正文 paragraph；PPTX 使用 slide；XLSX 使用 sheet、range、row。warning 保存公式缓存缺失或图片未识别提示。分块、索引和搜索原样传递来源，不将字数偏移冒充物理页码。

indexFile 接收 file、spaceId、registry、embedder、store、onStage、onProgress。阶段依次为 read、parse、model、embed、write、refresh；进度包括 chunks、processed、saved。只有整篇提交后 saved 才增加。queryKnowledge 使用 query 前缀真实 E5 向量，在指定空间中按余弦排序，返回文件名、章节、source、text、score。分数不是置信度。

## 4 文档解析

PDF 使用 pdfjs-dist 按物理页读取文字层，检查图像绘制操作。无文字扫描页需要 OCR，拒绝整篇入库并提示页码；文字图片共存时返回文字并提示图片未识别。加密、损坏、无正文明确失败。当前没有 OCR。

DOCX 使用 fflate 和 fast-xml-parser，按正文顺序提取段落、Heading/outlineLvl 标题、表格。表格每行重复表头与章节，保存表号和行号。只提供逻辑位置，不推断物理分页。

DOC 使用 word-extractor 的二进制 Word 解析能力，校验 OLE 签名及 FIB 加密标志。同源 /api/parse-doc 接收字节，不执行宏、外部链接或公式，不落临时文件。真实 Microsoft Word 97–2003 和加密样例已验证，不用改后缀的 DOCX 充当 DOC。旧版表格网格、物理页码和复杂版式不在本期承诺中。

PPTX 按 presentation.xml 与关系文件定义的顺序处理，读取标题、文本段落及文本表格，保存幻灯片编号。不对图片、SmartArt 视觉内容做 OCR。

XLSX 按 workbook 和关系文件遍历工作表，读取共享字符串、内联字符串、数值和布尔值，保留地址、范围、数据行。公式仅使用已保存结果，缺少缓存明确标注，不伪造运算。首个含多个非空值的行作为单层表头；合并和复杂多级表头以单元格回查。

TXT/Markdown 限 2 MiB，PDF/Office 限 20 MiB；Office 展开总量 64 MiB、单项 16 MiB，PDF 500 页。上限根据真实 4.9 MB 课件实测调整，仍有资源防护。

## 5 事务与隔离

文档 ID 由原文件名与字节 SHA-256 组成，同名同内容重试不重复计数，同名异内容视为不同文档。解析、分块或任何推理失败，整篇不入库，文件及错误保留供重试。查询只遍历当前空间和当前精度对应的 KnowledgeStore。

任务启动时捕获空间与精度；删除空间保留 tombstone，阻止晚到提交和状态事件。删除时同步清理三精度索引、任务、队列与历史。搜索版本号阻止旧请求覆盖当前页面，历史也按空间和精度分组。

每完成实际片段编码后让出事件循环。解析和模型准备使用不确定进度，权重下载按实际字节反馈，编码展示已完成块数，提交后才更新文档数。单片段从 0 到 100 是实际进度，不用假百分比填充。

## 6 交互与可访问性

正常 WASM 状态集中在运行环境，不再在主画布插入警告横幅。短提示保留顶层 popover，文件失败原因留在队列并说明可重试。

原文预览将 open 和 source 分开，退场期间保留标题、正文、尺寸和滚动位置，动画结束再清空。桌面淡出不缩放，减少动态效果直接关闭。Dialog 保存触发按钮并恢复焦点，快速重开会清理旧回调。关闭按钮、Esc、遮罩都有自动化复验。

窄屏按导入、进度、文档库纵向排列；长文件名、错误和英文文案换行。覆盖 390px、1440px、深浅色、中英文、正常及减少动效，截图等待过渡结束。

## 7 验证与发布

全部 AI 测试和材料位于 ai-tests。迁移此前 Git 中的核心与缓存基线，按新格式更新清单断言。固定向量测试只验证事务和隔离；浏览器测试另外加载 INT8、FP16、FP32 三档真实 E5，不用模拟结果代替模型验收。

PDF 第 2 页、DOC 唯一句、DOCX 表格第 2 行、PPTX 第 3 张及 XLSX 指定工作表范围均有真实模型检索记录。覆盖扫描、混合、加密和损坏文件、原子性、重试、去重、删除期间推理、多块中间计数和独立 Markdown。

红绿记录故意将 DOCX 表格行号加一，测试失败，恢复后通过。CI 接入 npm test；尚未推送和触发 GitLab 远程流水线，不伪造远程成功。成员贡献、真人互审和界面授权需实际参与者确认。

发行物由 npm run build 与 npm run release 生成，内含模型、WASM、Markdown、前端和已打包 DOC 服务，仅监听 127.0.0.1。SHA-256、Commit、Tag 与独立制品复验见 release/RELEASE.md。

SortAI 参考细节：chunking.js 在分页和标题边界切分并为表格行重复表头；embeddings.js 校验批次数量、维度与有限值；index.js 先暂存向量与 generation，再校验完整性后发布。SeekNote 采用等价的来源保留和完整提交原则，但使用 384 维 E5 而非其 1024 维云端 BGE-M3，并保留 token 预算分块。
