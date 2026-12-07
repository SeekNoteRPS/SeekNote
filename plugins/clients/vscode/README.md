# SeekNote Upload for VS Code

此扩展将选中的本地文件上传到 SeekNote。Copilot 通过独立的 MCP 连接使用暂存引用完成导入、查进度和检索。

## 安装和配置

1. 在 VS Code 的扩展视图中选择「从 VSIX 安装」，安装 SeekNote Upload。也可在本说明所在目录运行 `code --install-extension ./seeknote-upload-0.1.0.vsix`。 [SeekNote Upload VSIX](seeknote-upload-0.1.0.vsix)
2. 在命令面板运行 `SeekNote: 配置 MCP 服务`，输入部署方提供的 HTTPS `/mcp` 地址。默认使用账号配置的知识空间，需指定共享空间时在用户设置中填写 `seeknote.spaceId`。
3. 运行 `SeekNote: 设置上传令牌`，输入身份服务签发给同一 SeekNote `/mcp` 的 JWT 访问令牌。扩展通过 VS Code SecretStorage 按服务地址保存令牌。
4. 在 Copilot 会话中选择 Agent Customizations 的 MCP Servers，添加同一 HTTPS 地址并完成 OAuth 登录。接入人员也可将本目录 `./mcp-config.example.json` 的 `mcpServers.seeknote` 项合并到 Copilot 用户配置。令牌与 Copilot 的 OAuth 登录都应对应同一个身份服务账号。 [Copilot MCP 配置](https://code.visualstudio.com/docs/agents/reference/mcp-configuration)

## 导入

1. 运行 `SeekNote: 选择文档`。可以混选 TXT、Markdown、带文本层的 PDF、DOC、DOCX、PPTX 和 XLSX。服务根据实际安装的解析器判断支持格式。
2. 上传完成后点击「复制给 Copilot」，将命令提示粘贴到已启用 SeekNote 的会话。Copilot 调用 `import_documents` 后返回任务编号。
3. 用 `get_import_status` 查询处理结果。成功后可问「Orion spectrometer 的预算是多少？」或其他与文件内容对应的问题。
4. 对部分上传失败的批次，点击「查看详情」核对文件名和原因。上传引用从生成起 15 分钟有效。处理结束以 MCP 任务状态为准。

上传辅助扩展运行在桌面 VS Code。Copilot 的 OAuth 会话与扩展保存的上传令牌分别管理。服务端检查两者是否有权操作引用和知识空间。

## 构建

扩展运行时无额外 npm 依赖。安装官方 `@vscode/vsce` 后，在本目录执行 `vsce package --no-dependencies`。 [VSIX 打包与本机安装](https://code.visualstudio.com/api/working-with-extensions/publishing-extension#packaging-extensions)
