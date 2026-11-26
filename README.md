# SeekNote 本地知识库

课程项目：导入本机 TXT / Markdown，用真实 E5 模型编码，在当前知识空间中检索可回查的原文。

## 用户 场景与范围

面向整理课程与技术资料的学生。操作路径为：选择知识空间 → 添加文件或粘贴文本 → 点击处理 → 输入问题 → 查看前三个相似片段、文件名、章节与原文。

现有界面与资源来自用户提供的 stepfun.zip，本次保留其布局、空间、主题、模型缓存、语言和计时日志，新增 `src/core/` 核心、独立 Markdown 扩展、实际页面处理/检索、失败重试、测试、CI 配置和发行入口。原始说明见 [docs/BASELINE.md](docs/BASELINE.md)。SortAI 是参考项目，用户给出的地址为 https://csgitlab.whu.edu.cn/sortai/sortai ，本环境未能访问；没有复制或声称检查其远程源码。交接说明作为流程参考。

本课程代码尚未托管，以 ZIP 内 Git 历史为准。导入和新增提交由 AI 辅助整理，不能当作成员各自的贡献或真人审查。

已实现 INT8 / WASM 本机推理、384维归一化向量、空间隔离、原子写入、内容去重、余弦排序与来源回读。没有实现 seekdb、生成式问答、WebGPU、多精度对比、账号或云端存储。文档与索引刷新后清空，模型缓存和空间名称可留在本机。单文件限2 MB，问题限1000字符；相似度不是答案置信度，不保证所有问题命中第一名。

## 快速开始

实测环境：Windows 11、Node.js 24.18.0、npm 11.16.0、本机 Microsoft Edge。兼容入口要求 Node.js 22.12+；其他设备需自行确认 WASM 与 Cache Storage 支持。

在包含 package-lock.json 的 `project` 根目录执行：

```powershell
npm.cmd ci
npm.cmd test
npm.cmd run dev -- --port 5173 --strictPort
```

浏览器打开 http://127.0.0.1:5173/ 。安装依赖需要网络，运行推理不需要外网。`predev` 会复制本地 ONNX Runtime 文件并打包独立扩展。`model/multilingual-e5-small/` 必须有附带的 tokenizer、config 和 `onnx/model_quantized.onnx`。不使用 API Key 或私人账号。

发行物无需 npm 安装：进入并列 `release/` 内的发行目录执行 `node scripts/serve.mjs`。完整命令与摘要见仓库外 `release/RELEASE.md`。不要通过双击 index.html 运行。

### 可核对的演示

1. 新建一个知识空间，关闭“启用 Markdown 扩展”。导入 `examples/` 的四个 TXT，点击处理。完成后文档库计数为4。
2. 搜索“借书多久要还？”，实测 `借阅规则.txt` 排第1，显示“借阅期限为三十天。”。
3. 开启 Markdown，导入 `examples/04-vue-computed.md`。搜索“计算属性为什么不必每次重新执行？”，前三结果包含“计算属性缓存 vs 方法”章节及“基于其响应式依赖被缓存”。实测该目标排第2，不宣称固定排第1。
4. 点击该结果的“查看原文”，核对来源。创建另一空间后搜索，不应出现前一空间的文档。
5. 空白 TXT、仅标题 MD 显示无正文；模拟资源不可用后，失败文件留在队列。恢复资源并重试，不应新增重复计数。

## 核心与独立扩展

设计见 [docs/DESIGN.docx](docs/DESIGN.docx)，便于代码浏览的版本见 [docs/DESIGN.md](docs/DESIGN.md)。核心通过 Connector v1 调用格式提取器，统一负责分块、编码与检索。TXT 内置，Markdown 位于 `extensions/markdown/`，不导入宿主内部模块。

在项目根目录打包扩展：

```powershell
npm.cmd run build:extension
```

或在独立 `extensions/markdown/` 目录执行 `npm.cmd run build`。输入 `index.js`，输出 `public/extensions/markdown/index.js`。该步骤只需 Node/npm，不需要安装宿主依赖。契约声明 `id`、`apiVersion:1`、`extensions`、`async extract({fileName,bytes})`，输出 `{sections:[{sectionPath,text}]}`。

注册位置是 `public/extensions/extensions.json`。设置 enabled 为 false 并刷新即禁用；复制新的本地 ES 模块、登记清单并刷新即可接入。页面开关只影响当前会话；禁用不清除已经导入的记录，做启停对照时使用新空间。开发版不改核心，发行物需重新构建或同步清单与扩展。当前只兼容 v1，不提供热加载或不可信插件沙箱。

核验核心不变的方法：接入前保存 `git diff -- src/core` 与核心文件摘要；只运行独立构建、修改清单或启停后，再核对核心源码摘要。`npm test` 直接对禁用/启用两份注册表测试，调用相同核心并断言 TXT 和新 Markdown 能力；`npm run check` 还验证扩展源码与打包文件逐字相同。

加载失败、版本或后缀冲突时，只禁用故障扩展，TXT 可继续运行。解析错误有稳定 code，详情见设计文档。Markdown 支持 ATX 标题、锚点清理和围栏代码识别，不是完整 CommonMark 实现。

## 测试与基础检查

下列命令均在项目根目录执行：

```powershell
npm.cmd run check
npm.cmd test
node scripts/red-green.mjs
npm.cmd run build
npm.cmd run test:e2e
```

浏览器测试前需保持开发服务运行。本机 Windows 配置优先使用已安装的 Edge；其他系统先执行 `npx playwright install chromium`。可用环境变量 SEEKNOTE_URL 指向发行服务；端口变更时也同步该地址。

26项单元与契约测试覆盖正常导入、准确原文与章节、固定向量排序、零重叠与末块覆盖、token边界、空正文、错误编码、超大文件、半途模型异常、重试去重、跨空间与删除中任务、插件失败隔离。原有12项测试保留。

6项浏览器测试另行运行真实本地模型，验证 TXT 排名、Markdown 目标在前三且可回查、扩展启停、空间隔离、模型失败重试、空正文、手机布局和英文界面，并断言核心验收流程没有外部 HTTP 请求。固定向量单测不作为真实模型检索效果的证据。

`red-green.mjs` 在临时副本中把 Markdown 的 sectionPath 故意清空，断言失败后恢复再验证通过；不会修改工作源码。基础检查为 JS 语法静态检查、中英文键及参数一致性、扩展打包一致性；生产构建另外检查 JSX。

CI 配置：`.gitlab-ci.yml`，默认安装、静态检查、测试和构建。**线上 CI 尚未执行，无成功链接或编号。** 本地通过不等于线上 CI 通过。

## 协作与贡献入口

提出问题时说明复现步骤、输入文件与预期结果，不上传私人资料或密钥。改动从功能分支提交 MR；由实际未编写该改动的组员核对接口、失败处理和测试，再由团队确定的维护者合并。接口不兼容变更需升级契约并更新示例。

实际团队成员与审查记录按用户要求最后补充，不虚构真人 Review。目前没有可引用的成员 MR 或本地分支审查记录。最终补充作者、被审查完整 SHA、具体意见、处理与更新 SHA、审查人和复核结论。

## 成员贡献与 AI 核验

组号：______。

| 姓名 学号 | 本人实质改动与 Commit/MR | 审查他人的改动与结果 | 关键决策与 AI 核验 |
| --- | --- | --- | --- |
| ______ | ______ | ______ | ______ |
| ______ | ______ | ______ | ______ |
| ______ | ______ | ______ | ______ |

AI 工作范围：从提供的前端起点实现本地核心、独立扩展与测试，并准备文档和发行脚本；关键建议为限定 INT8/WASM、保持原子提交与来源信息，通过真实浏览器用例和红绿测试核验。该记录描述 AI 实际工作，不能替代每名成员的代码贡献与审查责任。

## 许可与已知限制

新增代码采用 MIT，便于课程协作和再利用。原始界面由用户提供，原包未附独立许可，团队公开发布前需确认其授权；第三方程序、模型、语料维持各自许可。见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) 和 `THIRD_PARTY/` 中的原始声明。Vue 与 MIRACL 语料声明予以保留。

推理可能占用页面线程；没有取消运行中的推理、全局文档容量限制、完整 Markdown 语义或持久化索引。相似主题的语义得分可能接近，本版本未建立完整检索评测集，不宣称 Recall@K。浏览器缓存可被系统回收，届时从本机资源重新读取。发布记录明确区分技术验收和待补充的组号、成员、真人 Review 与远程 CI。

## 2026年11月26日本地验收补充

处理进度按真实片段数更新，全部编码成功后才显示已保存；Markdown 清单禁用时开关同步禁用；处理期间切换空间保留原目标空间，同名文件在不同空间独立检索，重复导入不重复计数。浏览器测试新增清单禁用、版本不兼容和处理中切换空间场景。

远程 CI 成功链接：______。真人交叉审查记录：______。原始界面对外开源授权确认：______。
