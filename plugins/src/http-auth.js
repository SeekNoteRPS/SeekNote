import { createRemoteJWKSet, jwtVerify } from 'jose';
import { readFile } from 'node:fs/promises';

const loopback = new Set(['localhost', '127.0.0.1', '[::1]']);

function serviceUrl(value) {
  const url = new URL(value);
  if ((url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback.has(url.hostname))) ||
      url.username || url.password || url.search || url.hash) {
    throw new Error('Service URL must use HTTPS or loopback HTTP');
  }
  return url;
}

function spaceName(value) {
  return typeof value === 'string' && Boolean(value.trim()) && value.length <= 128 && !/[\r\n\0]/u.test(value);
}

export async function loadHttpConfig(path) {
  if (!path) throw new Error('Set SEEKNOTE_HTTP_CONFIG to an HTTP configuration file');
  return configureHttp(JSON.parse((await readFile(path, 'utf8')).replace(/^\uFEFF/, '')));
}

export function configureHttp({ resourceUrl, issuer, jwksUrl, requiredScope = 'seeknote:use', subjects, fileHosts = [] }) {
  const resource = serviceUrl(resourceUrl);
  if (resource.pathname !== '/mcp') throw new Error('Resource URL must end in /mcp');
  const keys = serviceUrl(jwksUrl);
  serviceUrl(issuer);
  if (typeof requiredScope !== 'string' || !/^[\w:.-]+$/u.test(requiredScope)) throw new Error('Invalid OAuth scope');
  if (!subjects || typeof subjects !== 'object' || Array.isArray(subjects)) throw new Error('Configure OAuth subjects');
  const principals = new Map();
  for (const [subject, value] of Object.entries(subjects)) {
    if (!subject || !value || !spaceName(value.spaceId)) throw new Error('Invalid subject or default space');
    const { spaceId, spaces = [] } = value;
    if (!Array.isArray(spaces) || !spaces.every(spaceName)) throw new Error('Invalid authorized spaces');
    principals.set(subject, { ownerId: JSON.stringify([issuer, subject]), spaceId, allowedSpaces: new Set([spaceId, ...spaces]) });
  }
  if (!principals.size) throw new Error('Configure at least one OAuth subject');
  if (!Array.isArray(fileHosts) || !fileHosts.every((host) =>
    typeof host === 'string' && /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/i.test(host))) {
    throw new Error('fileHosts must contain exact hostnames');
  }

  const jwks = createRemoteJWKSet(keys, { timeoutDuration: 8000 });
  const resourceMetadataUrl = new URL('/.well-known/oauth-protected-resource/mcp', resource).href;
  const resourceMetadata = {
    resource: resource.href, authorization_servers: [issuer],
    scopes_supported: [requiredScope], bearer_methods_supported: ['header'],
  };

  async function authorize(authorization) {
    const match = /^Bearer ([^\s,]+)$/i.exec(authorization ?? '');
    if (!match) return { status: 401, error: 'invalid_token' };
    let payload;
    try {
      ({ payload } = await jwtVerify(match[1], jwks, {
        issuer, audience: resource.href,
        algorithms: ['RS256', 'PS256', 'ES256', 'EdDSA'],
        requiredClaims: ['exp', 'sub'],
      }));
    } catch { return { status: 401, error: 'invalid_token' }; }
    const scopes = typeof payload.scope === 'string' ? payload.scope.split(/\s+/) : payload.scp;
    if (!Array.isArray(scopes) || !scopes.includes(requiredScope)) {
      return { status: 403, error: 'insufficient_scope' };
    }
    const principal = principals.get(payload.sub);
    return principal ? { principal } : { status: 403, error: 'access_denied' };
  }
  return { resource, resourceMetadataUrl, resourceMetadata, requiredScope, fileHosts: fileHosts.map((h) => h.toLowerCase()), authorize };
}
