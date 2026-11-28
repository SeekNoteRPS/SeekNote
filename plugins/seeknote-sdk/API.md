# 接口说明

## 创建实例

createSeekNote(options?) 返回插件实例。默认 precision 为 INT8，模型与运行时路径从插件所在文件夹解析。支持 assetBaseURL、modelBaseURL、wasmBaseURL、docEndpoint、docParser、onProgress。可选 embedder 供宿主自供 384 维编码器或单元测试，默认实现始终是真实本机 E5。

## 方法

| 方法 | 输入 | 返回 |
| --- | --- | --- |
| supportedFormats() | 无 | 当前扩展名数组 |
| parse(file) | File 或 {fileName,bytes} | Promise，返回章节与来源，不运行向量模型 |
| importFiles({files,spaceId,precision,onProgress}) | 可迭代文件列表，spaceId 默认 default | Promise，逐文件 ImportResult[] |
| search({query,spaceId,precision,limit}) | 问题最多 1000 字符；limit 默认 3，范围 1–100 | Promise，带来源、文本、score 的 SearchHit[] |
| listDocuments({spaceId,precision}?) | 默认空间/默认精度 | 文件元数据，不暴露向量 |
| removeDocument({documentId,spaceId,precision}) | 文档 ID | 删除指定精度的文档 |
| deleteSpace(spaceId) | 空间标识 | 同步清理所有精度，拒绝旧任务重建；再次使用需换新 ID |
| registerConnector(connector) | Connector v1 | 返回实例；冲突或不合法时报错 |
| dispose() | 无 | 等待已有任务结束，释放本实例模型与索引；后续操作报错 |

所有成功检索结果包含 fileName、documentId、chunkId、spaceId、sectionPath、source、text、start、end、score。start/end 是提取片段内 Unicode 码点偏移，不冒充原二进制文件字节偏移；页码等以 source 为准。结果不暴露 embedding。

## 批次结果

成功结果包含 ok:true、documentId、fileName、spaceId、precision、chunks、addedAt、warnings。失败结果包含 ok:false、fileName、spaceId、precision、jobId、error:{code,message}。单文件失败后继续处理其他文件，不会提交半篇内容。顶层输入配置错误会直接抛错，不伪装成成功批次。

## 进度事件

文件事件携带 jobId、fileName、spaceId、precision、fileIndex、fileCount。阶段为 read、parse、model、embed、write、refresh、done 或 error。编码时有 chunks、processed、saved；整篇提交前 saved 为 0。模型事件另外带 resource、modelEvent，只有底层返回明确字节数时才有 loaded/total。没有总量时宿主应显示不确定进度。监听器异常不会把已提交文件变成失败。

## 来源

- PDF：{kind:'pdf',page:2}。
- DOCX：{kind:'docx',paragraph:3} 或 {kind:'docx',table:1,row:2}，章节另在 sectionPath。
- DOC：{kind:'doc',paragraph:2}，这是提取正文的段落位置。
- PPTX：{kind:'pptx',slide:3}。
- XLSX：{kind:'xlsx',sheet:'Archive Metrics',range:'A2:B2',row:2}。
- 可选 warning 标注 PDF 文字层限制或缺失公式缓存。

## 自定义解析器

```js
knowledge.registerConnector({
  id: 'my-notes', apiVersion: 1, extensions: ['.note'],
  async extract({ fileName, bytes }) {
    return { sections: [{ sectionPath: [fileName], text: new TextDecoder().decode(bytes) }] };
  },
});
```

不需要修改插件核心。id 和扩展名重复会抛 connector_conflict；其他原有解析器保持可用。

## 错误码

unsupported_type、empty_document、parse_failed、encrypted_document、ocr_required、file_too_large、doc_service_unavailable、model_failed、invalid_embedding、token_limit、space_deleted、empty_query、query_too_long、invalid_input、invalid_space、invalid_precision、plugin_disposed、connector_conflict、invalid_connector。error.message 可作为详细诊断，不应渲染成 HTML。

## DOC 服务

server/index.mjs 导出 createDocMiddleware({path?}) 与 parseDoc(Buffer)。中间件处理 POST 原始二进制字节，成功返回 {sections}，失败返回 HTTP 4xx 和 {code,message}。本机示例按同源请求限制服务，生产 HTTPS 反向代理接入时请在自己的服务层明确配置来源策略，或使用 docParser 回调。此插件不提供鉴权和公网多租户服务。
