import { controlOf, isDial, kindOfModule, numberOfModule, partOf } from './units.ts';
import { weatherParts } from './weather.ts';
import { valueName, valueParts } from './webValue.ts';
import { soundParts } from './soundFile.ts';
import { GAUGE_SET, METRICS, gaugeSet } from './widgets.ts';
import type { Action, ActionType, DeviceStatus, Gesture, HardwareEventPayload, KeyLook, ModuleId } from './types.ts';
import { LEAVE_WAYS, PLACES, isScreen, keptWindow, placeOnKey, programOfWindow, readPart, readSet } from './windows.ts';
import { entityName, homeParts } from './home.ts';
import { requestServer } from './http.ts';
import { t } from './i18n.ts';
import { SHARED_WITH, WORKS_WITH, type IntegrationId } from './integrations.ts';
import { chatParts, numberEnd, WHATSAPP_KEYS } from './whatsapp.ts';
import { ASSISTANTS } from './assistants.ts';
import { ANSWER_PLACES, LIMITS, newSessionParts, promptParts, SESSION_PLACES, STOP_PLACES } from './claude.ts';
import { MODE_SWITCH, MUTE_SWITCH, OBS_STATS, OUTPUT_SWITCH, PROJECTORS, SCENE_PLACES, obsParts } from './obs.ts';
import { cameraSet, cameraTurn, CAMERA_PARTS } from './camera.ts';
import { ADVERTS, CHAT_CAPTIONS, CHAT_MODES, CLIP_LINKS, TWITCH_NUMBERS, twitchLines } from './twitch.ts';
import { LIGHT_CHANGES } from './moduleLights.ts';
import { RECORDERS, clipParts } from './clipSave.ts';
import { SIDE_TIMES } from './sides.ts';
import { inputNames, monitorParts, inputName, turnInputs } from './monitorInput.ts';
import { DEVICE_KINDS, deviceCaption, deviceParts, plainName } from './soundDevice.ts';

export const MODULE_LABELS: Record<ModuleId, string> = {
  dial: 'IPS Dial', knobs: '3 Knobs', keys: '15 IPS Buttons', faders: '5 Faders', roller: 'Dual Roller',
};
export const DEFAULT_ORDER: ModuleId[] = ['dial', 'knobs', 'keys', 'faders', 'roller'];

/** `press` actions fire once, `turn` actions follow a continuous movement. */
export type ActionKind = 'press' | 'turn';
export const CATEGORIES = ['Wszystkie', 'Programy i pliki', 'Edycja i tekst', 'Multimedia', 'Dźwięk i mikrofon', 'Okna i ekran', 'Czas i informacje', 'Komputer', 'Moduły i strony'] as const;

export interface ActionDefinition {
  /** All texts here are Polish and go through `t` when they are shown. */
  name: string;
  kind: ActionKind;
  /** What the action is about, for pressing and turning alike. Those of an integration have none. */
  category?: Exclude<(typeof CATEGORIES)[number], 'Wszystkie'>;
  /** The other program that performs the action. */
  integration?: IntegrationId;
  /** Default caption on a key. */
  short?: string;
  /** Belongs only to controls with a screen. */
  display?: boolean;
  /** Makes sense only as one of several functions of the dial. */
  menuOnly?: boolean;
  /** Belongs only to a knob. */
  knobOnly?: boolean;
  /** Belongs only to a key. */
  keyOnly?: boolean;
  param?: { label: string; placeholder?: string; options?: string[]; initial?: string };
}

/** Settings of the microphone that last as long as the control is held. The same texts are in crates/action-engine. */
export const TALK_WHILE_HELD = 'Mów, gdy trzymasz';
const HELD = [TALK_WHILE_HELD, 'Wycisz, gdy trzymasz'];
/** Works from the press to the release, so it needs a control. */
export const isHeld = (action?: Action) => action?.type === 'peekWindow' || action?.type === 'mute' && HELD.includes(action.param ?? '');
export const withoutHeld = (options: string[]) => options.filter((name) => !HELD.includes(name));

export const ACTIONS: Record<ActionType, ActionDefinition> = {
  app: { name: 'Uruchom program', kind: 'press', category: 'Programy i pliki', short: 'Program', param: { label: 'Program', placeholder: 'np. C:\\Program Files\\OBS\\obs64.exe' } },
  game: { name: 'Uruchom grę', kind: 'press', category: 'Programy i pliki', short: 'Gry', param: { label: 'Gra' } },
  keys: { name: 'Skrót klawiszowy', kind: 'press', category: 'Edycja i tekst', short: 'Skrót', param: { label: 'Skrót', placeholder: 'np. Ctrl + Z' } },
  copyText: { name: 'Dodaj do schowka', kind: 'press', category: 'Edycja i tekst', short: 'Do schowka', param: { label: 'Tekst' } },
  text: { name: 'Wpisz tekst', kind: 'press', category: 'Edycja i tekst', short: 'Tekst', param: { label: 'Tekst' } },
  macro: { name: 'Makro', kind: 'press', category: 'Programy i pliki', short: 'Makro', param: { label: 'Makro' } },
  folder: { name: 'Folder na komputerze', kind: 'press', category: 'Programy i pliki', short: 'Folder', param: { label: 'Folder', placeholder: 'np. D:\\Materiały' } },
  web: { name: 'Strona internetowa', kind: 'press', category: 'Programy i pliki', short: 'WWW', param: { label: 'Adres', placeholder: 'np. https://youtube.com' } },
  http: { name: 'Żądanie HTTP', kind: 'press', category: 'Programy i pliki', short: 'HTTP', param: { label: 'Adres' } },
  script: { name: 'Uruchom skrypt', kind: 'press', category: 'Programy i pliki', short: 'Skrypt', param: { label: 'Plik', placeholder: 'np. C:\\Skrypty\\kopia.ps1' } },
  play: { name: 'Odtwarzaj / pauza', kind: 'press', category: 'Multimedia', short: 'Play' },
  song: { name: 'Odtwarzany utwór', display: true, kind: 'press', category: 'Multimedia', short: 'Utwór' },
  stop: { name: 'Zatrzymaj odtwarzanie', kind: 'press', category: 'Multimedia', short: 'Stop' },
  previous: { name: 'Poprzedni utwór', kind: 'press', category: 'Multimedia', short: 'Wstecz' },
  next: { name: 'Następny utwór', kind: 'press', category: 'Multimedia', short: 'Dalej' },
  shuffle: { name: 'Losowa kolejność', kind: 'press', category: 'Multimedia', short: 'Losowo' },
  repeat: { name: 'Powtarzanie', kind: 'press', category: 'Multimedia', short: 'Powtarzaj' },
  mute: { name: 'Wycisz mikrofon', kind: 'press', category: 'Dźwięk i mikrofon', short: 'Mikrofon', param: { label: 'Co zrobić', options: [...MUTE_SWITCH, ...HELD] } },
  muteProgram: { name: 'Wycisz program', kind: 'press', category: 'Dźwięk i mikrofon', short: 'Wycisz', param: { label: 'Program' } },
  soundDevice: { name: 'Zmień głośniki lub mikrofon', kind: 'press', category: 'Dźwięk i mikrofon', short: 'Dźwięk', param: { label: 'Urządzenie', initial: DEVICE_KINDS[0] } },
  sound: { name: 'Odtwórz dźwięk', kind: 'press', category: 'Dźwięk i mikrofon', short: 'Dźwięk', param: { label: 'Plik dźwięku', placeholder: 'np. C:\\Dźwięki\\fanfary.mp3' } },
  record: { name: 'Nagraj w OBS', kind: 'press', integration: 'obs', short: 'REC', param: { label: 'Co zrobić', options: OUTPUT_SWITCH } },
  stopSounds: { name: 'Zatrzymaj dźwięki', kind: 'press', category: 'Dźwięk i mikrofon', short: 'Cisza' },
  recordPause: { name: 'Wstrzymaj nagrywanie', kind: 'press', integration: 'obs', short: 'Pauza' },
  stream: { name: 'Stream w OBS', kind: 'press', integration: 'obs', short: 'LIVE', param: { label: 'Co zrobić', options: OUTPUT_SWITCH } },
  virtualCamera: { name: 'Wirtualna kamera OBS', kind: 'press', integration: 'obs', short: 'Kamera', param: { label: 'Co zrobić', options: OUTPUT_SWITCH } },
  replayBuffer: { name: 'Bufor powtórek', kind: 'press', integration: 'obs', short: 'Bufor', param: { label: 'Co zrobić', options: OUTPUT_SWITCH } },
  replaySave: { name: 'Zapisz powtórkę', kind: 'press', integration: 'obs', short: 'Powtórka' },
  scene: { name: 'Scena w OBS', kind: 'press', integration: 'obs', short: 'Scena', param: { label: 'Scena' } },
  sourceVisibility: { name: 'Pokaż lub ukryj źródło', kind: 'press', integration: 'obs', short: 'Źródło', param: { label: 'Scena' } },
  obsMute: { name: 'Wycisz źródło w OBS', kind: 'press', integration: 'obs', short: 'Wycisz', param: { label: 'Źródło dźwięku' } },
  obsStudio: { name: 'Tryb studia w OBS', kind: 'press', integration: 'obs', short: 'Studio', param: { label: 'Co zrobić', options: MODE_SWITCH } },
  obsPreview: { name: 'Scena w podglądzie OBS', kind: 'press', integration: 'obs', short: 'Podgląd', param: { label: 'Scena' } },
  obsTransition: { name: 'Przejście w OBS', kind: 'press', integration: 'obs', short: 'Przejście', param: { label: 'Przejście' } },
  obsFilter: { name: 'Włącz lub wyłącz filtr w OBS', kind: 'press', integration: 'obs', short: 'Filtr', param: { label: 'Źródło' } },
  obsMedia: { name: 'Steruj filmem w OBS', kind: 'press', integration: 'obs', short: 'Film', param: { label: 'Źródło' } },
  obsText: { name: 'Zmień napis w OBS', kind: 'press', integration: 'obs', short: 'Napis', param: { label: 'Źródło' } },
  obsRefresh: { name: 'Odśwież stronę w OBS', kind: 'press', integration: 'obs', short: 'Odśwież', param: { label: 'Źródło' } },
  obsCollection: { name: 'Kolekcja scen w OBS', kind: 'press', integration: 'obs', short: 'Kolekcja', param: { label: 'Kolekcja scen' } },
  obsProfile: { name: 'Profil OBS', kind: 'press', integration: 'obs', short: 'Profil', param: { label: 'Profil' } },
  obsScreenshot: { name: 'Zrzut obrazu z OBS', kind: 'press', integration: 'obs', short: 'Zrzut', param: { label: 'Co zapisać' } },
  obsSplit: { name: 'Podziel nagranie', kind: 'press', integration: 'obs', short: 'Podziel' },
  obsChapter: { name: 'Dodaj rozdział do nagrania', kind: 'press', integration: 'obs', short: 'Rozdział', param: { label: 'Nazwa rozdziału (niewymagana)' } },
  obsHotkey: { name: 'Skrót OBS', kind: 'press', integration: 'obs', short: 'Skrót', param: { label: 'Skrót' } },
  obsProjector: { name: 'Otwórz projektor OBS', kind: 'press', integration: 'obs', short: 'Projektor', param: { label: 'Co pokazać' } },
  obsStats: { name: 'Stan OBS', display: true, kind: 'press', integration: 'obs', short: 'Stan OBS', param: { label: 'Co pokazać', options: OBS_STATS } },
  haSwitch: { name: 'Włącz lub wyłącz urządzenie', kind: 'press', integration: 'home', short: 'Urządzenie', param: { label: 'Urządzenie' } },
  haRun: { name: 'Uruchom scenę lub skrypt', kind: 'press', integration: 'home', short: 'Scena', param: { label: 'Co uruchomić' } },
  haShow: { name: 'Pokaż stan urządzenia', display: true, kind: 'press', integration: 'home', short: 'Stan', param: { label: 'Co pokazać' } },
  haService: { name: 'Własna akcja Home Assistant', kind: 'press', integration: 'home', short: 'Dom', param: { label: 'Nazwa akcji' } },
  spotifyLike: { name: 'Polub utwór', kind: 'press', integration: 'spotify', short: 'Polub' },
  spotifyAdd: { name: 'Dodaj utwór do playlisty', kind: 'press', integration: 'spotify', short: 'Dodaj', param: { label: 'Playlista' } },
  spotifyRemove: { name: 'Usuń utwór z playlisty', kind: 'press', integration: 'spotify', short: 'Usuń' },
  spotifyPlay: { name: 'Włącz playlistę', kind: 'press', integration: 'spotify', short: 'Playlista', param: { label: 'Playlista' } },
  spotifyQueue: { name: 'Następny w kolejce', display: true, kind: 'press', integration: 'spotify', short: 'Następny' },
  spotifyDevice: { name: 'Zmień urządzenie Spotify', kind: 'press', integration: 'spotify', short: 'Urządzenie', param: { label: 'Urządzenie' } },
  spotifyPick: { name: 'Wybierz playlistę na Dialu', kind: 'press', integration: 'spotify', short: 'Playlisty' },
  claudeSession: { name: 'Sesja AI', display: true, kind: 'press', integration: 'claude', short: 'Sesja', param: { label: 'Która sesja', options: SESSION_PLACES } },
  claudeAnswer: { name: 'Odpowiedz AI', display: true, kind: 'press', integration: 'claude', short: 'Odpowiedź', param: { label: 'Która odpowiedź', options: ANSWER_PLACES } },
  claudePrompt: { name: 'Wyślij polecenie do Claude', kind: 'press', integration: 'claude', short: 'Polecenie', param: { label: 'Polecenie' } },
  claudePick: { name: 'Wybierz polecenie na Dialu', kind: 'press', integration: 'claude', short: 'Polecenia', param: { label: 'Polecenia' } },
  claudeStop: { name: 'Przerwij Claude', kind: 'press', integration: 'claude', short: 'Przerwij', param: { label: 'Która sesja', options: STOP_PLACES } },
  claudeNew: { name: 'Nowa sesja Claude', kind: 'press', integration: 'claude', short: 'Nowa sesja', param: { label: 'Folder projektu', placeholder: 'np. D:\\Projekty\\sklep' } },
  claudeLimit: { name: 'Limit AI', display: true, kind: 'press', integration: 'claude', short: 'Limit', param: { label: 'Który limit', options: LIMITS } },
  assistant: { name: 'Otwórz asystenta', display: true, kind: 'press', integration: 'claude', short: 'Asystent', param: { label: 'Który asystent', options: ASSISTANTS } },
  whatsappUnread: { name: 'Nieprzeczytane w WhatsApp', display: true, kind: 'press', integration: 'whatsapp', short: 'WhatsApp' },
  whatsappChat: { name: 'Napisz do osoby', kind: 'press', integration: 'whatsapp', short: 'Napisz', param: { label: 'Numer telefonu' } },
  whatsappKeys: { name: 'Skrót w WhatsApp', kind: 'press', integration: 'whatsapp', short: 'WhatsApp', param: { label: 'Co zrobić', options: WHATSAPP_KEYS } },
  twitchViewers: { name: 'Liczby z Twitcha', display: true, kind: 'press', integration: 'twitch', short: 'Widzowie', param: { label: 'Co pokazać', options: TWITCH_NUMBERS } },
  twitchChat: { name: 'Napisz na czacie Twitcha', kind: 'press', integration: 'twitch', short: 'Czat', param: { label: 'Wiadomość', placeholder: 'np. Zaraz wracam!' } },
  twitchClear: { name: 'Wyczyść czat Twitcha', kind: 'press', integration: 'twitch', short: 'Wyczyść' },
  twitchMode: { name: 'Tryb czatu Twitcha', kind: 'press', integration: 'twitch', short: 'Czat', param: { label: 'Tryb czatu' } },
  twitchAd: { name: 'Reklama na Twitchu', kind: 'press', integration: 'twitch', short: 'Reklama', param: { label: 'Długość', options: ADVERTS } },
  twitchMarker: { name: 'Znacznik w transmisji', kind: 'press', integration: 'twitch', short: 'Znacznik', param: { label: 'Opis (niewymagany)', placeholder: 'np. Dobra akcja' } },
  twitchClip: { name: 'Zrób klip na Twitchu', kind: 'press', integration: 'twitch', short: 'Klip', param: { label: 'Co zrobić z klipem', options: CLIP_LINKS } },
  twitchTitle: { name: 'Zmień tytuł i kategorię', kind: 'press', integration: 'twitch', short: 'Tytuł', param: { label: 'Tytuł transmisji' } },
  streamlabsRecord: { name: 'Nagraj w Streamlabs', kind: 'press', integration: 'streamlabs', short: 'REC', param: { label: 'Co zrobić', options: OUTPUT_SWITCH } },
  streamlabsStream: { name: 'Stream w Streamlabs', kind: 'press', integration: 'streamlabs', short: 'LIVE', param: { label: 'Co zrobić', options: OUTPUT_SWITCH } },
  streamlabsReplay: { name: 'Bufor powtórek w Streamlabs', kind: 'press', integration: 'streamlabs', short: 'Bufor', param: { label: 'Co zrobić', options: OUTPUT_SWITCH } },
  streamlabsReplaySave: { name: 'Zapisz powtórkę w Streamlabs', kind: 'press', integration: 'streamlabs', short: 'Powtórka' },
  streamlabsStudio: { name: 'Tryb studia w Streamlabs', kind: 'press', integration: 'streamlabs', short: 'Studio', param: { label: 'Co zrobić', options: MODE_SWITCH } },
  streamlabsTransition: { name: 'Przejście w Streamlabs', kind: 'press', integration: 'streamlabs', short: 'Przejście' },
  streamlabsScene: { name: 'Scena w Streamlabs', kind: 'press', integration: 'streamlabs', short: 'Scena', param: { label: 'Scena' } },
  streamlabsSource: { name: 'Pokaż lub ukryj źródło w Streamlabs', kind: 'press', integration: 'streamlabs', short: 'Źródło', param: { label: 'Scena' } },
  streamlabsMute: { name: 'Wycisz źródło w Streamlabs', kind: 'press', integration: 'streamlabs', short: 'Wycisz', param: { label: 'Źródło dźwięku' } },
  cameraSet: { name: 'Zapamiętane ustawienia kamery', kind: 'press', category: 'Multimedia', short: 'Kamera', param: { label: 'Kamera' } },
  undo: { name: 'Cofnij', kind: 'press', category: 'Edycja i tekst' },
  redo: { name: 'Ponów', kind: 'press', category: 'Edycja i tekst', param: { label: 'Skrót', options: ['Ctrl + Y', 'Ctrl + Shift + Z'] } },
  copy: { name: 'Kopiuj', kind: 'press', category: 'Edycja i tekst' },
  cut: { name: 'Wytnij', kind: 'press', category: 'Edycja i tekst' },
  paste: { name: 'Wklej', kind: 'press', category: 'Edycja i tekst' },
  zoomIn: { name: 'Powiększ', kind: 'press', category: 'Edycja i tekst' },
  zoomOut: { name: 'Oddal', kind: 'press', category: 'Edycja i tekst' },
  scrollUp: { name: 'Przewiń w górę', kind: 'press', category: 'Edycja i tekst', short: 'W górę' },
  scrollDown: { name: 'Przewiń w dół', kind: 'press', category: 'Edycja i tekst', short: 'W dół' },
  desktop: { name: 'Przełącz pulpit', kind: 'press', category: 'Okna i ekran', short: 'Pulpit', param: { label: 'Pulpit', options: ['Następny', 'Poprzedni', 'Pokaż pulpit'] } },
  screenshot: { name: 'Zrzut ekranu', kind: 'press', category: 'Okna i ekran', short: 'Zrzut', param: { label: 'Co zapisać', options: ['Wybrany fragment', 'Cały ekran do pliku', 'Aktywne okno do schowka'] } },
  lock: { name: 'Zablokuj komputer', kind: 'press', category: 'Komputer', short: 'Zablokuj' },
  sleep: { name: 'Uśpij komputer', kind: 'press', category: 'Komputer', short: 'Uśpij', param: { label: 'Sposób', options: ['Uśpij', 'Hibernuj'] } },
  monitorInput: { name: 'Wejście monitora', kind: 'press', category: 'Komputer', short: 'Wejście', param: { label: 'Wejście', initial: '1\n17\n' } },
  moduleLight: { name: 'Podświetlenie modułów', kind: 'press', category: 'Moduły i strony', short: 'Światła', param: { label: 'Co zrobić', options: LIGHT_CHANGES } },
  shutdown: { name: 'Wyłącz komputer', kind: 'press', category: 'Komputer', short: 'Wyłącz', param: { label: 'Co zrobić', options: LEAVE_WAYS } },
  placeWindow: { name: 'Ułóż okno', kind: 'press', category: 'Okna i ekran', short: 'Ułóż', param: { label: 'Miejsce', options: PLACES } },
  windowSet: { name: 'Zestaw okien', kind: 'press', category: 'Okna i ekran', short: 'Zestaw', param: { label: 'Okna w zestawie' } },
  windows: { name: 'Otwarte okna', kind: 'press', category: 'Okna i ekran', short: 'Okna' },
  tabs: { name: 'Karty przeglądarki', kind: 'press', category: 'Okna i ekran', short: 'Karty www' },
  windowView: { name: 'Okno programu', kind: 'press', category: 'Okna i ekran', short: 'Okno', param: { label: 'Program' } },
  peekWindow: { name: 'Podejrzyj okno', kind: 'press', category: 'Okna i ekran', short: 'Podgląd', param: { label: 'Program' } },
  screenPart: { name: 'Wycinek ekranu', display: true, kind: 'press', category: 'Okna i ekran', short: 'Wycinek', param: { label: 'Fragment' } },
  clips: { name: 'Ostatnio skopiowane', kind: 'press', category: 'Edycja i tekst', short: 'Schowek' },
  crank: { name: 'Korba', kind: 'press', category: 'Edycja i tekst', short: 'Korba' },
  away: { name: 'Ktoś przyszedł', kind: 'press', category: 'Komputer', short: 'Przerwa' },
  autoProfiles: { name: 'Automatyczna zmiana profili', kind: 'press', category: 'Moduły i strony', short: 'Auto', param: { label: 'Co zrobić', options: ['Przełącz', 'Włącz', 'Wyłącz'] } },
  nextTurn: { name: 'Następna funkcja pokrętła', knobOnly: true, kind: 'press', category: 'Moduły i strony', short: 'Zmień' },
  nightMode: { name: 'Tryb nocny', kind: 'press', category: 'Moduły i strony', short: 'Noc', param: { label: 'Co zrobić', options: ['Przełącz', 'Włącz', 'Wyłącz'] } },
  keepPlace: { name: 'Zapamiętaj miejsce', keyOnly: true, kind: 'press', category: 'Moduły i strony', short: 'Zapamiętaj' },
  otherSide: { name: 'Druga strona klawisza', keyOnly: true, kind: 'press', category: 'Moduły i strony', short: 'Odwróć', param: { label: 'Jak długo', options: SIDE_TIMES } },
  clipSave: { name: 'Zapisz klip z gry', kind: 'press', category: 'Multimedia', short: 'Zapisz klip', param: { label: 'Program nagrywający', initial: RECORDERS[0][0] } },
  profile: { name: 'Zmień profil', kind: 'press', category: 'Moduły i strony', short: 'Profil', param: { label: 'Profil' } },
  keyFolder: { name: 'Folder przycisków', kind: 'press', category: 'Moduły i strony', short: 'Folder', param: { label: 'Nazwa folderu' } },
  page: { name: 'Strona przycisków', kind: 'press', category: 'Moduły i strony', short: 'Strona', param: { label: 'Strona' } },
  screen: { name: 'Tylko wyświetlanie', display: true, menuOnly: true, kind: 'press', category: 'Czas i informacje', short: 'Ekran' },
  timer: { name: 'Minutnik', display: true, kind: 'press', category: 'Czas i informacje', param: { label: 'Czas', initial: '5' } },
  stopwatch: { name: 'Stoper', display: true, kind: 'press', category: 'Czas i informacje' },
  pomodoro: { name: 'Pomodoro', display: true, kind: 'press', category: 'Czas i informacje', param: { label: 'Czasy', initial: '25 5 15 4' } },
  weather: { name: 'Pogoda', display: true, kind: 'press', category: 'Czas i informacje', param: { label: 'Miejscowość' } },
  calendar: { name: 'Kalendarz', display: true, kind: 'press', category: 'Czas i informacje', param: { label: 'Adres kalendarza' } },
  webValue: { name: 'Wartość z adresu', display: true, kind: 'press', category: 'Czas i informacje', short: 'Wartość', param: { label: 'Adres' } },
  scriptValue: { name: 'Wartość z polecenia', display: true, kind: 'press', category: 'Czas i informacje', short: 'Wartość', param: { label: 'Polecenie PowerShell' } },
  gauges: { name: 'Wskaźniki na zmianę', display: true, kind: 'press', category: 'Czas i informacje', short: 'Wskaźniki', param: { label: 'Wskaźniki', initial: GAUGE_SET.join(' ') } },
  volume: { name: 'Głośność', kind: 'turn', category: 'Dźwięk i mikrofon', param: { label: 'Co regulować', options: ['Cały system', 'Aktywny program'] } },
  appVolume: { name: 'Głośność programu', kind: 'turn', category: 'Dźwięk i mikrofon', param: { label: 'Program' } },
  otherVolume: { name: 'Głośność pozostałych', kind: 'turn', category: 'Dźwięk i mikrofon', short: 'Pozostałe' },
  microphone: { name: 'Poziom mikrofonu', kind: 'turn', category: 'Dźwięk i mikrofon', short: 'Mikrofon' },
  brightness: { name: 'Jasność ekranu', kind: 'turn', category: 'Komputer', short: 'Jasność', param: { label: 'Który ekran', options: ['Wszystkie ekrany', 'Główny ekran', 'Ekran z kursorem'] } },
  monitorVolume: { name: 'Głośność monitora', kind: 'turn', category: 'Dźwięk i mikrofon', short: 'Monitor', param: { label: 'Który ekran', options: ['Wszystkie ekrany', 'Główny ekran', 'Ekran z kursorem'] } },
  moduleBrightness: { name: 'Jasność modułów', kind: 'turn', category: 'Moduły i strony', short: 'Moduły', param: { label: 'Co regulować', options: ['Ekrany i podświetlenie', 'Ekrany', 'Podświetlenie'] } },
  obsScenes: { name: 'Sceny OBS', kind: 'turn', integration: 'obs', param: { label: 'Które sceny', options: SCENE_PLACES } },
  obsVolume: { name: 'Głośność źródła w OBS', kind: 'turn', integration: 'obs', param: { label: 'Źródło dźwięku' } },
  streamlabsVolume: { name: 'Głośność źródła w Streamlabs', kind: 'turn', integration: 'streamlabs', short: 'Głośność', param: { label: 'Źródło dźwięku' } },
  camera: { name: 'Ustawienia kamery', kind: 'turn', category: 'Multimedia', short: 'Kamera', param: { label: 'Co regulować', initial: CAMERA_PARTS[0][1] } },
  haLevel: { name: 'Jasność lub poziom urządzenia', kind: 'turn', integration: 'home', short: 'Poziom', param: { label: 'Urządzenie' } },
  spotifyVolume: { name: 'Głośność urządzenia Spotify', kind: 'turn', integration: 'spotify', short: 'Głośność' },
  pageTurn: { name: 'Przewijanie stron', kind: 'turn', category: 'Moduły i strony', short: 'Strony' },
  tabTurn: { name: 'Wybór karty', kind: 'turn', category: 'Okna i ekran', short: 'Karty www' },
  spotifyBrowse: { name: 'Przeglądaj playlisty', kind: 'turn', integration: 'spotify', short: 'Playlisty' },
  claudeBrowse: { name: 'Przeglądaj sesje AI', kind: 'turn', integration: 'claude', short: 'Sesje' },
  assistantPick: { name: 'Wybierz asystenta', kind: 'turn', integration: 'claude', short: 'Asystent' },
  seek: { name: 'Przewijanie utworu', kind: 'turn', category: 'Multimedia', short: 'Czas', param: { label: 'Jeden krok obrotu', options: ['5 s', '10 s', '30 s'] } },
  turnInput: { name: 'Wejście monitora obrotem', kind: 'turn', category: 'Komputer', short: 'Wejście', param: { label: 'Wejścia', initial: '1\n17\n15' } },
  scroll: { name: 'Przewijanie', kind: 'turn', category: 'Edycja i tekst', param: { label: 'Kierunek', options: ['W pionie', 'W poziomie'] } },
  zoom: { name: 'Powiększenie', kind: 'turn', category: 'Edycja i tekst' },
  timeline: { name: 'Oś czasu', kind: 'turn', category: 'Edycja i tekst' },
  turnTrack: { name: 'Zmiana utworu', kind: 'turn', category: 'Multimedia', short: 'Utwór' },
  turnUndo: { name: 'Cofanie i ponawianie', kind: 'turn', category: 'Edycja i tekst', short: 'Cofanie' },
  turnDesktop: { name: 'Zmiana pulpitu', kind: 'turn', category: 'Okna i ekran', short: 'Pulpit' },
  turnKeys: { name: 'Dwa skróty', kind: 'turn', category: 'Edycja i tekst', short: 'Skróty', param: { label: 'Skróty' } },
};
export const actionName = (type: ActionType) => t(ACTIONS[type].name);
/** A function chosen by its name keeps that name. */
export const actionTitle = ({ type, icon, name }: Action): string => icon && name ? name : actionName(type);
export const ACTION_TYPES = Object.keys(ACTIONS) as ActionType[];

/** `name` is a category or an integration. The first category has everything but the integrations. */
export function inLibrary(type: ActionType, name: string): boolean {
  const { integration, category } = ACTIONS[type];
  if ([WORKS_WITH, SHARED_WITH].some((lists) => lists[name as IntegrationId]?.includes(type))) return true;
  return integration ? integration === name : name === CATEGORIES[0] || name === category;
}

export const KEY_COLORS: [string, string][] = [
  ['#f1eff7', 'Biały'], ['#a98bff', 'Fioletowy'], ['#5fb4ff', 'Niebieski'], ['#5fc78e', 'Zielony'], ['#f5b556', 'Żółty'], ['#f4525a', 'Czerwony'],
];
export const RECORD_COLOR = '#f4525a';

export const kindOf = (gesture: Gesture): ActionKind => gesture.startsWith('turn') ? 'turn' : 'press';

export function moduleOf(control: string): ModuleId {
  if (isDial(control)) return 'dial';
  if (control.startsWith('knob-')) return 'knobs';
  if (control.startsWith('fader-')) return 'faders';
  if (control.startsWith('roller-')) return 'roller';
  return 'keys';
}

export const moduleTitle = (name: string): string => { const number = numberOfModule(name); return `${MODULE_LABELS[kindOfModule(name)]}${number ? ` ${number + 1}` : ''}`; };

export function controlName(control: string): string {
  const part = partOf(control);
  return part?.module ? t('{0}, moduł {1}', usualName(controlOf({ ...part, module: 0 })), part.module + 1) : usualName(control);
}

function usualName(control: string): string {
  const index = control.split('-')[1];
  switch (moduleOf(control)) {
    case 'dial': return 'Dial';
    case 'knobs': return t('Pokrętło {0}', index);
    case 'faders': return `Fader ${index}`;
    case 'roller': return index === '1' ? t('Lewa rolka') : t('Prawa rolka');
    default: return t('Przycisk {0}', index);
  }
}

export function gesturesOf(control: string): [Gesture, string][] {
  switch (moduleOf(control)) {
    case 'keys': return [['press', t('Naciśnięcie')], ['double', t('Dwuklik')], ['hold', t('Przytrzymanie')]];
    case 'faders': return [['turn', t('Przesunięcie')]];
    case 'roller': return [['turn', t('Obrót')]];
    case 'knobs': return [['turn', t('Obrót')], ...[2, 3, 4].map((number): [Gesture, string] => [`turn-${number}` as Gesture, t('Obrót {0}', number)]), ['press', t('Naciśnięcie')], ['double', t('Dwuklik')], ['hold', t('Przytrzymanie')]];
    default: return [['turn', t('Obrót')], ['press', t('Naciśnięcie')], ['double', t('Dwuklik')], ['hold', t('Przytrzymanie')]];
  }
}

export const hasScreen = (control: string) => ['keys', 'dial'].includes(moduleOf(control));
export const isTimer = (action?: Action): action is Action => action?.type === 'timer' || action?.type === 'stopwatch' || action?.type === 'pomodoro';

/** The gesture a dropped or clicked action goes to, or undefined when it does not fit. */
export function gestureFor(control: string, type: ActionType, preferred?: Gesture): Gesture | undefined {
  const { kind, display, menuOnly, knobOnly, keyOnly } = ACTIONS[type];
  if (menuOnly || (knobOnly && moduleOf(control) !== 'knobs') || (keyOnly && moduleOf(control) !== 'keys') || (display && !hasScreen(control))) return undefined;
  const fitting = gesturesOf(control).map(([gesture]) => gesture).filter((gesture) => kindOf(gesture) === kind);
  return preferred && fitting.includes(preferred) ? preferred : fitting[0];
}

/** Shown on the dial while it has no action and no picture of its own. */
export const DIAL_IDLE_IMAGE = '/dial-idle.jpg';

/** Names of profiles, pages and macros. */
export type NameLookup = (type: 'profile' | 'page' | 'macro', id: string) => string | undefined;

/** `spotify.exe` or a full path as `Spotify`. */
export function programName(file: string): string {
  const name = file.replaceAll('"', '').split(/[\\/]/).pop()!.replace(/\.exe$/i, '').replace(/\.root$/i, '');
  return name.charAt(0).toUpperCase() + name.slice(1);
}

/** Shortcuts for turning left (or down) and right (or up), kept in one text as `[ | ]`. */
export function turnShortcuts(param = ''): [left: string, right: string] {
  const [left, right = ''] = param.split('|').map((text) => text.trim());
  return [left, right];
}

const soundName = (file: string) => file.replaceAll('"', '').split(/[\\/]/).pop()!.replace(/\.\w+$/, '');

/** Name of the scene or of the source. */
function obsTarget({ type, param }: Action): string | undefined {
  const [first, second] = obsParts(param);
  if (type === 'sourceVisibility' || type === 'obsFilter') return second;
  if (type === 'obsProjector') return t(first || PROJECTORS[0]);
  return ['scene', 'obsMute', 'obsVolume', 'obsPreview', 'obsTransition', 'obsMedia', 'obsText', 'obsRefresh', 'obsCollection', 'obsProfile', 'obsScreenshot', 'obsChapter', 'obsHotkey'].includes(type) ? first : undefined;
}

/** What the function is about in the camera, on Twitch or in Streamlabs. */
function streamTarget({ type, param }: Action): string | undefined {
  const [first = '', second = ''] = twitchLines(param);
  switch (type) {
    case 'camera': return t(cameraTurn(param).part);
    case 'cameraSet': return cameraSet(param).camera || undefined;
    case 'twitchMode': return t(first || CHAT_MODES[0]);
    case 'twitchTitle': return first.trim() || second.trim() || undefined;
    case 'streamlabsScene': case 'streamlabsMute': case 'streamlabsVolume': return first || undefined;
    case 'streamlabsSource': return second || undefined;
    default: return undefined;
  }
}

/** From the id, for a device that was typed and not chosen. */
function homeName({ type, param }: Action): string | undefined {
  const [id] = homeParts(param);
  return (type === 'haService' ? id : entityName(id)) || undefined;
}

/** The program that a command starts. A path with arguments has quotes. */
export const commandFile = (command: string) => /^"([^"]*)"/.exec(command)?.[1] ?? command.trim();

/** Opening it can start a program as well. */
export const canStart = (type: ActionType) => type === 'page' || type === 'keyFolder';

/** The action starts a program, which may already run. */
export const startsProgram = ({ type, start }: Action) => type === 'app' || (canStart(type) && Boolean(start));
/** What a new action for starting a program has. Older ones start it again, as before. */
export const goesToRunning = (type: ActionType): Pick<Action, 'running'> => type === 'app' ? { running: true } : {};

/** The program whose icon belongs to the action. */
export const programOf = (action?: Action): string | undefined => action && (action.type === 'windowView' || action.type === 'peekWindow' || (action.type === 'tabs' && action.param)) ? programOfWindow(action.param) : action && canStart(action.type) ? (action.start && commandFile(action.start)) || undefined : action && (action.type === 'app' || (action.type === 'game' && !action.param?.includes('://')) || action.type === 'appVolume' || action.type === 'muteProgram') && action.param ? commandFile(action.param) || undefined : undefined;

/** The home page of the website that the action opens. While the address is being typed, there may be none yet. */
export function siteOf(action?: Action): string | undefined {
  const text = action?.type === 'web' ? action.param?.trim() : undefined;
  if (!text) return undefined;
  try {
    const { protocol, hostname, origin } = new URL(text.includes('://') ? text : `https://${text}`);
    return /^https?:$/.test(protocol) && (text.includes('://') || hostname.includes('.')) ? origin : undefined;
  } catch { return undefined; }
}
/** Where the icon of the action comes from: a program or a website. */
export const iconSource = (action?: Action): string | undefined => programOf(action) ?? siteOf(action);

/** The old name does not belong to the new setting. */
export const withParam = ({ name: _, icon: _icon, ...action }: Action, param: string, name?: string): Action => ({ ...action, param, ...(name ? { name } : {}) });

/** The action and the one that takes turns with it. */
export const partsOf = (action?: Action): Action[] => action ? [action, ...(action.second ? [action.second] : [])] : [];
/** The first action is needed, the second one may go away. */
export function mapParts(action: Action, change: (part: Action) => Action | undefined): Action | undefined {
  const { second, ...first } = action;
  const next = change(first);
  const other = second && change(second);
  return next && { ...next, ...(other ? { second: other } : {}) };
}
/** Timers, folders and gauges belong to a control for good. */
export const canAlternate = (type: ActionType) => ACTIONS[type].kind === 'press' && !ACTIONS[type].display && !ACTIONS[type].knobOnly && !ACTIONS[type].keyOnly && type !== 'keyFolder' && type !== 'peekWindow';

/** Where one step more or less makes a difference. */
const BY_STEPS: ActionType[] = ['volume', 'appVolume', 'otherVolume', 'microphone', 'brightness', 'monitorVolume', 'moduleBrightness', 'obsVolume', 'streamlabsVolume', 'camera', 'haLevel', 'spotifyVolume', 'seek', 'scroll', 'zoom', 'timeline'];
/** Percent that one step changes at first, where the user can choose another one. The same numbers are in crates/action-engine. */
const USUAL_STEPS: Partial<Record<ActionType, number>> = { volume: 2, appVolume: 2, otherVolume: 2, microphone: 2, monitorVolume: 2, obsVolume: 2, streamlabsVolume: 2, spotifyVolume: 2, brightness: 5, camera: 5, moduleBrightness: 5, haLevel: 5 };
export const usualStep = (type: ActionType) => USUAL_STEPS[type];
export const STEP_SIZES = [1, 2, 3, 5, 10];
export const canSpeedUp = (type: ActionType) => BY_STEPS.includes(type);

export const pressesKeys = (type: ActionType) => type === 'keys' || type === 'turnKeys';

/** What `param` is the id of. */
const NAMED: Partial<Record<ActionType, Parameters<NameLookup>[0]>> = { profile: 'profile', page: 'page', keyFolder: 'page', macro: 'macro' };

export function paramText(action: Action, names: NameLookup): string | undefined {
  if (!action.param) return undefined;
  const named = NAMED[action.type];
  if (named) return names(named, action.param);
  if (action.name) return action.name;
  if (action.type === 'appVolume' || action.type === 'muteProgram') return programName(action.param);
  if (action.type === 'sound') return soundName(soundParts(action.param).file);
  if (action.type === 'scriptValue') return valueParts(action.param).address.slice(0, 60);
  if (action.type === 'gauges') return gaugeSet(action.param).map((metric) => t(METRICS[metric][1])).join(', ');
  if (action.type === 'turnInput') return turnInputs(action.param).inputs.map(inputName).join(' / ');
  if (action.type === 'windowView' || action.type === 'peekWindow') return programName(programOfWindow(action.param) ?? '');
  if (action.type === 'windowSet') return readSet(action.param).lines.map((line) => programName(keptWindow(line).program)).join(', ') || undefined;
  if (action.type === 'screenPart') { const { source } = readPart(action.param); return isScreen(source) ? t('Ekran {0}', source) : programName(source); }
  if (action.type === 'clips' || action.type === 'tabs' || action.type === 'pomodoro') return undefined;
  if (action.type === 'weather') return weatherParts(action.param).place || undefined;
  // The address of a calendar is private.
  if (action.type === 'calendar') return undefined;
  if (action.type === 'webValue') return valueName(action.param);
  if (action.type === 'text' || action.type === 'copyText') return action.param.trim().split('\n')[0].slice(0, 60);
  if (action.type === 'http') return requestServer(action.param) || undefined;
  if (action.type === 'whatsappChat') return numberEnd(chatParts(action.param).number);
  if (action.type === 'soundDevice') { const { first, second } = deviceParts(action.param); return [first, second].filter(Boolean).map(plainName).join(' / ') || undefined; }
  if (action.type === 'clipSave') { const { recorder, opens } = clipParts(action.param); return opens ? t('Folder z klipami') : t(recorder); }
  if (action.type === 'monitorInput') return inputNames(action.param) || undefined;
  if (action.type === 'turnKeys') return turnShortcuts(action.param).filter(Boolean).join(' / ');
  if (ACTIONS[action.type].integration === 'home') return homeName(action);
  if (action.type.startsWith('camera') || action.type === 'twitchMode' || action.type === 'twitchTitle') return streamTarget(action);
  if (ACTIONS[action.type].integration === 'streamlabs') return streamTarget(action) ?? (action.param === OUTPUT_SWITCH[0] || !ACTIONS[action.type].param?.options ? undefined : t(action.param));
  // An id says nothing to people.
  if (ACTIONS[action.type].integration === 'spotify') return undefined;
  if (ACTIONS[action.type].integration === 'obs') return obsTarget(action) || (action.param === OUTPUT_SWITCH[0] ? undefined : t(action.param));
  return ACTIONS[action.type].param?.options ? t(action.param) : action.param;
}

/** Colors of filled icons. */
const COMMON_COLOR = '#5fb4ff';
const TURN_COLOR = '#5fc78e';
const CATEGORY_COLORS: Partial<Record<NonNullable<ActionDefinition['category']>, string>> = { 'Edycja i tekst': '#f5b556', Multimedia: '#b48cff', 'Dźwięk i mikrofon': '#b48cff' };
/** Their icons keep the color that they had before these actions were moved to editing. */
const COMMON: ActionType[] = ['keys', 'text', 'copyText', 'clips', 'crank'];
const INTEGRATION_COLORS: Partial<Record<IntegrationId, string>> = { obs: '#ff7a80', home: '#41bdf5', spotify: '#1ed760', twitch: '#a970ff', streamlabs: '#80f5d2', claude: '#e58a5f', codex: '#e8e6ef', gemini: '#7aa2ff', whatsapp: '#25d366' };
const kindColor = (type: ActionType) => {
  const { integration, category, kind } = ACTIONS[type];
  if (integration && INTEGRATION_COLORS[integration]) return INTEGRATION_COLORS[integration];
  if (kind === 'turn') return TURN_COLOR;
  return (!COMMON.includes(type) && category && CATEGORY_COLORS[category]) || COMMON_COLOR;
};
export const keyColor = (action?: Action, look?: KeyLook): string => look?.color ?? (action?.type === 'record' ? RECORD_COLOR : action && look?.filled ? kindColor(action.type) : KEY_COLORS[0][0]);

/** Actions that show whether they are on. */
const WITH_STATE: ActionType[] = ['autoProfiles', 'nightMode', 'crank', 'record', 'recordPause', 'stream', 'virtualCamera', 'replayBuffer', 'scene', 'sourceVisibility', 'obsMute', 'obsStudio', 'obsPreview', 'obsTransition', 'obsFilter', 'obsMedia', 'obsCollection', 'obsProfile', 'mute', 'away', 'soundDevice', 'haSwitch', 'haRun', 'haShow', 'spotifyLike', 'spotifyPlay', 'spotifyDevice', 'twitchMode', 'twitchTitle', 'streamlabsRecord', 'streamlabsStream', 'streamlabsReplay', 'streamlabsStudio', 'streamlabsScene', 'streamlabsSource', 'streamlabsMute', 'shuffle', 'repeat'];
export const hasState = (action?: Action) => action !== undefined && (WITH_STATE.includes(action.type) || action.shows === true);

/** Caption shown on a key when the user has not typed one. */
export function defaultCaption(action: Action, names: NameLookup): string {
  const param = action.param?.trim();
  const short = t(ACTIONS[action.type].short ?? ACTIONS[action.type].name);
  const named = NAMED[action.type];
  if (named) return (param && names(named, param)) || short;
  if (action.type === 'sleep' && param) return t(param);
  if (action.type === 'shutdown') return param === LEAVE_WAYS[1] ? 'Restart' : t(param || short);
  if (action.type === 'placeWindow') return t(placeOnKey(action.param));
  if (action.type === 'windowView' || action.type === 'peekWindow') { const program = programOfWindow(action.param); return action.name || (program ? programName(program) : short); }
  if (action.type === 'tabs' || action.param === 'clear') return action.name || short;
  if (action.type === 'windowSet' || action.type === 'screenPart' || action.type === 'otherSide') return short;
  if (action.type === 'clipSave') return clipParts(param).opens ? t('Klipy') : short;
  if (action.type === 'soundDevice') return deviceCaption(action);
  if (action.type === 'monitorInput') { const { first, second } = monitorParts(param); return first && !second ? inputName(first) : short; }
  // Until there is a session or a question, the key says which one it is for.
  if (action.type === 'claudeSession') { const place = SESSION_PLACES.indexOf(param ?? ''); return place > 0 ? t('Sesja {0}', place) : short; }
  if (action.type === 'claudeAnswer') { const place = Math.max(0, ANSWER_PLACES.indexOf(param ?? '')); return place === ANSWER_PLACES.length - 1 ? t('W oknie') : t('Odp. {0}', place + 1); }
  if (action.type === 'whatsappKeys') return t(param || WHATSAPP_KEYS[0]);
  if (action.type === 'twitchViewers') return t(param || TWITCH_NUMBERS[0]);
  if (action.type === 'twitchMode') return t(CHAT_CAPTIONS[Math.max(0, CHAT_MODES.indexOf(twitchLines(param)[0]))]);
  if (action.type === 'camera') return streamTarget(action)!;
  if (!param) return short;
  if (action.name) return action.name;
  if (action.type === 'app') return commandFile(param).split(/[\\/]/).pop()!.replace(/\.(exe|lnk)$/i, '') || short;
  if (action.type === 'muteProgram' || action.type === 'appVolume') return programName(param);
  if (ACTIONS[action.type].integration === 'home' && action.type !== 'haService') return homeName(action) ?? short;
  if (action.type === 'claudePrompt') return promptParts(action.param).text.trim().split(/\s+/).slice(0, 4).join(' ') || short;
  if (action.type === 'claudeNew') return soundName(newSessionParts(param).folder.replace(/[\\/]+$/, '')) || short;
  const target = obsTarget(action) ?? (action.type === 'cameraSet' ? undefined : streamTarget(action));
  if (target) return target;
  if (action.type === 'sound') return soundName(soundParts(param).file) || short;
  if (action.type === 'scriptValue' || action.type === 'gauges' || action.type === 'turnInput') return short;
  return short;
}

export const INITIAL_STATUSES: DeviceStatus[] = [
  { id: 'base', label: 'Base 4×6', productId: 0x01F6, connected: false, supported: true, detail: 'Nie połączono' },
  { id: 'dial', label: 'IPS Dial', productId: 0x0206, connected: false, supported: true, detail: 'Nie połączono' },
  { id: 'knobs', label: '3 Knobs', productId: 0x0202, connected: false, supported: true, detail: 'Nie połączono' },
  { id: 'keys', label: '15 IPS Buttons', productId: 0x01FE, connected: false, supported: true, detail: 'Nie połączono' },
  { id: 'faders', label: '5 Faders', productId: 0x0200, connected: false, supported: true, detail: 'Nie połączono' },
  { id: 'roller', label: 'Dual Roller', productId: 0x0204, connected: false, supported: true, detail: 'Nie połączono' },
];

export function deviceStateLabel(device: DeviceStatus): string {
  if (device.state === 'error') return t('Wymaga uwagi');
  if (device.state === 'initializing') return t('Uruchamianie…');
  return device.connected ? t('Połączony') : t('Odłączony');
}

export function describeEvent(event: HardwareEventPayload): string {
  const index = event.controlIndex ?? '';
  const pressed = controlName(`${event.controlType === 'knobButton' ? 'knob' : 'button'}-${index}`);
  const turned = event.direction === 'clockwise' ? t('obrót w prawo') : event.direction === 'counterClockwise' ? t('obrót w lewo') : t('obrót, kierunek {0}', event.rawDirection ?? '?');
  switch (event.eventType) {
    case 'buttonPressed': return `${pressed}: ${t('naciśnięcie')}`;
    case 'buttonReleased': return `${pressed}: ${t('zwolnienie')}`;
    case 'faderValueChanged': return `Fader ${index}: ${event.value ?? 0}%`;
    case 'faderPosition': return `Fader ${index}: ${event.value ?? 0}% (${t('położenie po połączeniu')})`;
    case 'baseTurned': return event.direction === 'upright' ? t('Baza stoi na lewym boku') : t('Baza leży');
    case 'knobRotated': return `${controlName(`knob-${index}`)}: ${turned}`;
    case 'rollerRotated': return `${controlName(`roller-${index}`)}: ${event.direction === 'up' ? t('w górę') : t('w dół')}`;
    case 'dialRotated': return `Dial: ${turned}`;
    case 'dialButtonPressed': return `Dial: ${t('naciśnięcie')}`;
    case 'dialButtonReleased': return `Dial: ${t('zwolnienie')}`;
    default: return `${event.deviceId}: ${event.eventType}`;
  }
}
