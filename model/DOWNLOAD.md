# 模型下载说明

当前选型（2026 年改造后）：

| 用途 | 源模型 | ONNX 仓库 | 本地目录 |
| --- | --- | --- | --- |
| 嵌入 | Alibaba-NLP/gte-multilingual-base | onnx-community/gte-multilingual-base | model/gte-multilingual-base |
| 精排 | Alibaba-NLP/gte-multilingual-reranker-base | onnx-community/gte-multilingual-reranker-base | model/gte-multilingual-reranker-base |

只保留两档权重：`onnx/model_fp16.onnx`（WebGPU + shader-f16 时使用）和 `onnx/model_int8.onnx`（CPU / WASM）。每个模型另有 config.json、tokenizer.json、tokenizer_config.json、special_tokens_map.json。

下载（可断点续传，已完整的文件会跳过）：

```powershell
npm run models:download
```

ONNX 权重不进 Git（见 .gitignore），发行包由 `npm run release` 从本目录复制。插件可通过 SEEKNOTE_MODEL_DIR 复用本工程的两套 GTE INT8 权重，配置见 [插件 README](../plugins/README.md)。
