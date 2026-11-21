import { useSyncExternalStore } from 'react';
import { getLocale, subscribeLocale } from '../i18n/index.js';

// Re-renders the calling component (and therefore its subtree) when the language changes.
export const useLocale = () => useSyncExternalStore(subscribeLocale, getLocale);
