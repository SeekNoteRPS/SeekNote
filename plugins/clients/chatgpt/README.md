# ChatGPT 接入 SeekNote

SeekNote 在 `import_documents` 的工具描述中登记了 `files` 附件输入。ChatGPT 选择的文件通过该字段交给同一个 HTTPS MCP 服务，由 SeekNote 根据文件类型自动解析并入库。 [OpenAI 插件文件 API](https://developers.openai.com/plugins/reference#file-apis)

## 连接同一个知识库

1. 由部署方提供已启用的 HTTPS `/mcp` 和兼容的 OAuth 身份服务。在 SeekNote 的 `subjects` 中，为用于演示的 ChatGPT 账号配置和 Copilot 相同的知识空间，或向相应账号授权该共享空间。
2. 在 ChatGPT 网页端的 Plugins 中选择新增自定义 MCP 服务，填写 HTTPS 地址并选择 **OAuth**，按目标工作区的权限设置完成授权。也可在目标账号支持时使用 Secure MCP Tunnel。 [OpenAI 自定义 MCP 接入指南](https://developers.openai.com/api/docs/guides/custom-mcp-server)
3. 初始化工具清单，确认出现 `import_documents`、`get_import_status`、`search_documents`。认证的工作区、工具调用许可和附件入口以实际账号结果为准。
4. 部署方依据实测已确认的附件链接域名填写 `fileHosts`。主机名必须精确匹配。验收日志只记录所用主机名和脱敏的任务 ID。

## 使用本机示例文件演示

Secure MCP Tunnel 可以连接本机的 STDIO 服务。这个演示由 `import_documents.localFiles` 读取本机示例文件。若要测试 ChatGPT 的附件选择器，请使用上面的 HTTPS 附件接入方式。

在目标 OpenAI Platform 组织创建 Tunnel，关联演示用的 ChatGPT 工作区，并准备具备 Tunnel 运行权限的 API 密钥。下载并解压 [官方 Windows Tunnel Runtime](https://github.com/openai/tunnel-client/releases/latest)。在工程根目录或解包后的独立插件根目录 `./` 打开 PowerShell。先确认已安装插件依赖，且 `./model/` 中有两套 GTE 权重。命令会从该目录定位模型、示例和插件入口，并将入口的完整路径交给 Tunnel Runtime。

```powershell
$serverPath = './plugins/server.mjs'
if (-not (Test-Path -LiteralPath $serverPath -PathType Leaf)) {
  $serverPath = './server.mjs'
}
$server = (Resolve-Path -LiteralPath $serverPath -ErrorAction Stop).Path.Replace('\', '/')
$env:SEEKNOTE_MODEL_DIR = (Resolve-Path -LiteralPath './model' -ErrorAction Stop).Path
$env:SEEKNOTE_DATA_DIR = Join-Path $env:LOCALAPPDATA 'SeekNote-MCP\ChatGPTDemo'
$env:SEEKNOTE_INBOX_DIR = Join-Path $env:SEEKNOTE_DATA_DIR 'inbox'
New-Item -ItemType Directory -Path $env:SEEKNOTE_INBOX_DIR -Force | Out-Null
Copy-Item -LiteralPath './tests/plugin/fixtures/two-pages.pdf' -Destination $env:SEEKNOTE_INBOX_DIR -ErrorAction Stop
$runtime = Read-Host 'Full path to tunnel-client-runtime.exe'
$tunnel = (Read-Host 'Tunnel ID').Trim()
$org = (Read-Host 'Platform Organization ID').Trim()
$env:CONTROL_PLANE_API_KEY = [Net.NetworkCredential]::new('', (Read-Host 'Tunnel runtime API key' -AsSecureString)).Password.Trim()
try {
  & $runtime run --control-plane.organization-id $org --control-plane.tunnel-id $tunnel --mcp.command "command=node '$server',channel=main"
} finally {
  Remove-Item Env:CONTROL_PLANE_API_KEY -ErrorAction SilentlyContinue
}
```

在 ChatGPT 的 Plugins 中新增自定义 MCP 服务，选择 **Tunnel** 和同一个 Tunnel。保持 Tunnel Runtime 运行。创建后请 ChatGPT 调用 `import_documents` 导入 `two-pages.pdf`，用 `get_import_status` 查询，再问 “What is the lunar archive access code?”。预期从 PDF 第 2 页找到答案。首次导入可能显示 `loading_model`，任务报告 `ready` 后即可检索。若想明确切换语言，可请 ChatGPT 使用 `locale: "en"` 或 `locale: "zh-CN"`。 [OpenAI Secure MCP Tunnel](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels)

## 使用 ChatGPT 附件演示

1. 选择 `./tests/plugin/fixtures/two-pages.pdf` 作为会话附件。该路径相对于工程根目录或解包后的插件目录。
2. 发出「请使用 SeekNote 的 `import_documents` 导入我选择的附件，返回任务 ID，再用 `get_import_status` 确认是否入库」。工具调用需要写入许可时，在 ChatGPT 中确认。
3. 入库后，在 ChatGPT 或已连接同一知识库的 Copilot 中检索 `What is the lunar archive access code?`。预期返回 PDF 第 2 页的特征句。
4. 如果实际工作区没有把会话附件映射给 `files`，应记录工作区类型和界面现象，按该宿主支持的文件选择方式补接并复验。当地测试使用的模拟文件响应不能代替这一验证。

目标账号和公网服务配置由项目负责人提供。按 [双宿主验收记录](../HOST-ACCEPTANCE.md) 留存脱敏证据。
