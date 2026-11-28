# 可复用接口插件交付

本次新增 plugins/seeknote-sdk，构建入口 npm run build:plugin，独立交付文件夹为工作区 output/SeekNote_接口插件。给其他网页项目复制整个文件夹即可，不需读取原工程源码，也不要求 React。

浏览器入口 seeknote.js，类型声明 index.d.ts，元信息 plugin.json，接口说明 API.md，示例 example.html，本地 DOC 中间件 server/index.mjs。自带 start.cmd 使用 Node.js 22.12+ 直接启动，运行不需安装依赖、外网或 API Key。

公开方法：createSeekNote、supportedFormats、parse、importFiles、search、listDocuments、removeDocument、deleteSpace、registerConnector、dispose。批次逐文件反馈，不支持或损坏文件不影响其余文件；失败文件由宿主保留后重试。保留来源和真实分块进度，默认附带 INT8 E5。

独立验收站点只提供 /vendor/seeknote/ 插件目录，不提供原 SeekNote 的源码、模型根路径或扩展目录。8 个支持的文件成功，1 个损坏 DOC 明确失败；PDF 第 2 页、DOCX 表格第 2 行、真实 DOC、PPTX 第 3 张、XLSX A2:B2 均由真实 E5 命中。请求记录证明所有资源位于插件子目录，无外网请求。自定义 Connector、实例/空间/精度隔离、去重、删除和释放通过。

原宿主基线和新增接口合计 42 项 Node 测试通过；独立编译后插件的 6 项公开接口测试也通过。Node 单元测试固定向量只用于事务测试，真实模型证据来自独立浏览器。结果统一在 ai-tests/results/plugin/；插件交付另带其中的相关测试和结果。

读取和示例问题核对：ai-tests/results/plugin/external-host.json、external-host.png、demo.json、demo.png、standalone-unit.txt。

已解决迁移时两个实际问题：相对路径构建避免从网站根目录错误加载 chunks；本机资源预缓存使 Transformers.js 在禁用远程模型时仍能发现绝对 HTTP 路径下的分词器。插件保留完整运行资源，不能只复制一个 seeknote.js 而删掉其依赖文件夹。
