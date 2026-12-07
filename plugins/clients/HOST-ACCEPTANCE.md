# 第四轮双宿主验收

## 现场条件

- 使用同一个可访问的 HTTPS `/mcp`，配置实际的 OAuth 发行方、JWT 公钥地址和目标账号所用的共享知识空间。配置说明见 [插件 README](../README.md)。
- ChatGPT 的工作区可连接自定义 MCP 并可选择文件。Copilot 使用支持远程 MCP 的会话，且 VS Code 已安装 SeekNote Upload。
- 两个会话都具有共享空间的访问权限。访问令牌、文件签名 URL 和真实用户标识留在部署环境，验收记录仅保留脱敏信息。

## 用例

| 用例 | 操作 | 通过标准 |
| --- | --- | --- |
| A ChatGPT 导入，Copilot 查 | ChatGPT 选择 `two-pages.pdf`，完成真实附件的工具调用。Copilot 在同一空间查 `lunar archive access code ORBIT-729` | 导入任务就绪，Copilot 命中一致的文档 ID，出处为 PDF 第 2 页 |
| B VS Code 导入，ChatGPT 查 | 在 VS Code 选择 `budget.docx`。把上传扩展生成的参数交给 Copilot 导入，ChatGPT 查 `Orion spectrometer 73921 credits` | Copilot 返回就绪任务，ChatGPT 命中同一文档 ID，出处为 DOCX 第 1 张表，返回的行范围包含第 2 行 |
| C 租户隔离 | 切到未经授权的账号请求共同空间，用另一账号的任务 ID 查询 | 无法获取未经授权的知识内容或他人任务详情 |

每条记录包含日期、服务版本、宿主版本和接入方式、用例、结果、文档 ID 和引用位置。对于未跑通的项目，记录风险点，例如登录、附件传递、服务域名配置或 workspace 策略，并标注下次实测的前提。

## 当前证据

两个独立 MCP SDK 客户端已用本地 HTTP 和测试 OAuth 身份验证交叉检索。ChatGPT 文件输入使用模拟的宿主下载响应。VS Code 的上传模块使用真实 multipart 调用同一后端。在隔离的桌面 VS Code 1.149.0 中验证了 VSIX 安装和三个命令的注册。Copilot CLI 1.0.105 成功读取示例配置并识别 HTTP 地址和三个工具配置。目标 ChatGPT 和 Copilot 会话的登录、附件与跨客户端查询需另行记录。
