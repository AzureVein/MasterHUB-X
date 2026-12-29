import { useSyncExternalStore } from 'react';
import { onLocalChange, readLocal } from './storage';

/** Settings that belong to this computer and are never in a file with profiles. */
export const useLocal = () => useSyncExternalStore(onLocalChange, readLocal);
