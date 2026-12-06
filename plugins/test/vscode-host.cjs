const assert = require('node:assert/strict');
const vscode = require('vscode');
exports.run = async function () {
  const extension = vscode.extensions.getExtension('seeknote.seeknote-upload');
  assert.ok(extension, 'The SeekNote extension is present in the extension host');
  await extension.activate();
  const commands = await vscode.commands.getCommands();
  for (const name of ['seeknote.configureServer', 'seeknote.setAccessToken', 'seeknote.selectDocuments']) {
    assert.ok(commands.includes(name), 'Missing extension command: ' + name);
  }
  if (process.env.SEEKNOTE_VSCODE_TEST_RESULT) {
    require('node:fs').writeFileSync(process.env.SEEKNOTE_VSCODE_TEST_RESULT, vscode.version);
  }
};
