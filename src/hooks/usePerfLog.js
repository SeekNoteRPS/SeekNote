import { useSyncExternalStore } from 'react';
import { getEntries, subscribe } from '../lib/perfLog.js';

export const usePerfLog = () => useSyncExternalStore(subscribe, getEntries);
