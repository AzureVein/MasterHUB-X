import type { ActionType } from './types.ts';

/** Other programs that can be controlled. A new integration needs an entry here and its settings in `IntegrationsPage`. */
export const INTEGRATIONS = {
  obs: { name: 'OBS Studio', description: 'Nagrywanie, stream, sceny, źródła i dźwięk na przyciskach, pokrętłach i faderach.' },
  home: { name: 'Home Assistant', description: 'Światła, gniazdka, rolety, sceny i czujniki z Twojego domu.' },
  spotify: { name: 'Spotify', description: 'Odtwarzany utwór z okładką, polubienia, playlisty, kolejka i urządzenia.' },
  claude: { name: 'Claude', description: 'Stan sesji Claude Code, odpowiedzi z przycisków, układanie profili i asystent.' },
  whatsapp: { name: 'WhatsApp', description: 'Czaty z wybranymi osobami, skróty aplikacji i liczba nieprzeczytanych.' },
  api: { name: 'Lokalne API', description: 'Inne programy na tym komputerze mogą uruchamiać Twoje makra i zmieniać profile.' },
} as const;
export type IntegrationId = keyof typeof INTEGRATIONS;
/** Actions of Windows that people look for in the integration. They work with other programs as well, and without a connection. */
export const WORKS_WITH: Partial<Record<IntegrationId, ActionType[]>> = { spotify: ['song', 'play', 'previous', 'next', 'shuffle', 'repeat', 'seek'] };
export const INTEGRATION_IDS = Object.keys(INTEGRATIONS) as IntegrationId[];

/** The recently used first, the newest at the top. The others by name. */
export function orderByUse<T extends string>(items: { id: T; name: string }[], recent: string[]): T[] {
  const place = (id: T) => recent.includes(id) ? recent.indexOf(id) : recent.length;
  return [...items].sort((a, b) => place(a.id) - place(b.id) || a.name.localeCompare(b.name)).map(({ id }) => id);
}

const RECENT_KEY = 'masterhubx.recentIntegrations.v1';

export function recentIntegrations(): string[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]');
    return Array.isArray(stored) ? stored.filter((id): id is string => typeof id === 'string') : [];
  } catch { return []; }
}

/** Also remembers a set of functions of a program. */
export function rememberIntegration(id: string): string[] {
  const recent = [id, ...recentIntegrations().filter((item) => item !== id)];
  try { localStorage.setItem(RECENT_KEY, JSON.stringify(recent)); } catch { /* only the order is lost */ }
  return recent;
}

/** The state of its connection, for a dot next to the name. */
export type IntegrationState = 'off' | 'ok' | 'waiting' | 'problem';
