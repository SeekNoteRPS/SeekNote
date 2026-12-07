import { useCallback, useEffect, useState } from 'react';

// Knowledge spaces (collections), persisted locally. The default space has no stored name so
// its label follows the interface language.
const STORAGE_KEY = 'seeknote:spaces';
const MAX_NAME = 40;
const DEFAULT_STATE = { spaces: [{ id: 'default', name: null, createdAt: 0 }], active: 'default' };

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    const spaces = Array.isArray(saved?.spaces) ? saved.spaces.filter((space) => typeof space?.id === 'string') : [];
    if (!spaces.length) spaces.push(DEFAULT_STATE.spaces[0]);
    const active = spaces.some((space) => space.id === saved?.active) ? saved.active : spaces[0].id;
    return { spaces, active };
  } catch {
    return DEFAULT_STATE;
  }
}

export function useSpaces(defaultName) {
  const [state, setState] = useState(load);

  useEffect(() => {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch { /* storage unavailable */ }
  }, [state]);

  const labelOf = useCallback((space) => space.name ?? defaultName, [defaultName]);
  // Each space is one seekdb collection; the name is stable and independent of the label.
  const collectionOf = useCallback((space) => space.collection ?? (space.id === 'default' ? 'kb_default' : `kb_${space.id.replace(/^s-/, '')}`), []);

  // Returns { ok: true, name } or { ok: false, error: 'empty' | 'duplicate' | 'tooLong' }.
  // `exceptId` lets a space keep (or re-case) its own name when renaming.
  const validate = useCallback((raw, exceptId) => {
    const name = raw.trim().replace(/\s+/g, ' ');
    if (!name) return { ok: false, error: 'empty' };
    if (name.length > MAX_NAME) return { ok: false, error: 'tooLong' };
    if (state.spaces.some((space) => space.id !== exceptId && labelOf(space).toLocaleLowerCase() === name.toLocaleLowerCase())) return { ok: false, error: 'duplicate' };
    return { ok: true, name };
  }, [state.spaces, labelOf]);

  const rename = useCallback((id, raw) => {
    const result = validate(raw, id);
    if (!result.ok) return result;
    setState((previous) => ({ ...previous, spaces: previous.spaces.map((space) => (space.id === id ? { ...space, name: result.name } : space)) }));
    return { ok: true, name: result.name };
  }, [validate]);

  // The last remaining space can't be deleted. Deleting the active one activates its neighbour.
  const remove = useCallback((id) => {
    if (state.spaces.length <= 1) return { ok: false };
    setState((previous) => {
      const index = previous.spaces.findIndex((space) => space.id === id);
      const spaces = previous.spaces.filter((space) => space.id !== id);
      const active = previous.active === id ? spaces[Math.max(0, index - 1)].id : previous.active;
      return { spaces, active };
    });
    return { ok: true };
  }, [state.spaces.length]);

  const create = useCallback((raw) => {
    const result = validate(raw);
    if (!result.ok) return result;
    const key = Date.now().toString(36);
    const space = { id: `s-${key}`, name: result.name, collection: `kb_${key}`, createdAt: Date.now() };
    setState((previous) => ({ spaces: [...previous.spaces, space], active: space.id }));
    return { ok: true, space };
  }, [validate]);

  const select = useCallback((id) => setState((previous) => (previous.spaces.some((space) => space.id === id) ? { ...previous, active: id } : previous)), []);

  return { spaces: state.spaces, active: state.active, labelOf, collectionOf, validate, create, rename, remove, select, maxName: MAX_NAME };
}
