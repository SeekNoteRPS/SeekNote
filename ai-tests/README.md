# AI 测试统一目录

本目录保存 AI 创建或迁移的测试、样例、截图、录屏和结果。

- core.test.mjs：格式、来源、事务、重试、删除和错误边界。固定向量仅用于事务单元测试。
- baseline-core.test.mjs / baseline-cache.test.mjs：从先前真实 Git 副本迁移，格式断言按新增内置格式更新。
- browser.mjs：Edge 的 INT8 / FP16 GTE 实测、格式定位、混合批次、弹窗、桌面窄屏、主题、双语和录屏。
- ui.mjs：单独页面导入与检索诊断。
- ingestion.test.mjs：导入队列与内存索引服务（混合批次、重复内容跳过、跨空间排队、取消与重试、删除空间时丢弃晚到结果、上次会话清单不含正文）。
- gte.test.mjs / store.test.mjs：硬件路由、Matryoshka、原子块与父子切片、SQLite 事务与 FTS5、RRF 与精排阈值。
- gte-e2e.mjs：真实页面里 gte 引擎全流程（参数 INT8 或 FP16），耗时写入 results/gte-e2e-*.json。
- reader-previews.mjs：阅读器六种格式预览（PDF 页面与坐标框、Word 分页、Excel 表格、幻灯片、Markdown 与代码行号），截图在 results/ux/30-*。
- pdf-batch.mjs：同批 8 个 PDF（多于解析线程数），每个都必须走完解析，不能停在提取正文。
- reader-previews.mjs 还检查：六种格式预览列宽一致（880px）、打开即可见命中处、页码栏上一页与输入页码跳转。
- reader-stability.mjs：切换预览/提取文本与重新打开不重建 DOM、不闪烁。
- search-speed.mjs：页面内计时，回车到首批结果、回车到精排完成，含导入进行中的检索。
- import-timeline.mjs：每个文件解析/入库的时间线（可传入任意文件路径；QUERIES="a|b" 时打印融合与精排结果）。
- rerank-bench.mjs / load-probe.mjs / render-profile.mjs / pdf-sections.mjs：精排耗时、模型拉取与加载耗时、主线程 CPU 分析、PDF 段落提取结果，诊断用。
- ui-details.mjs：启动转圈、提示归属内容区（打开弹窗时收回）、新检索骨架屏最短时长、重复检索不重跑、旧版 DOC 文本分页、代码格式按扩展名列出。
- features-check.mjs：原文中上一处 / 下一处命中、展开收起过渡、推荐换一批、文档库按格式与名称筛选及批量删除、手机布局无横向溢出。
- migrate-opfs.mjs：在浏览器存储中写入旧版（版本 1）索引，打开后迁移、导入与检索均正常。
- excerpt-toolbar.mjs：结果摘要展开 / 收起只动容器、文字不移动、列表跟随滚动保持在视野内；文档库工具栏两行布局（中英文、桌面与手机）。
- suggest-refresh.mjs：推荐检索换一批时标签和刷新按钮不动，按钮显示加载，只有推荐项淡出淡入。
- segmented-slide.mjs：所有滑块（结果/文档库、中/EN、运行环境标签、动效设置）切换时都滑动，弹窗打开时滑块不自己滑入。
- search-flow.mjs [INT8|FP16]：一个问题只调一次引擎；屏幕正常只变一次（骨架屏 → 最终结果）；按钮显示"检索中"时不出现结果；刚刷新时先出的排序被最终排序原地重排。
- locale-switch.mjs：切换到英文后结果、文档库、原文中不残留中文界面文字。
- search-during-import.mjs [FP16|INT8] 文件…：导入进行中提问，首批结果与精排完成的时间。
- embed-parallel.mjs：一个与两个向量会话的吞吐对比（决定 INT8 是否开两路）。
- notebook-e2e.mjs：Jupyter 笔记本（.ipynb）的格式标签、导入、按正文 / 输出 / 中文提问检索，以及原文中的单元格、输出图片和命中定位；用到本机文件 机器学习-2026秋-实验五_PCA_课堂练习.ipynb。单元测试在 notebook.test.mjs。
- preview-images.mjs：预览中实际显示的图片数、Word 过高页与空白页（可传任意文件路径）。
- docx-pages.mjs / startup-timeline.mjs / make-pptx-image.mjs：Word 分页诊断、刷新后启动时间线、生成带图片的 PPT 样例。
- ux.mjs：真实 Worker 引擎下的导入、阶段、结果卡、原文定位、文档库、新建空间和 390px 布局流程，截图在 results/ux/。
- red-green.mjs：故意制造 DOCX 行号错误，再恢复后通过；不要和热更新浏览器验收同时运行。
- make-fixtures.py：生成现代格式样例。legacy.doc、encrypted.doc 由 Microsoft Word 真正保存，已带入 fixtures，无需复验时安装 Word。
- results/：最终通过记录以 browser.json 为准；早期失败日志与最终结果分开阅读。

执行 npm test、npm run test:browser、npm run test:ux、npm run test:e2e。后者默认使用 http://127.0.0.1:5173 的开发入口和本机 Edge。录屏工具可运行 npx playwright install ffmpeg，或设置 PLAYWRIGHT_BROWSERS_PATH=ai-tests/tools 使用本次下载的工具。

