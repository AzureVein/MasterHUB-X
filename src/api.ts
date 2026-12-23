/** Ports below belong to system services. */
export const API_PORTS = { min: 1024, max: 65535 };

export const validPort = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= API_PORTS.min && value <= API_PORTS.max;

export type ApiTarget = { kind: 'macros' | 'profiles'; id: string };

/** A command that works in PowerShell and in the command prompt. Ids come also from loaded files, so nothing but simple ones may get into it. */
export function apiCommand({ kind, id }: ApiTarget, port: number, token: string): string | null {
  if (!/^[\w-]+$/.test(id) || !/^[0-9a-f]+$/.test(token)) return null;
  return `curl.exe -X POST -H "Authorization: Bearer ${token}" http://127.0.0.1:${port}/v1/${kind}/${id}/${kind === 'macros' ? 'start' : 'activate'}`;
}
