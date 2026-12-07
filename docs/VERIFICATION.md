# 验证记录 2026-11-28

## 环境与范围

Windows 本机，Node.js 24.18.0、npm 11.16.0、Microsoft Edge。所有测试文件统一在 ai-tests。测试不把固定向量结果作为模型推理证据。

## 已通过

- npm run check：JS 语法、双语键及参数、独立 Markdown 制品一致性。
- npm test：36 个测试全部通过；包括恢复的缓存、核心、建议词和计时日志基线测试。
- 浏览器真实 E5：INT8、FP16、FP32，五类文档各档检索一次，共 15 个格式/精度来源核对。
- PDF 第 2 页 ORBIT-729；DOCX 表 1 第 2 行 73921；DOC 唯一句 LEGACY-592；PPTX 第 3 张 NEPTUNE-843；XLSX Archive Metrics!A2:B2 的 48271。
- 扫描、混合扫描 PDF 提示 OCR 不可用；加密和损坏文件失败不入库。
- 混合批次中正常文件可检索，坏文件留在队列，错误说明可以重试。
- 多块真实编码有中间计数；整体成功前 saved=0，完成后 saved=全部片段。
- 空间/精度隔离、删除后不复活、失败后重试不重复计数，独立 Markdown 开关和损坏扩展隔离。
- 原文按钮、Esc、遮罩关闭；退场期间内容保留，关闭后焦点返回。
- 桌面 1440px、手机 390px，中英文、深浅色、默认与减少动态效果，无横向溢出；截图等待主题过渡结束。
- 红绿流程：故意把 DOCX 行号加一，红色失败；恢复后绿色通过，见 red.txt 和 green.txt。

## 证据入口

- ai-tests/results/browser.json：三精度逐项来源、分数、中间进度和弹窗验证。
- ai-tests/results/inference.json：真实模型部分的独立保存记录。
- ai-tests/results/real-documents.json：真实课程 PDF、作业 DOCX、工作簿和课件 PPTX 的解析/入库/检索。
- ai-tests/results/unit-green.txt、red.txt、green.txt：单元测试与故障引入记录。
- ai-tests/results/*.png、*.webm：页面截图与实际运行录屏。早期失败诊断记录不等同于最终结果。

## 尚未提供的外部证据

没有推送项目和触发远程 GitLab 流水线，只有 CI 配置和本地等价检查；没有真人互审、真实成员贡献与界面授权证明。见 HUMAN_HANDOFF.md。OCR、外部宿主、旧版 PPT/XLS 按 TODO 暂缓。

## 实际制品和页面补充复验

独立发行目录在 127.0.0.1:5174 启动，不依赖开发源码或 node_modules。七种支持格式同批导入，损坏 DOC 保留队列，五类 Office/PDF 唯一内容均可检索。开发页面 INT8→FP16→INT8 的文档数 7→0→7；切换至新空间为 0，切回原空间恢复 7。记录见 release-ui-log.txt、ui-isolation-log.txt。

真实文件：Spring AOP PDF 42 页段、作业 DOCX 109 段、工作簿 50 行段、4.9 MB 第六章 PPTX 98 张，全部经过 INT8 E5 完整入库并完成检索；记录在 real-documents.json。
