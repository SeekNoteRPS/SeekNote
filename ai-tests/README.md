# AI 测试统一目录

本目录保存 AI 创建或迁移的测试、样例、截图、录屏和结果。

- core.test.mjs：格式、来源、事务、重试、删除和错误边界。固定向量仅用于事务单元测试。
- baseline-core.test.mjs / baseline-cache.test.mjs：从先前真实 Git 副本迁移，格式断言按新增内置格式更新。
- browser.mjs：Edge 三精度真实 E5、格式定位、混合批次、弹窗、桌面窄屏、主题、双语和录屏。
- ui.mjs：单独页面导入与检索诊断。
- red-green.mjs：故意制造 DOCX 行号错误，再恢复后通过；不要和热更新浏览器验收同时运行。
- real-documents.mjs：本机真实课件/工作簿解析、E5 入库与检索；依赖所列用户文件路径，不是 CI 必需项。
- make-fixtures.py：生成现代格式样例。legacy.doc、encrypted.doc 由 Microsoft Word 真正保存，已带入 fixtures，无需复验时安装 Word。
- results/：最终通过记录以 browser.json 为准；早期失败日志与最终结果分开阅读。

执行 npm test、npm run test:browser。后者默认使用 http://127.0.0.1:5173 的开发入口和本机 Edge。录屏工具可运行 npx playwright install ffmpeg，或设置 PLAYWRIGHT_BROWSERS_PATH=ai-tests/tools 使用本次下载的工具。

restore-baseline.mjs 是引用本工作区历史副本的一次性迁移脚本，接收者无需再次运行，直接执行已迁移的测试即可。
