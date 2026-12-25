import type { DeviceStatus } from './types.ts';

/** The page with a new issue. The form is already filled with what helps to find the reason; the user completes and sends it. */
export function reportUrl(repository: string, version: string, windows: string, devices: Pick<DeviceStatus, 'label' | 'connected' | 'state'>[]): string {
  const modules = devices.map(({ label, connected, state }) => `${label}: ${state ?? (connected ? 'connected' : 'missing')}`).join('\n');
  return `${repository}/issues/new?${new URLSearchParams({ template: 'bug_report.yml', version, windows, state: modules })}`;
}
