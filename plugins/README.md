# 可复用插件与宿主接入

seeknote-sdk/ 已实现可嵌入其他网页项目的独立 ES Module 插件，提供导入、解析、真实本机 E5 编码、来源检索、文档与空间管理、自定义 Connector 及资源释放接口。不是空的接口占位文件夹。构建后包含模型和运行时，不依赖 SeekNote 原页面或原源码路径。

接口入口、契约、示例和本地 DOC 服务见 seeknote-sdk/README.md、API.md、index.d.ts、plugin.json。执行 node scripts/build-sdk.mjs 生成 output/SeekNote_接口插件（相对于主工作区）。所有 AI 测试统一在 project/ai-tests；独立交付也带同目录下与插件相关的可复验测试。

MCP/GPT Action 等特定外部宿主协议仍可在此基础上适配，本次交付是可直接嵌入网页的浏览器 SDK，不宣称已经实现这些额外协议。

外部宿主使用统一的上传入口。适配层传递文件名、字节和工作空间，由公共注册表自动分派到对应的解析器。用户只选文件，维护者通过清单启用已安装的 Connector。支持范围由当前注册的解析器决定，单个文件无法解析时返回该文件的失败状态。

网页加载的格式 Connector 位于 `extensions/`，通过 `public/extensions/extensions.json` 注册。当前开发优先级和验收范围见 [待完善事项](../docs/TODO.md)。
