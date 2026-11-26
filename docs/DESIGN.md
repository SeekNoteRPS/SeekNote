# SeekNote 系统设计文档

版本0.1.0。组号 ______  成员 __________________。


## 1 项目概述与需求

SeekNote 面向整理课程笔记与技术资料的学生。用户进入知识空间，导入本机 TXT 或 Markdown，点击处理，再用自然语言提问，获得可回到来源核对的文档片段。原有页面来自用户提供的 stepfun.zip，本次在该界面上接通真实的本地推理、检索和扩展流程。


### 核心场景与完成条件

以借阅规则为例：输入“借阅期限为三十天。”与三份无关短文，导入后应有四份可搜索文档；问题“借书多久要还？”应优先命中借阅规则，结果保留原句与文件名。浏览器实测该目标排第一。Markdown 演示导入 04-vue-computed.md，指定缓存问题的目标章节进入前三，实测排第二。


### 范围与约束

核心基础能力为 UTF-8 TXT 接入、token 长度约束下的分块、E5 文档与问题编码、当前空间向量排序以及来源展示。独立 Markdown 扩展增加按标题层级提取章节的能力。接入扩展只需要独立模块与注册配置，核心不包含 Markdown 格式分支。

本次运行组合限定为 INT8 / WASM，不承诺 WebGPU 或其他精度。未接入 seekdb、生成式问答、用户登录和云端存储。文档与索引只存在当前页面内存，刷新后清空；空间名称、模型缓存与计时日志各自保存于本机。


### 输入和输出边界

单个文件上限 2 MB。文档必须有正文，空白 TXT 和仅有标题的 Markdown 返回明确错误。问题不能为空且不超过 1000 字符。检索始终返回当前空间内最多三个相似片段，分数为余弦相似度，不表示答案置信度；无资料时提示导入，系统不生成结论。


## 2 总体架构

![设计图](assets/architecture.png)

页面层保留知识空间、搜索、导入流程、引擎弹窗和结果面板。useKnowledge 负责注册表加载、任务状态与调度，把 UI 行为转为核心调用。核心目录 src/core/ 包含契约校验、注册、分块、索引和推理适配。扩展位于 extensions/markdown/，输出浏览器 ES 模块到 public/extensions/markdown/。


### 依赖方向

UI 依赖调度层，调度层依赖核心。核心只依赖 Connector v1 的对象结构，不导入 Markdown 源文件。Markdown 模块无宿主内部导入，依靠 Uint8Array 与标准 TextDecoder 工作。推理适配器将 Transformers.js 封装为 countTokens 与 encode，索引和排序可注入固定向量编码器进行确定性测试。

本机 HTTP 服务仅提供静态文件。开发入口为 Vite；发行入口为无第三方依赖的 Node HTTP 服务。模型、分词器、WASM 与扩展在同源本机路径加载，关闭远程模型获取，浏览器测试断言无外部 HTTP 请求。


## 3 模块职责与关键接口

| 模块与代码位置 | 职责与接口 |

| --- | --- |

| src/core/contracts.js | KnowledgeError、UTF-8 解码、Connector 与 sections 校验 |

| src/core/registry.js | register、extensions、extract；隔离扩展加载失败 |

| src/core/chunking.js | chunkText(text, options)；返回 text/start/end |

| src/core/embedding.js | getEmbedder()；复用本地 INT8/WASM 会话 |

| src/core/knowledge.js | KnowledgeStore、indexFile、queryKnowledge |

| src/hooks/useKnowledge.js | 按空间调度，记录每个文件状态和真实计时 |

| src/features/results/ | 命中列表、文档库、来源原文弹窗 |


### 业务函数约定

indexFile 接收 file、spaceId、registry、embedder、store，以及可选的 onStage 与 measure。读取成功后提取章节，对每块编码，再提交完整 document。返回包含 id、fileName、spaceId、chunks 的文档记录；失败抛出带 code 的错误，提交前不改变索引。

queryKnowledge 接收 text、spaceId、store、embedder，返回命中数组。每项包含 chunkId、documentId、fileName、sectionPath、text 和 score。KnowledgeStore.search 只遍历给定 spaceId，按归一化向量点积降序排列，得分相同时按 chunkId 确定顺序。

useKnowledge 在批处理启动时捕获空间标识与文件快照。删除空间设置 tombstone，阻止未完成任务把文档写回已经删除的空间。搜索请求带版本号，空间切换或新查询会使旧结果失效。


## 4 扩展机制与接口设计

Connector v1 是默认导出的 ES 模块对象。字段 id 为唯一小写标识，apiVersion 必须为 1，extensions 为后缀数组，extract 为异步函数。扩展输入为 {fileName: string, bytes: Uint8Array}；成功输出为 {sections: [{sectionPath: string[], text: string}]}。TXT 的 sectionPath 为空数组。

```js
export default {
  id: "markdown", apiVersion: 1,
  extensions: [".md", ".markdown"],
  async extract({ fileName, bytes }) {
    return { sections: [
      { sectionPath: ["实验", "方法"], text: "每组20人。" }
    ] };
  }
};
```


### 构建 注册与启停

在项目根目录执行 npm run build:extension；也可进入 extensions/markdown 执行 npm run build。扩展构建不需要宿主源码，只复制独立 ES 模块。清单 public/extensions/extensions.json 指定 id、apiVersion、enabled、entry。入口限同源 /extensions/ 下路径。复制模块、登记清单并刷新即可接入；发行版本需重新构建或同步模块与清单。页面复选框可在当前会话启停 Markdown，TXT 始终保留。

注册时拒绝版本不兼容、重复 id、后缀冲突和结构不完整的扩展。加载失败只将该扩展记为不可用，不阻止 TXT。提取错误统一为 unsupported_type、empty_document、parse_failed；意外异常映射为 parse_failed。核心和扩展的版本兼容范围当前仅 v1。

Markdown 按 ATX 标题分节，保留有序标题路径，去掉标题锚点与 HTML 标记；代码围栏内的 # 不作为标题。暂不支持 Setext 标题或完整 CommonMark 语义。测试从独立扩展文件导入，断言真实章节与正文，并验证禁用、加载失败及冲突时 TXT 仍可用。


## 5 关键业务流程

![设计图](assets/flow.png)

文件加入队列不会立即上传或解析。点击处理后按注册表选择 Connector，读取 bytes 并验证正文；首次使用时加载模型与分词器，随后每个文件复用同一模型实例。原文保存在片段 text，不把 E5 前缀显示给用户。

文档编码输入使用 passage: 前缀，并可带章节路径；问题使用 query: 前缀。分块以原字符边界截取，最多 800 字符，并用真实 tokenizer 验证含前缀的总 token 不超过 480，留出相对 512 位置上限的余量。编码调用带掩码均值池化及归一化，再核验 384 维、有限值和非零范数。

某文档所有片段成功后一次性写入索引并移出队列。若读取、解析、模型加载或向量化失败，文件留在队列，显示错误后允许重试。相同文件名与内容以 SHA-256 得到稳定标识，重试替换同一条文档，不累计重复计数。

查询完成后按 chunkId 对应的记录展示原文、文件名与章节。没有物理页码，因此不生成页码。点击查看原文打开文本弹窗；正文始终以 React 文本节点呈现，不执行文档 HTML。


## 6 数据模型与配置

| 记录 | 关键字段与生命周期 |

| --- | --- |

| Document | id、spaceId、fileName、addedAt、chunks、candidates；当前页面内存 |

| Chunk | documentId、chunkId、spaceId、fileName、sectionPath、text、start、end、embedding |

| Embedding | 384 维归一化 number 数组；仅参与本机相似度计算 |

| Connector 清单 | id、apiVersion、enabled、entry；本机静态 JSON |

| 模型缓存 | Cache Storage seeknote-models-v1；共享分词器与 INT8 权重 |

| 本机偏好与日志 | localStorage 保存空间名、语言、外观及最近 500 条计时 |


### 路径与资源

开发服务将 model/ 映射到 /models/，public/runtime/ 映射到 /runtime/，public/extensions/ 映射到 /extensions/。prepare 脚本从锁定的 onnxruntime-web 安装包复制本地 WASM 与加载模块，不依赖 CDN。发行目录含上述实际运行资源，不需要 npm install。

所用 multilingual-e5-small 的 INT8 权重大小为 118308185 字节，SHA-256 为 f80102d3f2a1229f387d3c81909990d8945513e347b0eab049f7de3c6f98c193，与附带 upstream-manifest.json 一致。分词器和模型配置与权重同源。


### 安全与资源边界

没有 API Key、账号或远程数据库配置。发行 HTTP 服务只绑定 127.0.0.1，校验静态路径位于发行根目录，并对缺失模型返回真实 404。扩展是受信任的本地代码，不是沙箱，不能安装不可信模块。模型缓存可能被浏览器回收，文档大小限制降低单次处理的内存压力；当前版本未限制整个会话的文档总量。


## 7 测试与质量验证

自动单元与契约测试执行 npm test，包含 12 项既有测试及 14 项本次核心测试，共 26 项。正常场景断言 TXT/Markdown 原文、章节、来源和固定向量排序；失败场景覆盖空正文、错误 UTF-8、超大文件、模型中途抛错、无效向量与查询长度；扩展场景覆盖启停、版本冲突、缺失模块和解析异常。

| 验证入口 | 断言内容 |

| --- | --- |

| npm test | 零重叠还原、末块覆盖、token 长度、原子提交、去重、空间隔离及扩展契约 |

| npm run check | JS 语法静态检查、两种语言键与参数一致、扩展产物与源码一致 |

| npm run test:e2e | 真实浏览器 E5 排序、Markdown 来源、失败重试、空正文、手机与英文界面 |

| node scripts/red-green.mjs | 临时副本清空 sectionPath 必须失败；恢复后必须通过 |

| npm run build | 生产 JSX 与资源构建；构建结果不等同于浏览器推理验证 |

浏览器验收在 Node 24.18.0 与本机 Edge 下运行。TXT 借阅样例排第一，Markdown 缓存小节排第二。单元测试中的 fake 编码器仅用于确定性排序与失败注入；真实模型测试另行调用本地权重，不把固定向量断言冒充推理效果。检索没有完整相关性标注集，因此未声称 Recall@5 或 nDCG。

GitLab CI 配置默认执行 npm ci、静态检查、单元测试和构建。目前未连接可访问的远程仓库，也没有真实线上 CI 成功记录；本地测试通过不能代替该记录。成员贡献与真人交叉审查同样留待团队据实补充。


## 8 设计取舍 局限与后续计划


### 内存索引与数据库

选择内存索引，使验收无需数据库服务、私人账号或外网。代价是刷新后必须重新导入，向量排序为线性遍历，适合课程小语料。替代方案是 IndexedDB 持久化或 seekdb；本次未实现，不在界面中宣称数据库已连接。


### 固定推理组合与多后端

选择 INT8/WASM，减少权重体积与设备兼容分支。真实测试以该组合作为验收路径；其他精度与 WebGPU 不出现在课程运行承诺中。WASM 单线程可能短时占用页面线程，后续可迁移到 Worker，并加入任务取消和运行超时。


### 动态模块与宿主边界

独立 ES 模块与清单支持不修改核心源码的扩展接入；代价是扩展与宿主同权、必须信任本地模块。当前只支持契约 v1，升级不兼容接口时应升版本、修订文档并重新运行契约测试，不静默接受旧模块。


### 语义排序的可解释边界

本次用单一余弦相似度排序，展示原文与出处便于用户核对。相近主题可能排序接近，目标段落未必总在第一。尚未加入关键词融合、重排器或问答生成，不能保证跨语料的准确率。后续应先建立带标注的小查询集，再比较检索策略。


### 交付与协作状态

已保留 ZIP 原始代码导入与本次改动的 Git 历史，AI 生成的提交不冒充成员个人贡献。组号、成员、实际审查人与远程 CI 待团队最后补充。发行包在新目录解压后需要重复核心场景与摘要核验；发布记录位于仓库外 release/RELEASE.md，以最终实测结果与完整 SHA 为准。
