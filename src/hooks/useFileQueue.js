import { useCallback, useState } from 'react';

// Pending File objects per knowledge space. This layer never reads, uploads or processes text.
const EMPTY = [];
const keyOf = (file) => JSON.stringify([file.name, file.size, file.lastModified]);

export function useFileQueue(spaceId, extensions = ['.txt']) {
  const [bySpace, setBySpace] = useState({});
  const entries = bySpace[spaceId] ?? EMPTY;

  const update = useCallback((change) => {
    setBySpace((previous) => ({ ...previous, [spaceId]: change(previous[spaceId] ?? EMPTY) }));
  }, [spaceId]);

  const add = useCallback((files) => {
    const accepted = [];
    let skipped = 0;
    for (const file of files) {
      if (extensions.some((ext) => file.name.toLowerCase().endsWith(ext))) accepted.push({ key: keyOf(file), file });
      else skipped += 1;
    }
    if (accepted.length) {
      update((current) => {
        const map = new Map(current.map((entry) => [entry.key, entry]));
        for (const entry of accepted) map.set(entry.key, entry);
        return [...map.values()];
      });
    }
    return { added: accepted.length, skipped };
  }, [update, extensions.join(',')]);

  const remove = useCallback((key) => update((current) => current.filter((entry) => entry.key !== key)), [update]);
  // Drop everything queued for a deleted space.
  const dropSpace = useCallback((id) => setBySpace((previous) => {
    const next = { ...previous };
    delete next[id];
    return next;
  }), []);
  const clear = useCallback(() => update(() => EMPTY), [update]);

  const countOf = useCallback((id) => bySpace[id]?.length ?? 0, [bySpace]);

  return { entries, add, remove, clear, countOf, dropSpace };
}
