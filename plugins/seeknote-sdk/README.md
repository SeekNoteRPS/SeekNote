# SeekNote 独立接口插件

把整个文件夹复制到另一个网页项目，即可使用文档解析、本机 E5 向量化、知识空间与原文检索。不依赖 SeekNote 原页面、React 或原项目的 src 路径。包含预构建 ES 模块、类型声明、真实 INT8 模型、WASM、PDF Worker、独立示例、DOC 本地服务与许可证。

## 直接试用

要求 Node.js 22.12+，解压后双击 start.cmd，打开 http://127.0.0.1:5180/。不需要 npm install，不需要 API Key，运行时不访问外网。不要双击 HTML 使用 file:// 打开；模型和 Worker 需要 HTTP 同源加载。

## 接到其他项目

例如把文件夹放在网站 /vendor/seeknote/ 下：

```html
<script type="module">
import { createSeekNote } from '/vendor/seeknote/seeknote.js';
const knowledge = createSeekNote();

// 使用文件选择器取得 FileList，也支持原始字节对象。
const results = await knowledge.importFiles({
  spaceId: 'course-1',
  files: [{ fileName: '规则.txt', bytes: new TextEncoder().encode('借阅期限为三十天。') }],
  onProgress: event => console.log(event),
});
const hits = await knowledge.search({ spaceId: 'course-1', query: '借书多久归还？' });
console.log(results, hits);
</script>
```

默认模型、运行时和 DOC 接口相对于插件模块目录定位，支持放在子目录。宿主不要把模型、Worker、chunks 或 runtime 删除。若需要自定义位置，传 modelBaseURL、wasmBaseURL、docEndpoint；这些地址必须由宿主实际提供。详细方法和错误码见 API.md。

## DOC 接口接入

TXT、Markdown、PDF、DOCX、PPTX、XLSX 在浏览器解析。旧版 DOC 需要本机 Node 解析服务。自带启动器已提供；接入已有 Node/Express 服务时：

```js
import { createDocMiddleware } from './vendor/seeknote/server/index.mjs';
app.use(createDocMiddleware({ path: '/vendor/seeknote/api/parse-doc' }));
```

浏览器接口默认正好请求该插件目录下的 api/parse-doc。纯静态服务器若未接此端点，DOC 明确返回 doc_service_unavailable，其他格式不受影响。也可传入 docParser 回调对接宿主自己的本地解析器。

## 可复用性与边界

- 每个实例独立保存索引；每个空间、精度分别隔离。索引仅在内存，刷新或 dispose 后清空，不宣称磁盘持久化。
- 默认随包 INT8，真实 multilingual-e5-small，384 维。API 保留 FP16/FP32 选项；使用前需要自行把对应 model_fp16.onnx/model.onnx 放进 models/multilingual-e5-small/onnx/。不附带时会明确报加载失败。
- 同名同字节导入幂等；同名不同内容为不同文档。批次逐文件返回，失败不会撤销已成功文件；原文件由宿主持有，重试再次传入即可。
- PDF 按物理页，DOCX 按章节/段落/表格行，DOC 按提取段落，PPTX 按幻灯片，XLSX 按工作表与单元格范围保留来源。
- 扫描 PDF 无 OCR，明确拒绝；图片中的文字、旧版 PPT/XLS、复杂图形和 Word 物理分页不承诺。公式只读取已保存值，缺失缓存明确标注。
- TXT/Markdown 最大 2 MiB，PDF/Office 最大 20 MiB；Office 解压和 PDF 页数仍有保护限制。
- 实例内部串行执行导入和查询，避免处理过程中释放正在使用的模型。dispose 会等待已接收操作结束，不提供取消承诺。
- 自定义 Connector 是宿主信任的代码，使用 registerConnector 接入，不修改插件内部源码。

## 文件入口

seeknote.js 是浏览器调用入口，index.d.ts 是 TypeScript 契约，plugin.json 是插件描述，server/index.mjs 是 DOC 中间件入口，example.html 是无框架示例。src/ 是可编辑源码，build.mjs 用于重新打包。

预构建版本无需依赖安装。需要改源码重建时执行 npm install 和 npm run build；输出在 dist，保留现有 models、runtime、PDF Worker 与 server 资源，再替换构建产物。第三方许可在 THIRD_PARTY/ 和模型目录。

## 验收

已在另一个只提供 /vendor/seeknote/ 插件目录的网页中完成真实 E5 检索，原 SeekNote 的 /src/、/models/ 和其他根路径不提供服务。TXT、Markdown、PDF、DOC/DOCX、PPTX、XLSX 均通过，来源能定位到页码、表格行、幻灯片或单元格。

交付文件夹内执行 npm test 可直接跑 6 项编译后公开接口测试，无需安装依赖。需要复跑 Edge 外部宿主测试时，先 npm install 安装开发工具，再分别运行 npm run test:host 与 npm run test:browser。验证记录在 ai-tests/results/，接口单元测试中的固定向量只验证事务逻辑，真实推理另由浏览器用实际权重验证。
