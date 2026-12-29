# Roadmap

The order shows priorities. It is not a promise, and versions have no dates. Changes that are already released are listed in the [changelog](../CHANGELOG.md).

## Principles

Every integration should provide three things:

1. **An action** that a key, knob, fader, roller or dial performs.
2. **A real state** shown on the screen or by the lights: on, off or unavailable. A state that is not known is not shown.
3. **Resilience**: the other program may be closed, started later or configured differently. MasterHUB X reconnects by itself and other functions keep working.

Open and local protocols come first. Integrations that need accounts, OAuth or the approval of a vendor come later. Passwords and tokens are stored outside of the profile and are never exported.

## Planned versions

| Version | Scope |
|---|---|
| 0.21 | Macros: several actions with waits, behavior after a failed step, recorded keys and clicks, repeating |
| 0.22 | Modules shown where they stand on the base, fader positions known right after the start, screens turned with the base, more editing and media actions, sounds, profiles from the original MasterHUB |
| 0.23 | Profile selected by the active program, monitor brightness, locking the computer and sleep |
| 0.24 | OBS Studio, the first part: see below |
| 0.25 | Rules: an action started by a program, a time, a reading or an event in OBS |
| 0.26 | Local API and an HTTP action |
| 0.27 | Profiles and programs: automatic backups with restoring, a default profile, profiles in groups with a search and a menu at the name, saving one profile to a file, a profile chosen by the title of a window, a list of installed programs with their icons, the icon of a program on a key, the volume of all other programs, the volume window of Windows. Working with controls: selecting a control by moving it, hold and double click on knobs and the dial, faster turning, reversed turning, moving, copying and pasting keys, a page copied from another one, a visible failure on the key, a condition for a step of a macro, a switch with two sets of steps, typing a text, F13–F24 on a list |
| 0.28 | Sound and states: choosing speakers and microphones, push to talk, cover, title and artist of the playing track, seconds in the timer, OBS replay buffer, headers in an HTTP request, monitor input, brightness of the screens and light effects as actions, lights that warn, screens turned off when the computer is idle or locked. Help without setting anything up, each part with its own switch: a free knob takes the volume of the program that plays, a held key lends its value to the dial, the dial shows what matters now (a call, a screenshot, a finished download, a timer, a new track), one key mutes the computer and hides the windows. Updates: checking and installing a new version, going back to the previous one, a list of changes, reporting a problem |
| 0.29 | Appearance and ready sets, in a section of the menu of their own: animated pictures, one picture on all 15 keys, ready styles, a separate look of an active function, ready profiles for programs, functions of programs chosen by name instead of a shortcut. Filled colored icons, names at knobs and rollers in the Studio, one search for everything (Ctrl+F), a change tried on the modules before it is kept, animated changes of pages and tracks (if the modules show them smoothly) |
| 0.30 | Themes: the background, the style of the keys, the look of the dial and the light in one, for a whole profile or for chosen pages and folders. A new layout of the window with one panel for the chosen control |
| 0.30.1 | Fixes: sound devices with the same name, modules dark while the computer sleeps or is off, darkening with a leaning base, a 12-hour clock, clear update messages, a log file and a slower pace of the keys after a disconnection |
| 0.31 | A short description of every action, shown when the pointer rests on it or it is reached with the keyboard. The same text stays in the panel of a control that uses the action, and the search looks through it. Home Assistant, with keys that follow the state of a device by their icon, text and color, and Spotify (liking a track and playlists). All of it is optional |
| 0.31.1 | The current track on one or many keys and on the dial, a list of functions on the page of every integration, looks of the notifications on the dial with a smooth countdown |
| 0.31.2 | More about music: the time and the like on the dial, seeking, shuffle, repeat, the next track of the queue, devices of Spotify and their volume, a ready music set, the looks of the notifications also for the volume |
| 0.31.3 | Playlists with covers on keys, choosing a playlist with the dial, the visibility of the cover and of each part of the current track on the dial |
| 0.31.4 | Claude: the state of Claude Code sessions, answering a question with a key, creating profiles and an assistant in the window. All of it is optional |
| 0.31.5 | Claude: a ready prompt and a new session on a key, the light of the base, the limit of the subscription, and commands allowed on the dial after reading all of them |
| 0.31.6 | A key that opens a page or a folder and starts a program, going to a program that already runs, choosing a prompt for Claude on the dial, interrupting Claude |
| 0.31.7 | Hiding a program with another press of its key, or going to its next window, a picture on the dial while nothing plays |
| 0.31.8 | One shared picture for moving keys, a click on a module opens its look or its light, signing in to Claude from its integration |
| 0.31.9 | All open sessions of Claude Code, signing out of Claude, a trial question, WhatsApp: chats, shortcuts and unread chats |
| 0.32.0 | Windows: open windows on the keys with live pictures, placing a window by pressing a key, sets of windows, a live part of the screen on a key, the last copied things, a look at another window while a key is held. Repeating with the dial: something done once on the keyboard is repeated by every step of the dial, and turning back undoes it. Turning the computer off, restarting it or signing out of Windows, with a countdown of 10 seconds that a second press cancels, and without closing programs by force |
| 0.33.0 | Screens for every day: weather, calendar, Pomodoro, time zones, a value from an address, the state of programs. Pinning copied things |
| 0.34.0 | Functions in eight groups, a page with all functions and their animations, start with Windows that survives an installation |
| 0.35.0 | Game mode, copying to the clipboard, a chosen page in macros and rules, a value from a command, colors and a bar for values, gauges in turn, live values in labels, two places on one clock, the size of a step, more options for sounds, open windows and the part of the screen, a pause of automatic profiles, a faster start with Windows |
| 0.36.0 | Living backgrounds that react to a press and to music, twelve new themes, a screen saver, lights in time with music, several functions on a knob, volume of a monitor, a guided test of the modules, icons of the original programs in the integrations |
| 0.37.0 | The rest of OBS Studio, thirteen realistic backgrounds, backgrounds with live data, sixteen new themes, looks that depend on a condition |
| 0.38.0 | Starting games with their covers, ready profiles for games, a ready set for OBS Studio, looks that depend on Home Assistant, copying a look, five realistic backgrounds, themes of the season |

Version 1.0 follows after more tests by users on their own hardware.

## OBS Studio

The connection uses the WebSocket server built into OBS Studio.

| Part | Actions | State |
|---|---|---|
| First (0.24) | Start and stop recording, pause and resume recording, streaming, virtual camera, scene, source visibility, audio mixer: volume and mute of a source on a fader, knob or key | Active scene, recording and streaming with their time, real level and mute of a source |
| Second (the replay buffer in 0.28, the rest in 0.37) | Replay buffer and saving it, scene collection, OBS profile, media source, studio mode, transition and scene transition, filter, screenshot, splitting the recording file, chapter marker, refreshing a browser source, any OBS hotkey by its name, text of a source, projector | Studio mode, filter, media source, scene collection and profile, preview and program scenes, dropped frames and other statistics, lights that follow the state |

## Later

- **Stream Deck plugins** with a library, and plugins in any language as separate processes
- **Screens**: a dial pet, small games
- **Appearance**: ready looks of the dial, Stream Deck icon packs
- **Profiles**: a profile for calls, a day mode, fitting a profile to the owned modules, a shared folder, a gallery, profiles made for installed programs, suggestions of actions, light on the key that is usually pressed next
- **Games**: more ready profiles and stores, a virtual joystick
- **Streaming**: Streamlabs Desktop, Twitch (needs an account of the user)
- **Other AI providers**: ChatGPT (Codex), Gemini (Antigravity) and Muse (Muse Code) next to Claude, both for notifications of their sessions and as the assistant. Each uses the official program of the provider and the account of the user
- **Hardware**: two modules of the same kind, starting again after a failure
- MIDI, OSC and MQTT, a wider local API, a command line
- macOS and Linux

## Local API

Available since version 0.26 and described in [api.md](api.md). It is turned off by default, listens only on this computer and requires a token. It refuses requests from web pages and starts only macros and profiles that the user has already configured.

## Not planned for now

- Separate integrations for each lighting brand. Home Assistant and MQTT cover them together.
- A light theme of the window, a start guide, and collecting data about the use of the application.
- Unofficial user tokens and other ways around the security of programs.

## Requests

Use the [integration request form](https://github.com/AzureVein/MasterHUB-X/issues/new/choose). A specific use, a link to an official API and an offer to test help the most.
