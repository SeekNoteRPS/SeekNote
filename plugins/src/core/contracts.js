export class KnowledgeError extends Error {
  constructor(code, message, options) { super(message, options); this.name = 'KnowledgeError'; this.code = code; }
}
export function decodeText(bytes) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^\uFEFF/, ''); }
  catch { throw new KnowledgeError('parse_failed', 'UTF-8 text required'); }
}
export function validateConnector(connector) {
  if (!connector || connector.apiVersion !== 1 || typeof connector.id !== 'string'
    || !/^[a-z][\w-]*$/.test(connector.id) || typeof connector.extract !== 'function'
    || !Array.isArray(connector.extensions) || !connector.extensions.length
    || connector.extensions.some((ext) => !/^\.[a-z0-9]+$/.test(ext))
    || (connector.maxBytes !== undefined && (!Number.isInteger(connector.maxBytes) || connector.maxBytes < 1))) {
    throw new KnowledgeError('invalid_connector', 'Invalid Connector v1');
  }
  return connector;
}
export function validateSections(result) {
  if (!result || !Array.isArray(result.sections) || result.sections.some((s) =>
    typeof s?.text !== 'string' || !Array.isArray(s.sectionPath) || s.sectionPath.some((part) => typeof part !== 'string'))) {
    throw new KnowledgeError('parse_failed', 'Invalid sections returned by Connector');
  }
  const sections = result.sections.filter((s) => s.text.trim());
  if (sections.some((s) => s.source !== undefined && (!s.source || typeof s.source !== 'object' || Array.isArray(s.source)))) {
    throw new KnowledgeError('parse_failed', 'Invalid source metadata');
  }
  if (!sections.length) throw new KnowledgeError('empty_document', 'No body text');
  return sections;
}
