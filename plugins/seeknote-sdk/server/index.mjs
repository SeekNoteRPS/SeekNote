import { docMiddleware, parseDoc } from './doc-parser.cjs';
export { parseDoc };
export function createDocMiddleware({ path = '/api/parse-doc' } = {}) {
  return (req, res, next = () => { res.writeHead(404);res.end(); }) => {
    if (req.url?.split('?')[0] !== path) return next();
    const original = req.url;req.url = '/api/parse-doc';
    try { return docMiddleware(req, res, next); } finally { req.url = original; }
  };
}
