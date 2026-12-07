import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { ConnectorRegistry, loadRegistry } from './core/registry.js';

export async function loadNodeRegistry(manifestPath) {
  const registry = new ConnectorRegistry();
  if (!manifestPath) return { registry, failures: [] };
  const manifestUrl = pathToFileURL(manifestPath);
  try {
    const manifest = JSON.parse(await readFile(manifestUrl, 'utf8'));
    if (!Array.isArray(manifest)) throw new Error('Invalid extension manifest');
    return loadRegistry({
      registry, manifest, base: new URL('.', manifestUrl).href, loadModule: (url) => import(url),
    });
  } catch (error) {
    return {
      registry,
      failures: [{ id: 'manifest', code: 'extension_load_failed', message: error.message }],
    };
  }
}
