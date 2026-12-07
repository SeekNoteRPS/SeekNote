# 模型下载说明

以下本地目录相对于工程根目录 `./`。

| 用途 | 源模型 | ONNX 仓库 | 本地目录 |
| --- | --- | --- | --- |
| 嵌入 | Alibaba-NLP/gte-multilingual-base | onnx-community/gte-multilingual-base | `./model/gte-multilingual-base/` |
| 精排 | Alibaba-NLP/gte-multilingual-reranker-base | onnx-community/gte-multilingual-reranker-base | `./model/gte-multilingual-reranker-base/` |

只保留两档权重：`onnx/model_fp16.onnx`（WebGPU + shader-f16 时使用）和 `onnx/model_int8.onnx`（CPU / WASM）。每个模型另有 config.json、tokenizer.json、tokenizer_config.json、special_tokens_map.json。

在工程根目录运行下载命令。下载支持断点续传，并跳过完整文件。

```powershell
npm run models:download
```

也可以在启动开发服务或独立运行目录后，打开页面「本地处理引擎」窗口的「模型」页，按精度下载或移除权重。页面下载同样支持断点续传，可通过环境变量 `SEEKNOTE_MODEL_MIRROR` 或 `HF_ENDPOINT` 指定镜像地址。

ONNX 权重不进 Git（见 .gitignore），发行包由 `npm run release` 从本目录复制。插件可通过 SEEKNOTE_MODEL_DIR 复用本工程的两套 GTE INT8 权重，配置见 [插件 README](../plugins/README.md)。
