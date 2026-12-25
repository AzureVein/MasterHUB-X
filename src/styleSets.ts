import type { KeyLook } from './types.ts';

/** Ready styles. Each keeps the texts, icons and pictures of a key. Colors of the first five come from HubDeck (THIRD_PARTY_NOTICES.md). */
export const STYLE_SETS: { id: string; name: string; style: KeyLook }[] = [
  { id: 'plain', name: 'Podstawowy', style: {} },
  { id: 'color', name: 'Kolorowe ikony', style: { filled: true } },
  { id: 'neon', name: 'Neon', style: { round: true, fill: '#6a3fd8', fill2: '#e0457b', filled: true, color: '#ffffff' } },
  { id: 'forest', name: 'Las', style: { round: true, fill: '#0f766e', fill2: '#22c55e', filled: true, color: '#ffffff' } },
  { id: 'ember', name: 'Żar', style: { round: true, fill: '#f59e0b', fill2: '#c2410c', filled: true, color: '#ffffff' } },
  { id: 'night', name: 'Noc', style: { round: true, fill: '#1e3a8a', fill2: '#0b1020', color: '#e6ebff', textColor: '#e6ebff' } },
  { id: 'frame', name: 'Złota ramka', style: { round: true, fill: '#1b1a20', frame: '#f5c542', color: '#f5c542' } },
  { id: 'violet', name: 'Fioletowa ramka', style: { round: true, fill: '#15121f', frame: '#7c5cff', color: '#c9b8ff' } },
];
