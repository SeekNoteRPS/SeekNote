# SeekNote 系统设计说明

组号与成员待填写。本文对应当前代码与验证记录。

## 1 范围

单一入口解析 TXT、Markdown、PDF、DOC/DOCX、PPTX、XLSX，在本机建立可持久化的混合检索索引，并能回到原文核对出处。全部运行在浏览器的后台 Worker 和本机 SQLite 中，不调用任何在线服务。未接入 seekdb、OCR、生成式回答、登录和云存储。旧版 PPT/XLS 暂缓。独立 MCP 插件位于 [plugins/](../plugins/README.md)，使用 Node.js、本地 GTE INT8 与独立 SQLite 索引。

## 2 架构与职责

前端（页面主线程）只负责显示和交互；后端（引擎 Worker）负责一切解析、推理和存储。两边只通过 `services/engine.js` 的消息请求通信，页面不加载任何解析器或模型代码。

| 层 | 模块 | 职责 |
| --- | --- | --- |
| 前端：界面 | features/*、App.jsx、components/* | 导入区、进度、检索、文档库、阅读器的布局与动画；把用户操作转成请求 |
| 前端：页面服务 | services/engine.js | 消息客户端：1 个引擎 Worker、1 个精排 Worker、最多 3 个解析 Worker；Worker 不可用时在页面内运行同一实现 |
| | services/ingestion.js | 全部空间共用的两段式队列（并行解析，单路编码），只保存状态，不做解析 |
| | services/library.js | 文档元数据在页面的只读镜像，启动时从引擎加载 |
| | hooks/useConnectors.js | 向引擎请求可导入的格式清单（扩展名、大小上限），不加载解析器 |
| 后端：Worker 运行时 | services/engineRuntime.js | parse / embed / search / rerank / documents / outline / file / previewSections / formats / align |
| | services/store.js | SQLite 表结构、迁移、单事务写入、向量扫描、FTS5 检索 |
| 后端：核心 | core/*（device、embedding、structure、hierarchy、retrieval、vectors、pdf、office、registry） | 硬件路由、模型会话、版面单元、父子切片、检索漏斗、格式解析 |
| 共享配置 | config/model.js、config/formats.js | 模型参数、代码语言表；纯数据，两端都可引用 |

阅读器中 Excel 与 PowerPoint 的预览数据由引擎从存储的原件解析后返回（previewSections），页面只排版单元格和幻灯片；PDF、Word、代码由页面用渲染库直接显示原件字节。

页面通过 COOP/COEP 实现跨源隔离（dev、preview、发行启动器都会发送这两个头），ONNX Runtime 因此可以使用多线程 WASM。

## 3 阶段一：启动与推理调度

- **硬件路由**：首屏渲染前最多等 50 ms 做硬件探测；冷启动时 WebGPU 适配器可能更慢，此时先用上次的结果，探测完成后再更新。`navigator.gpu.requestAdapter()` 成功，且 `adapter.features.has('shader-f16')` 为真时，自动模式选 FP16（WebGPU），否则选 INT8（WASM）。手动选择 FP16 但没有可用 GPU 时，改用 INT8 并提示。原生 CUDA、DirectML、CoreML 在网页中不适用。
- **模型生命周期**：权重在本机时，入场动画结束后（约 1.1 秒）两个模型并行预加载：嵌入模型 gte-multilingual-base 在引擎 Worker 中常驻；精排模型 gte-multilingual-reranker-base 在单独的精排 Worker 中，连续 30 分钟没有搜索后释放。两者互不排队。导入过程中的查询向量在两批编码之间插入执行，不等整篇文档。
- **预热与熔断**：每个新会话先用 `测试 test テスト тест` 做一次预热推理。输出出现 NaN 或报错时，销毁该会话；若是 FP16，则本次运行改用 INT8 并提示。

## 4 阶段二：解析与父子切片

- **解析**：各格式先解析为带层级路径的块。PDF 按物理页读取文字层，把文本行合并成段落，并保存页码和归一化坐标框 `bbox [x1, y1, x2, y2]`（0–1，原点在左上）；字号明显大于正文且较短的行识别为一级或二级标题。
- **原子块**：DOCX/PPTX 同一表格的各行合并为一张完整的 Markdown 表格。代码块、`$$` 公式块、Markdown 表格和 XLSX 数据行都标记为原子单元，切片时不会被切断。
- **父段落**：沿一级、二级标题边界切分，每段不超过 1024 token；超长段落先按句切开。父段落是展示给读者的单元。
- **子切片**：在父段落内部，按段落和句号边界切成 200–256 token，相邻子切片重叠 30 token，遇到物理分页时强制切开，保证页码和坐标准确。token 数由 gte 分词器计算，在解析 Worker 中完成。
- **面包屑**：每个子切片保存 `clean_content`（展示用）和 `indexed_text = [文档名 → 一级标题 → 二级标题] 正文`（编码和全文索引用）。

## 5 阶段三：编码与落盘

- **编码**：`indexed_text` 按批送入嵌入模型（GPU 每批 32 条，CPU 每批 8 条），不加任何前缀。取 CLS 向量的前 384 维后重新做 L2 归一化，点积即余弦相似度；每条向量 1.5 KB。
- **SQLite 落盘**：数据库通过 opfs-sahpool VFS 保存在 OPFS 中，一篇文档在一个事务内写完，失败则整篇回滚。正文与向量分表存放，推理精度只决定向量写在哪一组，不会改动或使正文失效：
  - `meta`：schema_version、embedding_model；
  - `documents`：文档 ID、空间、SHA-256、大小、格式、统计信息与元数据（不含精度）；
  - `parent_chunks`、`child_chunks`：父段落与子切片的正文、面包屑、出处；
  - `embeddings`：主键 (child, model, precision)，384 维 Float32 BLOB。FP16 与 INT8 两组向量并存，只随文档一起新增或删除，切换精度永不覆盖另一组；
  - `child_fts_cjk`：FTS5 trigram，用于中日韩文本；`child_fts_en`：FTS5 porter + unicode61，用于欧洲语言；
  - `files`：原文件字节，供阅读器使用。
  旧版（版本 1）把向量存在 child_chunks 里，打开时自动迁移到 embeddings，向量不丢失。
- **去重**：同名同内容、改名的同内容，在同一空间内都直接标为重复，不做任何模型推理。
- **精度对齐**：切换精度后，检索读取当前精度的向量组；还没有这一组的文档暂时使用同一模型另一精度的向量（同一网络，分数可比），不会报错。Worker 在空闲时（1.5 秒内没有其他请求）逐篇补齐缺少的向量组，有前台请求时让出。

## 6 阶段四：四级漏斗检索

1. 查询只压缩多余空白，保留大小写和符号，编码后取前 384 维并归一化。
2. 向量路和 BM25 词法路各取 Top-20。CJK 连续 3 字及以上走 trigram 索引，较短的走子串匹配；拉丁词和数字走 porter 索引。
3. RRF 融合：`score = Σ 1/(60 + rank)`，某一路未命中则该项记 0，取综合 Top-15，其中前 10 条进入精排。融合结果在几十毫秒内先显示。
4. 精排 Worker 的交叉编码器为 10 对候选打分（每对最多 320 token）并经过 Sigmoid，过滤低于 0.35 的结果，保留 Top-5，原地重排已显示的结果。都低于阈值时显示最接近的 3 条（不低于 0.1）并提示。精排模型不可用时按融合排名显示，并给出提示。相同查询的结果在索引变化前直接复用。

各步耗时写入性能日志：query.lexical、query.embed、db.search、query.fused、query.rerank、query.total。

## 7 阶段五：结果与交互

- **父段落合并**：命中的子切片还原到所在父段落；同一父段落的多个命中合并成一张卡片，各处命中句分别高亮。
- **渐进响应**：每输入一个字符立即执行 FTS5 检索，先显示"关键词匹配"结果；停顿 100 ms（或按回车）后运行完整漏斗，先显示融合结果，精排完成后原地重排，并标注"语义高度匹配 / 相关 / 可能相关"。
- **阅读器**：全屏，只显示原文渲染，不提供提取文本视图。顶栏为文件名、出处和页码栏（上一页、页码输入跳转、下一页；手机上浮在底部）。PDF 用 pdf.js 逐页竖向渲染并按 bbox 绘制高亮；DOCX 用 docx-preview 按页排版并标出命中段落或表格行；XLSX 为带列号、行号和工作表标签的表格；PPTX 为 16:9 幻灯片；Markdown、TXT 和源代码为带行号、语法着色的源码视图。所有格式统一 880 px 列宽和页面样式，打开即定位到命中处。旧版 DOC 没有渲染，按一页显示其正文。
- **页面布局**：页面本身不滚动，侧栏和内容区是两个独立滚动区；电脑端侧栏可收起，手机端为抽屉。所有滚动区使用覆盖式细滚动条。所有提示统一为内容区顶部居中的通知（普通 / 成功 / 警告 / 错误，持续性问题保留到解决）。弹窗共用一条 Web Animations 开合曲线，内容绘制后才开始。手机端为独立布局：导入区只保留选择文件、队列和精简进度。
- **导入区**：三栏固定高度，队列每行固定三行（文件名、状态、进度或失败原因），状态文字变化不改变高度。

## 8 验证

- `npm test`：62 项 Node 测试，涵盖：
  - 路由与回退、Matryoshka 截取归一化、原子块、父子切片尺寸与重叠、PDF 框合并；
  - SQLite 事务回滚、去重、FTS5 trigram/porter、精度对齐，RRF 公式、精排阈值与卡片合并；
  - 两段式队列（并行解析、追加并入、取消、删除空间）；
  - 原有格式与事务测试。
- `npm run test:e2e [INT8|FP16]`：真实页面中解析 5 种格式、跨语言命中 PDF 第 2 页、表格值、XLSX 行、关键词优先显示、阅读器 bbox 高亮、刷新后仍可检索；耗时写入 results/gte-e2e-*.json。
- `ux.mjs`、`ui.mjs`、`browser.mjs`：固定尺寸、并行解析峰值、滚动接力、混合批次与重试、空间隔离、窄屏与深浅色、INT8/FP16 真实模型解析校验。
- **实测（Edge，RTX 40 系 WebGPU / 同机 CPU 4 线程，发行版）**：
  - FP16：5 个样例文件约 6.8 秒入库，预热后检索 82–126 ms；
  - INT8：约 4.8 秒入库，检索约 0.6 秒；
  - 首次检索或刷新后首次检索要加载模型，需要 2.5–4 秒。

## 9 SortAI 参考

参考仓库 ../sortai，提交 a3f738174577ac6d9587c1bf462439bf26674bb9：逐页 PDF、DOCX 正文与表格、XLSX 工作表的提取思路，表格行重复表头，向量批次校验，以及"先暂存、校验后再发布"的提交原则。SeekNote 不引入其云端数据库、模型网关和对象存储。
