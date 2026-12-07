import { decodeText, KnowledgeError, validateConnector, validateSections } from './contracts.js';
import { documentConnectors } from './documentConnectors.js';

// Default byte limit for connectors that don't declare their own (plain text formats).
export const DEFAULT_MAX_BYTES = 2 * 1024 ** 2;
export const txtConnector = {
  id: 'text', apiVersion: 1, extensions: ['.txt'], maxBytes: DEFAULT_MAX_BYTES,
  async extract({ bytes }) { return { sections: [{ sectionPath: [], text: decodeText(bytes) }] }; },
};

export class ConnectorRegistry {
  constructor({ overrides = {} } = {}) {
    this.connectors = new Map();
    this.register(txtConnector);
    documentConnectors.forEach((connector) => this.register(overrides[connector.id] ?? connector));
  }
  register(connector) {
    validateConnector(connector);
    if (this.connectors.has(connector.id) || this.list().some((c) => c.extensions.some((ext) => connector.extensions.includes(ext)))) {
      throw new KnowledgeError('connector_conflict', connector.id);
    }
    this.connectors.set(connector.id, connector);
  }
  list() { return [...this.connectors.values()]; }
  extensions() { return this.list().flatMap((c) => c.extensions); }
  supports(name) { return Boolean(this.connectorFor(name)); }
  connectorFor(name) { return this.list().find((c) => c.extensions.some((ext) => name.toLowerCase().endsWith(ext))); }
  // Each connector may declare maxBytes; formats without one use the plain-text limit.
  limitFor(name) { return this.connectorFor(name)?.maxBytes ?? DEFAULT_MAX_BYTES; }
  // onProgress (optional) is passed to connectors that report it, e.g. PDF pages.
  async extract({ fileName, bytes, onProgress }) {
    const connector = this.connectorFor(fileName);
    if (!connector) throw new KnowledgeError('unsupported_type', fileName);
    try { return validateSections(await connector.extract({ fileName, bytes, onProgress })); }
    catch (error) {
      if (error instanceof KnowledgeError) throw error;
      const code = ['empty_document', 'parse_failed', 'encrypted_document', 'ocr_required', 'file_too_large', 'doc_service_unavailable'].includes(error.code) ? error.code : 'parse_failed';
      throw new KnowledgeError(code, String(error.message ?? error), { cause: error });
    }
  }
}

// Extensions are trusted, local ES modules. No third-party URL is accepted.
export async function loadRegistry({ manifest, loadModule, base = 'http://localhost/extensions/', registry = new ConnectorRegistry() } = {}) {
  const failures = [];
  for (const item of manifest ?? []) {
    if (!item.enabled) continue;
    try {
      const url = new URL(item.entry, base);
      if (url.origin !== new URL(base).origin || !url.pathname.startsWith(new URL(base).pathname) || url.search || url.hash) {
        throw new KnowledgeError('invalid_connector', 'Only local extension entries allowed');
      }
      const module = await loadModule(url.href);
      if (item.apiVersion !== 1 || item.id !== module.default?.id) throw new KnowledgeError('invalid_connector', item.id);
      registry.register(module.default);
    } catch (error) { failures.push({ id: item.id, code: error.code ?? 'extension_load_failed', message: String(error.message ?? error) }); }
  }
  return { registry, failures };
}
