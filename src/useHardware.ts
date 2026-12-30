import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { noteKey } from './pageMotion';
import { connectHardware, disconnectHardware, getStartup, getHardwareStatus, inDesktopApp, subscribeHardware, subscribeLevels, type ControlLevels } from './lib';
import { INITIAL_STATUSES } from './model';
import { moduleWith } from './units';
import type { DeviceStatus, HardwareEventPayload, LiveControlState } from './types';
import { errorText, localize, t } from './i18n';

export type LiveStates = Record<string, LiveControlState>;

const CONTROL_OF_EVENT: Record<string, (index: number | null) => string> = {
  dialRotation: (index) => index ? `dial-${index}` : 'dial', dialButton: (index) => index ? `dial-${index}` : 'dial', knobButton: (index) => `knob-${index}`,
};

export const controlOfEvent = ({ controlType, controlIndex }: HardwareEventPayload): string => CONTROL_OF_EVENT[controlType]?.(controlIndex) ?? `${controlType}-${controlIndex}`;

function applyEvent(states: LiveStates, event: HardwareEventPayload): LiveStates {
  const control = controlOfEvent(event);
  const old = states[control] ?? {};
  switch (event.eventType) {
    case 'buttonPressed': case 'dialButtonPressed': return { ...states, [control]: { ...old, pressed: true } };
    case 'buttonReleased': case 'dialButtonReleased': return { ...states, [control]: { ...old, pressed: false } };
    case 'faderValueChanged': case 'faderPosition': return { ...states, [control]: { ...old, value: event.value ?? 0 } };
    case 'knobRotated': case 'dialRotated': case 'rollerRotated': {
      const step = ['clockwise', 'up'].includes(event.direction ?? '') ? 1 : ['counterClockwise', 'down'].includes(event.direction ?? '') ? -1 : 0;
      return { ...states, [control]: { ...old, turn: (old.turn ?? 0) + step } };
    }
    default: return states;
  }
}

export function useHardware(notify: (message: string) => void, autoConnect: boolean) {
  const desktop = inDesktopApp();
  const [devices, setDevices] = useState<DeviceStatus[]>(INITIAL_STATUSES);
  const [phase, setPhase] = useState<'starting' | 'off' | 'connecting' | 'on'>(desktop ? 'starting' : 'off');
  const [events, setEvents] = useState<HardwareEventPayload[]>([]);
  const [states, setLive] = useState<LiveStates>({});
  const [levels, setLevels] = useState<ControlLevels>({});
  /** Whether a base stands on its short side. Unknown until it says so. */
  const [uprights, setUprights] = useState<Record<string, boolean>>({});
  const live = useMemo(() => {
    const merged = { ...states };
    for (const [control, value] of Object.entries(levels)) if (value != null) merged[control] = { ...merged[control], value };
    return merged;
  }, [states, levels]);
  const devicesRef = useRef(devices);

  const connect = useCallback(async () => {
    setPhase('connecting');
    try {
      // Statuses arrive through hardware-status; the returned snapshot may already be older.
      const statuses = await connectHardware();
      setPhase('on');
      if (!statuses.some((device) => device.connected && device.supported)) notify(t('Nie znaleziono modułów. Podłącz hub, aplikacja wykryje go sama.'));
    } catch (error) {
      setPhase('off');
      notify(t('Nie udało się połączyć ze sprzętem: {0}', errorText(error)));
    }
  }, [notify]);

  const disconnect = useCallback(async () => {
    try {
      await disconnectHardware();
      setPhase('off');
    } catch (error) {
      notify(t('Nie udało się rozłączyć sprzętu: {0}', errorText(error)));
    }
  }, [notify]);

  const autoConnectRef = useRef(autoConnect);
  useEffect(() => {
    if (!desktop) return;
    let disposed = false;
    let unlisteners: (() => void)[] = [];

    const onStatus = (statuses: DeviceStatus[]) => {
      const previous = devicesRef.current;
      devicesRef.current = statuses;
      setDevices(statuses);
      const removed = statuses.filter((device) => !device.connected && previous.some((old) => old.id === device.id && old.connected));
      if (!removed.length) return;
      const gone = removed.map(({ id }) => id);
      setUprights((current) => gone.some((id) => id in current) ? Object.fromEntries(Object.entries(current).filter(([id]) => !gone.includes(id))) : current);
      setLive((current) => Object.fromEntries(Object.entries(current).filter(([control]) => !gone.includes(moduleWith(control)))));
      // All modules at once means the monitor stopped, which has its own message.
      if (statuses.some((device) => device.connected)) notify(t('Odłączono: {0}.', removed.map((device) => device.label).join(', ')));
    };

    const start = async () => {
      try {
        const callbacks = await subscribeHardware(
          (event) => {
            setEvents((current) => [event, ...current].slice(0, 30));
            if (event.controlType === 'button' && event.eventType === 'buttonPressed') noteKey(event.controlIndex);
            if (event.eventType === 'baseTurned') setUprights((current) => ({ ...current, [event.deviceId]: event.direction === 'upright' }));
            setLive((current) => applyEvent(current, event));
          },
          onStatus,
          (message) => notify(localize(message)),
          () => { setPhase('off'); notify(t('Utracono połączenie ze sprzętem. Kliknij „Połącz sprzęt”, aby spróbować ponownie.')); },
        );
        if (disposed) { callbacks.forEach((unlisten) => unlisten()); return; }
        unlisteners = callbacks;
        const [current, startup] = await Promise.all([getHardwareStatus(), getStartup()]);
        if (disposed) return;
        if (current.length) { devicesRef.current = current; setDevices(current); }
        // Connecting is possible only now, when no event can be missed any more.
        setPhase('off');
        // Without the window nobody could click the button.
        if (autoConnectRef.current || startup.background) void connect();
      } catch (error) {
        if (!disposed) notify(t('Nie udało się uruchomić obsługi sprzętu: {0}', errorText(error)));
      }
    };
    void start();
    return () => { disposed = true; unlisteners.forEach((unlisten) => unlisten()); };
  }, [desktop, notify, connect]);

  useEffect(() => {
    if (!desktop) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;
    subscribeLevels((next) => { if (!disposed) setLevels(next); })
      .then((stop) => { if (disposed) stop(); else unlisten = stop; })
      .catch((error) => { if (!disposed) notify(t('Nie udało się odczytać głośności: {0}', errorText(error))); });
    return () => { disposed = true; unlisten?.(); };
  }, [desktop, notify]);

  return { desktop, devices, phase, events, live, uprights, connect, disconnect };
}

/** All bases, under the names that the hardware uses. */
export type AllHardware = ReturnType<typeof useHardware>;
/** For one base: with its own modules under its own names. */
export type Hardware = AllHardware & { upright: boolean | null };
