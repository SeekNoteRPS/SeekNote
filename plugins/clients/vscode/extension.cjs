const vscode = require('vscode');
const { basename } = require('node:path');
const { collectFiles, normalizeToken, parseEndpoint, uploadDocuments } = require('./upload.cjs');

function settings() {
  return vscode.workspace.getConfiguration('seeknote');
}

function userSetting(name) {
  return settings().inspect(name)?.globalValue ?? '';
}

function check(parser) {
  return (value) => {
    try { parser(value); } catch (error) { return error.message; }
    return undefined;
  };
}

async function endpointForUser(change = false) {
  const existing = userSetting('mcpUrl');
  if (!change && existing) return parseEndpoint(existing);
  const value = await vscode.window.showInputBox({
    title: 'SeekNote MCP 服务',
    value: existing, placeHolder: 'https://seeknote.example.com/mcp',
    validateInput: check(parseEndpoint),
  });
  if (value === undefined) return undefined;
  const endpoint = parseEndpoint(value);
  await settings().update('mcpUrl', endpoint.href, vscode.ConfigurationTarget.Global);
  return endpoint;
}

const tokenKey = (endpoint) => 'seeknote.uploadToken.' + endpoint.href;

async function saveToken(secrets, endpoint) {
  const value = await vscode.window.showInputBox({
    title: 'SeekNote 上传令牌',
    prompt: '为 ' + endpoint.host + ' 输入访问令牌，令牌保存到 VS Code 的 SecretStorage。',
    password: true, ignoreFocusOut: true, validateInput: check(normalizeToken),
  });
  if (value === undefined) return undefined;
  const token = normalizeToken(value);
  await secrets.store(tokenKey(endpoint), token);
  return token;
}

async function selectDocuments(secrets, output) {
  const endpoint = await endpointForUser();
  if (!endpoint) return;
  const uris = await vscode.window.showOpenDialog({
    canSelectFiles: true, canSelectFolders: false, canSelectMany: true, openLabel: '上传到 SeekNote',
  });
  if (!uris?.length) return;
  const token = await secrets.get(tokenKey(endpoint)) ?? await saveToken(secrets, endpoint);
  if (!token) return;
  const spaceId = userSetting('spaceId').trim();
  const controller = new AbortController();

  const staged = await vscode.window.withProgress({
    location: vscode.ProgressLocation.Notification, title: '正在上传文档到 SeekNote', cancellable: true,
  }, async (_progress, cancellation) => {
    const listener = cancellation.onCancellationRequested(() => controller.abort());
    try {
      const { files, rejected } = await collectFiles(uris, {
        nameOf: (uri) => basename(uri.fsPath),
        stat: async (uri) => {
          const info = await vscode.workspace.fs.stat(uri);
          if (!(info.type & vscode.FileType.File)) throw new Error('Not a regular file');
          return info.size;
        },
        read: (uri) => vscode.workspace.fs.readFile(uri),
      });
      if (controller.signal.aborted) return undefined;
      const result = files.length ? await uploadDocuments({
        mcpUrl: endpoint.href, token, spaceId, files, signal: controller.signal,
      }) : { files: [], importArguments: { uploadIds: [] } };
      return { ...result, rejected };
    } finally { listener.dispose(); }
  }).catch(async (error) => {
    if (error.status === 401) await secrets.delete(tokenKey(endpoint));
    if (!controller.signal.aborted) throw error;
  });
  if (!staged) return;

  const failures = [
    ...staged.rejected,
    ...staged.files.filter(({ error }) => error).map(({ fileName, error }) => ({ fileName, message: error.message })),
  ];
  output.clear();
  for (const { fileName, message } of failures) output.appendLine(fileName + '：' + message);
  const uploaded = staged.importArguments.uploadIds.length;
  if (!uploaded) {
    const choice = await vscode.window.showWarningMessage('本批没有文件上传成功。', '查看详情');
    if (choice) output.show(true);
    return;
  }
  const args = JSON.stringify(staged.importArguments);
  const prompt = '请调用 SeekNote 的 import_documents，参数为 ' + args + '。返回 jobId 并查询逐文件处理状态。';
  output.appendLine(prompt);
  const action = await vscode.window.showInformationMessage(
    'SeekNote 已暂存 ' + uploaded + ' 个文件' + (failures.length ? '，失败 ' + failures.length + ' 个。' : '。'),
    '复制给 Copilot', '查看详情',
  );
  if (action === '复制给 Copilot') await vscode.env.clipboard.writeText(prompt);
  if (action === '查看详情') output.show(true);
}

function activate(context) {
  const output = vscode.window.createOutputChannel('SeekNote');
  const command = (name, run) => vscode.commands.registerCommand(name, async () => {
    try { await run(); } catch (error) { await vscode.window.showErrorMessage(error.message); }
  });
  context.subscriptions.push(
    output,
    command('seeknote.configureServer', () => endpointForUser(true)),
    command('seeknote.setAccessToken', async () => {
      const endpoint = await endpointForUser();
      if (endpoint && await saveToken(context.secrets, endpoint)) {
        await vscode.window.showInformationMessage('SeekNote 上传令牌已保存。');
      }
    }),
    command('seeknote.selectDocuments', () => selectDocuments(context.secrets, output)),
  );
}

module.exports = { activate };
