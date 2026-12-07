# 多语言模型下载说明

当前选型：Xenova/multilingual-e5-small。
源模型：intfloat/multilingual-e5-small
ONNX 仓库：https://huggingface.co/Xenova/multilingual-e5-small
固定版本：761b726

下载地址前缀：https://huggingface.co/Xenova/multilingual-e5-small/resolve/761b726/
在地址前缀后追加以下相对路径即可下载；可加 ?download=true。

放入 multilingual-e5-small/：
- config.json
- tokenizer.json
- tokenizer_config.json
- special_tokens_map.json
- sentencepiece.bpe.model
- quant_config.json
- README.md

放入 multilingual-e5-small/onnx/：
- onnx/model.onnx（FP32 基线，约 470 MB）
- onnx/model_fp16.onnx（FP16，约 235 MB）
- onnx/model_quantized.onnx（8 位量化，约 118 MB）

保留下载文件原名。无需下载整个仓库或其余量化版本。
当前仅创建目录，未下载权重，也未验证浏览器推理。
采用上游预转换/量化版本，后续应记录来源和配置，不应声称自行量化。
E5 检索输入应使用 query: 和 passage: 前缀（非英语同样使用这些前缀）；应用中统一添加。
后续需实测 WebGPU / WASM 兼容性、不同语言及跨语言检索效果。
旧 bge-small-zh-v1.5/ 目录如存在，不作为当前默认模型；已有文件保留。