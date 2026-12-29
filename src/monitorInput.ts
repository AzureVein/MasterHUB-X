import { t } from './i18n.ts';

/** Numbers from the standard for monitors. Another one can be typed. */
export const MONITOR_INPUTS: [number, string][] = [[17, 'HDMI 1'], [18, 'HDMI 2'], [15, 'DisplayPort 1'], [16, 'DisplayPort 2'], [27, 'USB-C'], [3, 'DVI 1'], [1, 'VGA 1']];
export const MONITORS = [1, 2, 3, 4];

/** The monitor and one or two inputs, in lines. Read also by `plan.rs`. */
export function monitorParts(param = ''): { monitor: number; first: string; second: string } {
  const [monitor, first = '', second = ''] = param.split('\n');
  return { monitor: MONITORS.includes(Number(monitor)) ? Number(monitor) : 1, first, second };
}
export const monitorParam = ({ monitor, first, second }: ReturnType<typeof monitorParts>) => [monitor, first, second].join('\n');

/** For turning: the monitor and all inputs that it goes through. */
export function turnInputs(param = ''): { monitor: number; inputs: string[] } {
  const [monitor, ...inputs] = param.split('\n');
  return { monitor: MONITORS.includes(Number(monitor)) ? Number(monitor) : 1, inputs: inputs.filter((code) => Number(code) > 0) };
}
export const turnInputText = ({ monitor, inputs }: ReturnType<typeof turnInputs>) => [monitor, ...inputs].join('\n');

export const inputName = (code: string) => MONITOR_INPUTS.find(([id]) => String(id) === code)?.[1] ?? t('Wejście {0}', code);
export const inputNames = (param?: string) => { const { first, second } = monitorParts(param); return [first, second].filter(Boolean).map(inputName).join(' / '); };
