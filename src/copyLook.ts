import type { KeyLook, Profile } from './types.ts';

/** What tells keys apart: their text, icon and picture. The rest is the style. */
const OWN = ['show', 'label', 'place', 'textY', 'image', 'animation', 'placing', 'smooth', 'seen', 'song', 'idle'] as const satisfies (keyof KeyLook)[];

const parts = (look: KeyLook, own: boolean): KeyLook => Object.fromEntries(Object.entries(look).filter(([name]) => (OWN as readonly string[]).includes(name) === own));

/** The style of `look` on a key that keeps its texts and pictures, also those for its working function. A condition that changes only a text is left out. */
function styled(target: KeyLook, look: KeyLook): KeyLook {
  const { when, on: working, ...rest } = parts(look, false);
  const on = { ...parts(target.on ?? {}, true), ...parts(working ?? {}, false) };
  const style = { ...parts(target, true), ...rest, ...(Object.keys(on).length ? { on } : {}) };
  const left = when?.map((item) => ({ ...item, look: parts(item.look, false) })).filter((item) => Object.keys(item.look).length);
  return left?.length ? { ...style, when: left } : style;
}

/** The look of one key, with its looks for conditions, on other keys. Without `whole` they keep their own texts, icons and pictures. */
export function copyLook(profile: Profile, from: string, targets: string[], whole: boolean): Profile {
  const source = structuredClone(profile.looks[from] ?? {});
  const looks = { ...profile.looks };
  for (const target of targets) {
    if (target === from) continue;
    const look = whole ? source : styled(looks[target] ?? {}, source);
    if (Object.keys(look).length) looks[target] = structuredClone(look); else delete looks[target];
  }
  return { ...profile, looks };
}
