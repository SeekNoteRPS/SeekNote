# SeekNote 测试

| 目录 | 验证内容 | 从工程根目录执行 |
| --- | --- | --- |
| `./tests/app/` | 网页解析与来源、失败处理、导入队列、SQLite 检索与模型路由 | `npm test` |
| `./tests/plugin/` | MCP 解析与入库、任务恢复、文档管理、HTTP 校验和 Markdown 扩展的启用与隔离 | `npm --prefix plugins test` |

先在工程根目录运行 `npm ci`，再运行 `npm --prefix plugins ci` 安装独立插件的依赖。CI 运行两组默认测试。各组的 `fixtures/` 存放其样例。

- 网页真实模型测试。启动开发服务并准备 GTE 权重，运行 `npm run test:e2e`。默认使用本机 Edge 和 INT8，额外传入 `FP16` 可切换精度。
- 插件真实模型测试。设置 `SEEKNOTE_MODEL_DIR` 后，从工程根目录运行 `npm --prefix plugins run test:model`、`npm --prefix plugins run test:mcp` 或 `npm --prefix plugins run test:http`。
- 故障复现。在临时工程副本中运行 `node tests/app/red-green.mjs`。它会短暂改变 DOCX 行号，断言测试失败，恢复文件并确认通过。

网页测试生成的截图和日志位于 `./tests/app/results/`。
