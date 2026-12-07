const listeners = new Set();
export function observeModelDownload(listener) { listeners.add(listener); return () => listeners.delete(listener); }
export function reportModelDownload(job) { for (const listener of listeners) listener(job); }
