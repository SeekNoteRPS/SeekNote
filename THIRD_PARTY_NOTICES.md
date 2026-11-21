# 第三方来源与声明

SeekNote 原始页面、模型和语料来自用户提供的 stepfun.zip。原始 README 另存于 docs/BASELINE.md。本次新增核心、扩展、测试和交付脚本以 MIT 提供；原有代码与第三方材料的权利不因本次整理而改变。对外开源前应由团队确认原始界面的授权。

| 组件 | 锁定版本或来源 | 许可 |
| --- | --- | --- |
| React / React DOM | 19.3.1 | MIT |
| Transformers.js | 4.3.2 | Apache-2.0 |
| ONNX Runtime Web | 1.31.0-dev.20260914-8d85527a0 | MIT |
| multilingual-e5-small | intfloat 模型，Xenova ONNX 转换 | 模型卡标记 MIT |
| Vue 中文文档样例 | 随原包 data/zh，来源详见 data/README.md | 保留 data/LICENSE-VUE.txt |
| MIRACL 语料 | 原包 data/，不作为运行必需 | 保留 data/LICENSE-MIRACL.txt |

模型来源：https://huggingface.co/intfloat/multilingual-e5-small ，ONNX 来源：https://huggingface.co/Xenova/multilingual-e5-small 。模型声明与权重摘要保留在 model/multilingual-e5-small/upstream-manifest.json。官方模型卡：https://huggingface.co/intfloat/multilingual-e5-small/raw/main/README.md 。

本次发行物只包含 INT8 权重，不包含 FP16 / FP32。所有已安装依赖可找到的原始许可文件复制到 THIRD_PARTY/，随发行物保留；不可删除其中的版权与许可声明。上述摘要不替代这些原文。
