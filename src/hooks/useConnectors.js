import { useEffect, useMemo, useState } from 'react';
import { getEngine } from '../services/engine.js';

// Formats the page can import, as reported by the engine worker (built-in connectors plus
// enabled local extensions). The page holds only this list — extensions and size limits — and
// never loads parser code. Connectors that depend on a local service (DOC) are checked once at
// startup, so an unavailable format is reported up front instead of failing per file.
const DEFAULT_MAX_BYTES = 2 * 1024 ** 2;
async function probeService(url, signal) {
  try {
    const response = await fetch(url, { method: 'GET', signal, cache: 'no-store' });
    if (!response.ok) return false;
    return Boolean((await response.json())?.ok);
  } catch {
    return false;
  }
}
const matches = (name, extensions) => extensions.some((ext) => name.toLowerCase().endsWith(ext));

export function useConnectors() {
  const [info, setInfo] = useState({ formats: [], failures: [], loading: true, unavailable: [] });
  useEffect(() => {
    const controller = new AbortController();
    (async () => {
      let result;
      try { result = await getEngine().request('formats'); }
      catch (error) { result = { formats: [], failures: [{ id: 'manifest', message: String(error.message ?? error) }] }; }
      const unavailable = [];
      for (const format of result.formats.filter((item) => item.service)) {
        if (!await probeService(format.service, controller.signal)) unavailable.push(...format.extensions);
      }
      if (!controller.signal.aborted) setInfo({ ...result, loading: false, unavailable });
    })();
    return () => controller.abort();
  }, []);
  return useMemo(() => {
    const { formats, unavailable } = info;
    const extensions = formats.flatMap((format) => format.extensions);
    const formatFor = (name) => formats.find((format) => matches(name, format.extensions));
    const blocked = (name) => matches(name, unavailable);
    return {
      ...info,
      extensions,
      available: extensions.filter((ext) => !unavailable.includes(ext)),
      // Accepted into the queue: a registered format whose parser can run here.
      accepts: (name) => Boolean(formatFor(name)) && !blocked(name),
      blocked,
      limitFor: (name) => formatFor(name)?.maxBytes ?? DEFAULT_MAX_BYTES,
    };
  }, [info]);
}
