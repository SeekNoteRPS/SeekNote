import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';

// Source checkout and the separately packaged MCP tarball share these tests.
const workspacePlugin = new URL('../../plugins/', import.meta.url);
const root = existsSync(new URL('server.mjs', workspacePlugin))
  ? workspacePlugin
  : new URL('../../', import.meta.url);

export const pluginFile = (path) => new URL(path, root);
export const loadPlugin = (path) => import(pluginFile(path));
export const pluginRequire = createRequire(pluginFile('package.json'));
