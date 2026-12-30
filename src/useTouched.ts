import { useEffect, useRef } from 'react';
import { inDesktopApp, subscribeControls } from './lib';
import { MovementWatch, NOTICE_TIME } from './volumeNotice';
import type { Gesture, HardwareEventPayload } from './types';

/** Only the next dials have a number. */
const dialOf = (index: number | null) => index === null ? 'dial' : `dial-${index}`;
const TOUCHES: Record<string, (index: number | null) => [control: string, gesture: Gesture]> = {
  buttonPressed: (index) => [`button-${index}`, 'press'], dialButtonPressed: (index) => [dialOf(index), 'press'],
  knobRotated: (index) => [`knob-${index}`, 'turn'], dialRotated: (index) => [dialOf(index), 'turn'], rollerRotated: (index) => [`roller-${index}`, 'turn'],
};
const typing = () => document.activeElement instanceof HTMLTextAreaElement || (document.activeElement instanceof HTMLInputElement && document.activeElement.type !== 'range');

/** Tells which control the user has just used on the modules. Only while the window is in front and nothing is being typed. */
export function useTouched(enabled: boolean, onTouch: (control: string, gesture: Gesture) => void) {
  const callback = useRef(onTouch);
  callback.current = onTouch;
  useEffect(() => {
    if (!enabled || !inDesktopApp()) return;
    const faders = new MovementWatch();
    let last = '';
    let timer: number | undefined;
    const read = (event: HardwareEventPayload): [string, Gesture] | undefined => {
      if (event.controlType === 'fader') {
        const control = faders.next(event);
        return control ? [control, 'turn'] : undefined;
      }
      const name = event.controlType === 'knobButton' && event.eventType === 'buttonPressed' ? [`knob-${event.controlIndex}`, 'press'] as [string, Gesture] : TOUCHES[event.eventType]?.(event.controlIndex);
      // A fader that rests between two steps must not take the selection back.
      if (name) faders.stop();
      return name;
    };
    const stop = subscribeControls((event) => {
      const touched = read(event);
      if (!touched) return;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => { faders.stop(); last = ''; }, NOTICE_TIME);
      if (touched.join() === last) return;
      last = touched.join();
      if (document.hasFocus() && !typing() && !document.querySelector('dialog[open]')) callback.current(...touched);
    });
    stop.catch(() => {});
    return () => { window.clearTimeout(timer); void stop.then((unlisten) => unlisten(), () => {}); };
  }, [enabled]);
}
