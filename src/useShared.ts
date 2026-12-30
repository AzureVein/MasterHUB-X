import { useCallback, useEffect, useRef, useState } from 'react';
import { takeAnimations, withAnimations } from './animations';
import { profileFile } from './dataFiles';
import { errorText, t } from './i18n';
import { changeShared, inDesktopApp, listShared, readShared, type CloudService } from './lib';
import { freeName } from './names';
import { joinRules, markOf, markOfBundle, mergeShared, planPart, planShared, seenNow, type Bundle, type Mine } from './shared';
import { readRules } from './rules';
import { animationsOf, changeLocal, commonSettings, exportProfile, readBundle, readLocal, withCommon, type Settings } from './storage';
import type { BackupReason } from './lib';
import type { Profile, Rule } from './types';
import { useLocal } from './useLocal';

/** How often the account is asked for what other computers have changed. */
const CHECK = 30_000;
const AFTER_CHANGE = 2_500;

export interface SharedState { cloud: CloudService | ''; /** The time of the last successful look. */ time?: number; count?: number; error?: string; choose: (cloud: CloudService | '') => void }

/** The file with the settings and the rules. */
const COMMON = 'settings';
export interface Common { settings: Settings; rules: Rule[] }

const fileOf = (id: string) => profileFile(id).slice('profiles/'.length);

/** Keeps the profiles, the settings and the rules the same as on the cloud account. */
export function useShared(mine: Mine, common: Common, apply: (next: Mine, renamed: Record<string, string>) => void, applyCommon: (next: Partial<Common>) => void, backup: (reason: BackupReason) => Promise<boolean>, notify: (message: string) => void): SharedState {
  const { cloud } = useLocal().shared;
  const [state, setState] = useState<Omit<SharedState, 'cloud' | 'choose'>>({});
  const latest = useRef({ mine, common, apply, applyCommon, backup });
  latest.current = { mine, common, apply, applyCommon, backup };
  /** Files that have been read, so that a big one is read again only after a change. */
  const files = useRef(new Map<string, { stamp: string; bundle: Bundle | null; mark: string }>());
  const own = useRef(new WeakMap<Profile, { mine: Mine; bundle: Bundle; mark: string }>());
  const busy = useRef(false);

  const mineOf = (profile: Profile, all: Mine) => {
    const known = own.current.get(profile);
    if (known && known.mine.macros === all.macros && known.mine.themes === all.themes) return known;
    // Read as a file is read, so that both sides are compared in the same form.
    const bundle = readBundle(exportProfile(profile, all.macros, all.themes))!;
    const found = { mine: all, bundle, mark: markOfBundle(bundle) };
    own.current.set(profile, found);
    return found;
  };

  /** What was compared the last time. A file is read again only after a change. */
  const compared = useRef<{ place: CloudService; stamp?: string; common: Common }>(undefined);

  const lookAtCommon = useCallback(async (place: CloudService, stamp: string | undefined) => {
    const { common: all } = latest.current;
    const { current: last } = compared;
    if (stamp && last?.place === place && last.stamp === stamp && last.common === all) return;
    let theirs: { settings: unknown; rules: Rule[] } | undefined;
    if (stamp) {
      // A file that cannot be understood waits, so that nothing is lost.
      const raw: unknown = await readShared(place, COMMON).then(takeAnimations).then((text): unknown => { try { return JSON.parse(text); } catch { return null; } });
      if (typeof raw !== 'object' || raw === null || !('settings' in raw)) return;
      theirs = { settings: raw.settings, rules: readRules('rules' in raw ? raw.rules : []) };
    }
    const setup = readLocal().shared;
    // The user has changed something in the meantime. The next look will see it.
    if (latest.current.common !== all || setup.cloud !== place) return;
    const coming = theirs && withCommon(all.settings, theirs.settings);
    const marks = { settings: markOf(commonSettings(all.settings)), rules: markOf(all.rules) };
    const settings = planPart(marks.settings, coming && markOf(commonSettings(coming)), setup.seen.settings);
    const rules = planPart(marks.rules, theirs && markOf(theirs.rules), setup.seen.rules);
    // With changes in both places the settings of the cloud win, as there is only one of each.
    const next: Common = { settings: coming && (settings === 'take' || settings === 'both') ? coming : all.settings, rules: !theirs || rules === 'same' || rules === 'write' ? all.rules : rules === 'take' ? theirs.rules : joinRules(all.rules, theirs.rules) };
    if (settings === 'write' || rules === 'write' || rules === 'both') {
      await changeShared(place, { [COMMON]: await withAnimations(JSON.stringify({ settings: commonSettings(next.settings), rules: next.rules }), animationsOf([], [], next.settings.saver)) }, []);
      if (latest.current.common !== all) return;
    }
    const seen = { settings: markOf(commonSettings(next.settings)), rules: markOf(next.rules) };
    if (seen.settings !== setup.seen.settings || seen.rules !== setup.seen.rules) changeLocal({ shared: { ...setup, seen: { ...setup.seen, ...seen } } });
    compared.current = { place, stamp, common: next.settings === all.settings && next.rules === all.rules ? all : next };
    if (compared.current.common === all) return;
    latest.current.applyCommon({ ...(next.settings !== all.settings ? { settings: next.settings } : {}), ...(next.rules !== all.rules ? { rules: next.rules } : {}) });
    notify(t(next.settings !== all.settings ? 'Wczytano ustawienia z chmury.' : 'Wczytano reguły z chmury.'));
  }, [notify]);

  const look = useCallback(async (place: CloudService) => {
    const { [COMMON]: stamp, ...stamps } = await listShared(place);
    const names = Object.keys(stamps);
    for (const name of [...files.current.keys()]) if (!stamps[name]) files.current.delete(name);
    const unreadFiles: string[] = [];
    for (const name of names.filter((item) => item.startsWith('profile-'))) {
      const id = name.slice('profile-'.length);
      if (files.current.get(name)?.stamp !== stamps[name]) {
        const bundle = readBundle(await readShared(place, name));
        // A file under a wrong name was put there by someone else.
        files.current.set(name, { stamp: stamps[name], bundle: bundle && fileOf(bundle.profile.id) === id ? bundle : null, mark: bundle ? markOfBundle(bundle) : '' });
      }
      if (!files.current.get(name)!.bundle) unreadFiles.push(id);
    }
    const { mine: all } = latest.current;
    const setup = readLocal().shared;
    if (setup.cloud !== place) return;
    const here = Object.fromEntries(all.profiles.map((profile) => [profile.id, mineOf(profile, all).mark]));
    const there = Object.fromEntries([...files.current.values()].flatMap(({ bundle, mark }) => bundle ? [[bundle.profile.id, mark]] : []));
    const matching = (ids: string[]) => Object.keys(here).filter((id) => ids.includes(fileOf(id)));
    const plan = planShared({ here, there, unread: matching(unreadFiles), gone: matching(names.flatMap((name) => name.startsWith('gone-') ? [name.slice('gone-'.length)] : [])) }, setup);
    // The last profile always stays.
    if (plan.drop.length >= all.profiles.length && !plan.take.length) plan.drop = [];
    const bundles: Record<string, Bundle> = {};
    for (const id of [...plan.take, ...plan.both]) {
      const bundle = readBundle(await takeAnimations(await readShared(place, `profile-${fileOf(id)}`)));
      if (bundle) bundles[id] = bundle;
    }
    const coming = Object.keys(bundles).length > 0 || plan.drop.length > 0;
    if (coming && (plan.both.length || plan.drop.length)) await latest.current.backup('import');
    // The user has changed something in the meantime. The next look will see it.
    if (latest.current.mine !== all || readLocal().shared.cloud !== place) return;
    const written: Record<string, string> = {};
    for (const id of plan.write) {
      const profile = all.profiles.find((item) => item.id === id)!;
      written[`profile-${fileOf(id)}`] = await withAnimations(exportProfile(profile, all.macros, all.themes), animationsOf([profile], mineOf(profile, all).bundle.themes));
    }
    for (const id of plan.tell) written[`gone-${fileOf(id)}`] = JSON.stringify({ time: Date.now() });
    const removed = [...plan.tell.map((id) => `profile-${fileOf(id)}`), ...plan.revive.map((id) => `gone-${fileOf(id)}`)];
    if (Object.keys(written).length || removed.length) await changeShared(place, written, removed);
    if (latest.current.mine !== all) return;
    const same = all.profiles.filter(({ id }) => here[id] === there[id] || plan.write.includes(id)).map((profile) => mineOf(profile, all).bundle);
    const seen = { ...setup.seen, ...seenNow([...same, ...Object.values(bundles)]) };
    for (const id of [...plan.tell, ...plan.drop]) delete seen[`p:${id}`];
    const left = setup.removed.filter((id) => there[id] && !plan.tell.includes(id) && !here[id] && !bundles[id]);
    if (coming) {
      let count = 0;
      const taken = [...all.profiles, ...all.macros, ...all.themes].map(({ name }) => name);
      const copyName = (name: string) => { const next = freeName(t('{0} (ten komputer)', name), taken); taken.push(next); return next; };
      const { renamed, ...next } = mergeShared(all, plan, bundles, setup.seen, { copyName, newId: () => `profile-${Date.now()}-${count++}` });
      latest.current.apply(next, renamed);
      const names = [...Object.values(bundles).map(({ profile }) => profile.name)];
      notify([names.length && t('Z chmury: {0}.', names.join(', ')), plan.both.length && t('Zmieniono je też tutaj, więc zostały obie wersje.'), plan.drop.length && t('Usunięto na innym komputerze: {0}.', all.profiles.filter(({ id }) => plan.drop.includes(id)).map(({ name }) => name).join(', '))].filter(Boolean).join(' '));
    }
    if (JSON.stringify(seen) !== JSON.stringify(setup.seen) || left.length !== setup.removed.length) changeLocal({ shared: { cloud: place, seen, removed: left } });
    setState({ time: Date.now(), count: new Set([...Object.keys(there), ...plan.write].filter((id) => !plan.tell.includes(id))).size });
    await lookAtCommon(place, stamp);
  }, [notify, lookAtCommon]);

  const run = useCallback((place: CloudService) => {
    if (busy.current) return;
    busy.current = true;
    look(place).catch((error) => setState((old) => ({ ...old, error: errorText(error) }))).finally(() => { busy.current = false; });
  }, [look]);

  useEffect(() => {
    if (!cloud || !inDesktopApp()) { setState({}); return; }
    files.current.clear();
    compared.current = undefined;
    run(cloud);
    const interval = window.setInterval(() => run(cloud), CHECK);
    return () => window.clearInterval(interval);
  }, [cloud, run]);
  useEffect(() => {
    if (!cloud || !inDesktopApp()) return;
    const timeout = window.setTimeout(() => run(cloud), AFTER_CHANGE);
    return () => window.clearTimeout(timeout);
  }, [mine, common, cloud, run]);

  /** With another account everything starts anew, so that nothing is taken for deleted. */
  const choose = useCallback((next: CloudService | '') => changeLocal({ shared: { cloud: next, seen: {}, removed: [] } }), []);
  return { cloud, ...state, choose };
}

/** The user has deleted a profile, which another change of the list does not mean. */
export function rememberRemoved(id: string) {
  const { shared } = readLocal();
  if (shared.cloud) changeLocal({ shared: { ...shared, removed: [...new Set([...shared.removed, id])] } });
}
