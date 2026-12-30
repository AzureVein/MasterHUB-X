import { isDial, kindOfModule, numberOfModule, partOf } from './units.ts';
import { CAMERA_PARTS } from './camera.ts';
import { CHAT_MODES } from './twitch.ts';
import { METRICS } from './widgets.ts';
import { aboutAction } from './actionHelp.ts';
import { DEFAULT_ORDER, ACTIONS, ACTION_TYPES, MODULE_LABELS, actionName, controlName, gestureFor, goesToRunning, hasScreen, moduleOf } from './model.ts';
import { PAGE_TARGETS, ROOT_PAGE, backKey, newPage, openedElsewhere, pageName, pruneFolders } from './keyPages.ts';
import { hasMenu, isMenuSlot } from './dialMenu.ts';
import { t } from './i18n.ts';
import { INTEGRATIONS } from './integrations.ts';
import { freeName } from './names.ts';
import { newProfile } from './storage.ts';
import type { Action, ActionType, Bindings, DeviceStatus, Gesture, KeyLook, KeyPage, Macro, Profile, Rule, Show } from './types.ts';
import { isMetric } from './widgets.ts';

/** What the tools can see. The texts for Claude are in English, and only what the user reads is translated. */
export interface ToolContext {
  profiles: Profile[];
  activeId: string;
  macros: Macro[];
  /** They may open a folder that no key opens. */
  rules?: Rule[];
  devices: DeviceStatus[];
  /** Programs of this computer. They are read only when something needs them. */
  programs: () => Promise<{ name: string; start: string; program: string | null }[]>;
  /** What is wrong with the settings of an action, as in the Studio. */
  check: (action: Action) => Promise<string | null>;
  /** For ids of what is added. */
  now: number;
}
export interface ToolResult { /** For Claude. */ text: string; change?: { profiles: Profile[]; activeId?: string; /** For the user. */ message: string } }

/** They start code or send data, or their settings are too complex for a text, so only the user sets them. */
const BY_HAND: ActionType[] = ['game', 'script', 'http', 'haService', 'soundDevice', 'monitorInput', 'keyFolder', 'screen', 'claudePrompt', 'claudePick', 'claudeNew', 'whatsappChat', 'windowSet', 'screenPart', 'weather', 'calendar', 'webValue', 'scriptValue', 'turnInput', 'otherSide', 'keepPlace', 'cameraSet'];
/** What may hold something private, or a password. */
const PRIVATE: ActionType[] = ['windowSet', 'calendar', 'webValue', 'scriptValue', 'text', 'copyText', 'http', 'haService', 'claudePrompt', 'claudePick', 'claudeNew', 'whatsappChat'];
/** They work without a setting. */
const OPTIONAL: ActionType[] = ['timer', 'pomodoro', 'gauges', 'spotifyDevice', 'obsTransition', 'obsScreenshot', 'obsChapter', 'obsProjector', 'clipSave', 'camera', 'twitchMode', 'twitchMarker'];
const CONTROLS = [...Array.from({ length: 15 }, (_, index) => `button-${index + 1}`), 'dial', 'knob-1', 'knob-2', 'knob-3', 'fader-1', 'fader-2', 'fader-3', 'fader-4', 'fader-5', 'roller-1', 'roller-2'];
const COLOR = /^#[0-9a-f]{6}$/i;
const LIST_LIMIT = 40;

const PARAMS: Partial<Record<ActionType, string>> = {
  app: 'the text "app" from list_programs', appVolume: 'the text "program" from list_programs', muteProgram: 'the text "program" from list_programs',
  keys: 'a shortcut, for example Ctrl + Shift + S', turnKeys: 'two shortcuts for turning left and right, for example Ctrl + Z | Ctrl + Y', web: 'an address that starts with https://',
  timer: 'minutes, or minutes:seconds', pomodoro: 'minutes of work, of a break and of the long break, and how many rounds come before the long one, for example 25 5 15 4', macro: 'id of a macro from get_modules', profile: 'id of a profile from get_modules', page: `${PAGE_TARGETS.map(([id]) => id).join(', ')}, ${ROOT_PAGE}, or the name or the id of a page`,
  camera: `one of ${CAMERA_PARTS.map(([id, name]) => `${name} (${id})`).join(', ')}, without the part in brackets`, twitchChat: 'the message', twitchMarker: 'a description, or nothing', twitchTitle: 'the title, a new line, the category. One of them may be empty',
  twitchMode: `one of ${CHAT_MODES.join(', ')}. They mean: only followers, only subscribers, only emotes, slow mode, shield`,
  streamlabsScene: 'name of the scene', streamlabsSource: 'name of the scene, a new line, name of the source', streamlabsMute: 'name of the source', streamlabsVolume: 'name of the source',
  clipSave: 'the program that records: NVIDIA, Medal or Game Bar',
  gauges: `ids of gauges with spaces between them: ${Object.keys(METRICS).join(', ')}`,
  folder: 'a full path of a folder', sound: 'a full path of a sound file', text: 'the text to type', copyText: 'the text to put on the clipboard',
  scene: 'name of the scene', obsMute: 'name of the source', obsVolume: 'name of the source', sourceVisibility: 'name of the scene, a new line, name of the source',
  obsPreview: 'name of the scene', obsTransition: 'name of the transition', obsFilter: 'name of the source, a new line, name of the filter', obsMedia: 'name of the source', obsText: 'name of the source, a new line, the text', obsRefresh: 'name of the source', obsCollection: 'name of the scene collection', obsProfile: 'name of the profile', obsScreenshot: 'name of the source, or nothing for the scene on air', obsChapter: 'name of the chapter, or nothing', obsHotkey: 'name of the hotkey',
  haSwitch: 'id of the device, for example light.desk', haRun: 'id, for example scene.evening', haShow: 'id of the device', haLevel: 'id of the device', spotifyPlay: 'link to the playlist', spotifyAdd: 'link to the playlist',
};

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const textOf = (value: unknown, most = 2000): string => typeof value === 'string' ? value.trim().slice(0, most) : '';
const fits = (search: string, ...texts: string[]) => search.toLowerCase().split(/\s+/).filter(Boolean).every((word) => texts.some((text) => text.toLowerCase().includes(word)));
const profileOf = ({ profiles }: ToolContext, id: unknown): Profile => {
  const found = profiles.find((item) => item.id === id);
  if (!found) throw new Error('There is no profile with this id. Take it from get_modules.');
  return found;
};
/** An older setting is not known to the user in English, so both languages are taken. */
const optionOf = (type: ActionType, text: string) => ACTIONS[type].param?.options?.find((name) => [name, t(name)].some((known) => known.toLowerCase() === text.toLowerCase()));

function describeFunction(type: ActionType) {
  const { kind, display, integration, param } = ACTIONS[type];
  return {
    id: type, name: actionName(type), about: aboutAction(type), used: kind === 'turn' ? 'turn' : display ? 'press, on a key or on the dial' : 'press',
    ...(integration ? { needs: INTEGRATIONS[integration].name } : {}), ...(param ? { param: param.options ? { oneOf: param.options.map((name) => t(name)) } : PARAMS[type] ?? t(param.label) } : {}),
  };
}

/** Further modules of a kind count only while the computer has them. */
const exists = (control: string, { devices }: ToolContext) => {
  const part = partOf(control);
  return part !== undefined && (part.module === 0 || devices.some(({ id }) => kindOfModule(id) === part.kind && numberOfModule(id) >= part.module));
};

function describeKeys({ bindings, looks }: Pick<KeyPage, 'bindings' | 'looks'>, profile: Profile, context: ToolContext) {
  const nameOf = ({ type, param }: Action) => type === 'macro' ? context.macros.find(({ id }) => id === param)?.name : type === 'profile' ? context.profiles.find(({ id }) => id === param)?.name : type === 'page' || type === 'keyFolder' ? pageName(profile, param ?? '') : undefined;
  const further = [...new Set([...Object.keys(bindings), ...Object.keys(looks)])].filter((control) => partOf(control) && !CONTROLS.includes(control));
  return [...CONTROLS, ...further].flatMap((control) => {
    const does = (Object.entries(bindings[control] ?? {}) as [Gesture, Action | undefined][]).filter((entry): entry is [Gesture, Action] => Boolean(entry[1])).filter(([gesture]) => !isDial(control) || isMenuSlot(gesture) === hasMenu(profile, control))
      .map(([gesture, action]) => ({ gesture, function: action.type, ...(action.param && !PRIVATE.includes(action.type) ? { param: ACTIONS[action.type].param?.options ? t(action.param) : action.param } : {}), ...(action.name ?? nameOf(action) ? { name: action.name ?? nameOf(action) } : {}) }));
    const { label, color, fill, show, image } = looks[control] ?? {};
    const look = { ...(label ? { label } : {}), ...(color ? { color } : {}), ...(fill && fill !== 'none' ? { background: fill } : {}), ...(show ? { show: show.type === 'gauge' ? show.metric : show.type } : {}), ...(image ? { picture: true } : {}) };
    return does.length || Object.keys(look).length ? [{ control, ...(does.length ? { does } : {}), ...look }] : [];
  });
}

function readLook(raw: Record<string, unknown>, control: string): Partial<KeyLook> {
  const wanted = ['label', 'color', 'background', 'show'].filter((name) => raw[name] !== undefined);
  if (!wanted.length) return {};
  if (!hasScreen(control)) throw new Error(`has no screen, so it cannot have: ${wanted.join(', ')}`);
  const look: Partial<KeyLook> = {};
  if (raw.label !== undefined) look.label = textOf(raw.label, 60).split('\n').slice(0, 3).join('\n') || undefined;
  for (const [name, key] of [['color', 'color'], ['background', 'fill']] as const) if (raw[name] !== undefined) {
    if (!COLOR.test(textOf(raw[name]))) throw new Error(`${name} has to look like #1a2b3c`);
    look[key] = textOf(raw[name]).toLowerCase();
  }
  if (raw.show !== undefined) {
    const name = textOf(raw.show);
    const show: Show | undefined = name === 'clock' || name === 'song' || name === 'none' ? { type: name } : isMetric(name) ? { type: 'gauge', metric: name } : undefined;
    if (!show) throw new Error(`cannot show ${name || 'this'}`);
    look.show = show;
  }
  return look;
}

async function readAction(raw: Record<string, unknown>, profile: Profile, context: ToolContext): Promise<Action> {
  const type = textOf(raw.function) as ActionType;
  if (!ACTION_TYPES.includes(type)) throw new Error(`there is no function ${type || '(empty)'}. Take ids from list_functions`);
  if (BY_HAND.includes(type)) throw new Error(`the function ${type} can be set only by the user, in the Studio`);
  const definition = ACTIONS[type].param;
  if (!definition) return { type };
  let param = textOf(raw.param);
  let name = textOf(raw.name, 60);
  if (definition.options) {
    const option = param ? optionOf(type, param) : definition.options[0];
    if (!option) throw new Error(`param of ${type} has to be one of: ${definition.options.map((item) => t(item)).join(', ')}`);
    return { type, param: option };
  }
  if (!param) { if (OPTIONAL.includes(type)) return { type, ...(definition.initial ? { param: definition.initial } : {}) }; throw new Error(`${type} needs param: ${PARAMS[type] ?? definition.label}`); }
  if (type === 'app' || type === 'appVolume' || type === 'muteProgram') {
    // Only what is installed, so that a text from somewhere else cannot put any command on a key.
    const found = (await context.programs()).find(({ start, program }) => (type === 'app' ? start : program)?.toLowerCase() === param.toLowerCase());
    if (!found) throw new Error(`param of ${type} has to come from list_programs`);
    param = type === 'app' ? found.start : found.program!;
    name ||= found.name;
  }
  if (type === 'web' && !/^https?:\/\/\S+$/i.test(param)) throw new Error('param of web has to start with https://');
  if (type === 'macro' && !context.macros.some(({ id }) => id === param)) throw new Error('there is no such macro. Macros are listed by get_modules');
  if (type === 'profile' && !context.profiles.some(({ id }) => id === param)) throw new Error('there is no such profile');
  if (type === 'page') {
    const known = [ROOT_PAGE, ...PAGE_TARGETS.map(([id]) => id)].includes(param) ? param : profile.pages.find((page) => page.id === param || page.name.toLowerCase() === param.toLowerCase())?.id;
    if (!known) throw new Error(`the profile has no page ${param}`);
    return { type, param: known };
  }
  const named = ['app', 'appVolume', 'muteProgram', 'spotifyPlay', 'spotifyAdd', 'haSwitch', 'haRun', 'haShow', 'haLevel'].includes(type) && name;
  const action: Action = { type, param, ...goesToRunning(type), ...(named ? { name } : {}) };
  const problem = await context.check(action);
  if (problem) throw new Error(problem);
  return action;
}

type Keys = Pick<KeyPage, 'bindings' | 'looks'>;

/** Everything or nothing: with a mistake nothing is changed, and all mistakes are told at once. */
async function withControls<T extends Keys>(target: T, raw: unknown, profile: Profile, pageId: string, context: ToolContext): Promise<T> {
  if (!Array.isArray(raw)) throw new Error('controls has to be a list');
  const [bindings, looks] = [{ ...target.bindings }, { ...target.looks }];
  const mistakes: string[] = [];
  const back = pageId === ROOT_PAGE ? null : backKey(profile, pageId);
  for (const item of raw.slice(0, 120)) {
    const control = isRecord(item) ? textOf(item.control) : '';
    try {
      if (!isRecord(item) || !exists(control, context)) throw new Error('there is no such control');
      if (pageId !== ROOT_PAGE && moduleOf(control) !== 'keys') throw new Error('only keys belong to a page. Set the others without a page');
      if (control === back) throw new Error('this key leads back from the folder');
      if (isDial(control) && hasMenu(profile, control)) throw new Error('the dial has a list of functions in this profile, and only the user can change it');
      if (item.clear === true) { delete bindings[control]; delete looks[control]; continue; }
      const look = readLook(item, control);
      if (item.function !== undefined) {
        const action = await readAction(item, profile, context);
        const wanted = item.gesture === undefined ? undefined : textOf(item.gesture) as Gesture;
        const gesture = gestureFor(control, action.type, wanted);
        if (!gesture || (wanted && gesture !== wanted)) throw new Error(`${action.type} does not fit ${wanted ? `${wanted} of this control` : 'this control'}. It is used by ${describeFunction(action.type).used}`);
        bindings[control] = { ...bindings[control], [gesture]: action } as Bindings;
      } else if (!Object.keys(look).length) throw new Error('there is nothing to set');
      if (Object.keys(look).length) looks[control] = Object.fromEntries(Object.entries({ ...looks[control], ...look }).filter(([, value]) => value !== undefined));
    } catch (error) { mistakes.push(`${control || '(no control)'}: ${error instanceof Error ? error.message : String(error)}`); }
  }
  if (mistakes.length) throw new Error(`Nothing was changed. ${mistakes.join('; ')}`);
  return { ...target, bindings, looks };
}

/** Does what Claude has asked for. An error is a text for Claude. */
export async function runTool(tool: string, input: unknown, context: ToolContext): Promise<ToolResult> {
  const { profiles, activeId, macros, devices } = context;
  const args = isRecord(input) ? input : {};
  const json = (value: unknown): ToolResult => ({ text: JSON.stringify(value) });
  switch (tool) {
    case 'get_modules': return json({
      modules: DEFAULT_ORDER.map((id) => { const device = devices.find((item) => item.id === id); return { module: MODULE_LABELS[id], connected: device?.state === 'ready' }; }),
      controls: CONTROLS.map((id) => `${id}: ${controlName(id)}`),
      ...(devices.some(({ id }) => numberOfModule(id) > 0) ? { furtherModules: 'A second module of a kind on the same base goes on with the numbers, for example button-16 to button-30, dial-2, knob-4 to knob-6. The numbers start again on every base.' } : {}),
      profiles: profiles.map(({ id, name, pages, programs }) => ({ id, name, ...(id === activeId ? { inUse: true } : {}), ...(programs.length ? { programs } : {}), ...(pages.length ? { pages: pages.map((page) => ({ id: page.id, name: page.name, ...(page.parent ? { folder: true } : {}) })) } : {}) })),
      ...(macros.length ? { macros: macros.map(({ id, name }) => ({ id, name })) } : {}),
    });
    case 'list_functions': {
      const search = textOf(args.search, 100);
      const found = ACTION_TYPES.filter((type) => !BY_HAND.includes(type)).map(describeFunction).filter(({ id, name, about, needs = '' }) => fits(search, id, name, about, needs));
      return json({ functions: found, ...(search && !found.length ? { hint: 'Nothing fits. Call it without search to see everything.' } : {}), onlyByTheUser: BY_HAND.filter((type) => type !== 'screen').map((type) => actionName(type)) });
    }
    case 'list_programs': {
      const search = textOf(args.search, 100);
      const found = (await context.programs()).filter(({ name, program }) => fits(search, name, program ?? ''));
      return json({ programs: found.slice(0, LIST_LIMIT).map(({ name, start, program }) => ({ name, app: start, ...(program ? { program } : {}) })), ...(found.length > LIST_LIMIT ? { more: found.length - LIST_LIMIT } : {}) });
    }
    case 'get_profile': {
      const profile = profileOf(context, args.profile);
      return json({
        id: profile.id, name: profile.name, ...(profile.dialMenu ? { dial: 'has a list of functions that only the user can change' } : {}), controls: describeKeys(profile, profile, context),
        ...(profile.pages.length ? { pages: profile.pages.map((page) => ({ id: page.id, name: page.name, controls: describeKeys(page, profile, context) })) } : {}),
      });
    }
    case 'create_profile': {
      const wanted = textOf(args.name, 40).replace(/\s+/g, ' ');
      if (!wanted) throw new Error('The profile needs a name.');
      const active = profiles.find(({ id }) => id === activeId) ?? profiles[0];
      const id = `profile-${context.now}`;
      const pages = (Array.isArray(args.pages) ? args.pages : []).slice(0, 12).map((page: unknown, index) => ({ page: newPage(`page-${context.now}-${index}`, textOf(isRecord(page) ? page.name : '', 40) || String(index + 2)), controls: isRecord(page) ? page.controls : [] }));
      // The look of the profile in use, so that the new one does not stand out.
      let profile: Profile = { ...newProfile(id, freeName(wanted, profiles.map(({ name }) => name))), theme: active.theme, homeTheme: active.homeTheme, screens: active.screens, orientation: active.orientation, pages: pages.map(({ page }) => page) };
      profile = await withControls(profile, args.controls, profile, ROOT_PAGE, context);
      const filled: KeyPage[] = [];
      for (const { page, controls } of pages) filled.push(await withControls(page, controls, profile, page.id, context));
      const program = textOf(args.program, 200).split(/[\\/]/).pop()!.toLowerCase();
      if (program && !/^[^<>:"|?*]+\.exe$/.test(program)) throw new Error('program has to be a file name such as code.exe');
      const taken = program && profiles.some(({ programs }) => programs.includes(program));
      profile = { ...profile, pages: filled, programs: program && !taken ? [program] : [] };
      const activate = args.activate === true;
      return {
        text: `Created the profile "${profile.name}" with the id ${id}.${taken ? ` Another profile already turns on with ${program}, so this one is turned on by hand.` : program ? ` It turns on together with ${program}.` : ''}${activate ? ' It is in use now.' : ''}`,
        change: { profiles: [...profiles, profile], ...(activate ? { activeId: id } : {}), message: t('Claude dodał profil: {0}', profile.name) },
      };
    }
    case 'change_profile': {
      const profile = profileOf(context, args.profile);
      const pageId = textOf(args.page) || ROOT_PAGE;
      const page = profile.pages.find(({ id }) => id === pageId);
      if (pageId !== ROOT_PAGE && !page) throw new Error('The profile has no page with this id. Take it from get_modules.');
      const changed = page ? await withControls(page, args.controls, profile, pageId, context) : await withControls(profile, args.controls, profile, ROOT_PAGE, context);
      const whole = pruneFolders(page ? { ...profile, pages: profile.pages.map((item) => item.id === pageId ? changed as KeyPage : item) } : changed as Profile, openedElsewhere(profile.id, context.macros, context.rules));
      return { text: 'Changed. The user sees it now and can keep it or take it back.', change: { profiles: profiles.map((item) => item.id === profile.id ? whole : item), message: t('Claude zmienił profil: {0}', profile.name) } };
    }
    default: throw new Error(`Unknown tool: ${tool}`);
  }
}
