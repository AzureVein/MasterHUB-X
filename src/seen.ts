import { inDesktopApp, isWindowAway, onWindowAway } from './lib';

/** A window hidden next to the clock still counts as visible for the page, so the native part tells about it. */
let away = false;
if (inDesktopApp()) {
  void onWindowAway((now) => { away = now; }).catch(() => {});
  void isWindowAway().then((now) => { away = now; }, () => {});
}

/** Whether anybody can see the window. The previews stand still without it. */
export const isSeen = () => !document.hidden && !away;
