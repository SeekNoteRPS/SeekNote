# 中英日语料

- `zh/`：中文，10 篇合并 TXT 和 10 篇 Vue Markdown，共 20 篇。
- `en/`：英文，10 篇合并 TXT 和 10 篇 Vue Markdown，共 20 篇。
- `jp/`：日文，10 篇合并 TXT 和 10 篇 Vue Markdown，共 20 篇。

共 60 篇语料：30 篇 UTF-8 TXT 和 30 篇 Vue Markdown。每个语言目录统一连续编号 01–20：01–10 为 Markdown，11–20 为 TXT；三语对应的 Vue 章节使用同一编号。TXT 中保留 431 个真实百科段落（中文 213、英文 56、日文 162）。每种语言的 TXT 按字符长度排序后，在包含最短和最长文件的 10 个等间隔位置取样，再按原合集顺序编号；文件长度仅用于覆盖不同导入规模，不代表检索难度。正文和标题来自网络，没有生成、翻译或改写。演示时可选择同一语言的 3–5 个 `11-wiki.txt` 至 `20-wiki.txt` 文件，检查一篇文档切分成多个块的过程。

TXT 每篇为数千字符，按原始标题排序后依长度打包，是原始百科段落合集。已移除之前添加的全部 MIRACL ID 标记行，保留原始标题、正文和空行。来源统一记录在本说明中，不混入测试正文。单个原段落内部可能也有空行，双换行只能作为初步分段依据；实际分块还应根据模型 tokenizer 的 token 数控制长度和必要的重叠。

没有将简繁中文统一转换。字符数仅为文件规模参考，不等于 token 数；实际块长及简繁检索效果需在选定的模型、分词器和 seekdb 配置下验证。

## Vue 官方 Markdown 文档

每种语言的 `01-vue-*.md` 至 `10-vue-*.md` 对应相同的 10 个上游路径，原文按字节保存，逐文件与固定版本的 Git blob SHA-1 核对一致。

| 本地目录 | 来源仓库 | 固定版本 |
|---|---|---|
| en | https://github.com/vuejs/docs | 40aa88af0094f7bab4aaf786e55c748a6a251d88 |
| zh | https://github.com/vuejs-translations/docs-zh-cn | 9f4cd576000707fe65ec600fb154724951dcdfd0 |
| jp | https://github.com/vuejs-translations/docs-ja | edc1273e61d3f46668bd78b29d18ef04adcf5138 |

来源路径均在 `src/guide/` 下：`introduction.md`、`essentials/template-syntax.md`、`essentials/reactivity-fundamentals.md`、`essentials/computed.md`、`essentials/watchers.md`、`essentials/lifecycle.md`、`essentials/forms.md`、`essentials/component-basics.md`、`reusability/composables.md`、`reusability/custom-directives.md`。

本地统一命名为 `两位编号-vue-原文件名.md`，编号按上文来源路径顺序排列。例：`01-vue-introduction.md`、`04-vue-computed.md`、`10-vue-custom-directives.md`。这些页面覆盖入门、响应式、计算属性、侦听器、生命周期、表单、组件、组合式函数及自定义指令，适合从基础到进阶的导入演示，并可用 `ref`、`computed`、`watch` 等代码名测试关键词检索。章节对应不保证逐句翻译一致，各译文可能存在更新时差；不附带官方检索查询或相关性标注。

原文包含 Vue 文档站的自定义标签、代码围栏、相对链接和资源引用。单独导入 Markdown 可读取正文，但不包含完整站点资源，后续文档解析应处理这些标记。三个仓库的许可证内容完全一致，统一保存在 `LICENSE-VUE.txt`，适用于这里的中、英、日三种语言 Vue 文档。许可证保留上游英文原文，不作为检索语料导入。

## MIRACL TXT 来源

来源：[Sentence Transformers / MIRACL](https://huggingface.co/datasets/sentence-transformers/miracl)，固定版本 `07e2b629250bf4185f4c87f640fac15949b8aa73`。使用 `zh-triplet`、`en-triplet`、`ja-triplet` 的 train 文件；每种语言固定随机种子 20261028 抽取 300 个查询，收集其配对正负段落并按原文去重，再经合并和抽样得到当前数据。TXT 统一命名为 `11-wiki.txt` 至 `20-wiki.txt`。三种语言的 TXT 来自各自独立的百科段落，编号相同不代表内容互译或主题对应。

该整理版来自 Shitao/bge-m3-data 中的 MIRACL 数据，取首个正例和负例；原始项目见 https://github.com/project-miracl/miracl 。这些是检索开发语料，包含相关段落及干扰段落，未按难度建目录；不是官方完整独立测试集，也不是平行翻译集。

MIRACL 原始数据卡标注 Apache-2.0，许可证副本见 `LICENSE-MIRACL.txt`；百科原文仍应遵循维基百科和上游数据的署名、许可要求。

参考文献：Zhang et al., *MIRACL: A Multilingual Retrieval Dataset Covering 18 Diverse Languages*, TACL 2023. https://doi.org/10.1162/tacl_a_00595
