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
| 0.27 | OBS Studio, the second part: see below |
| 0.28 | Windows audio devices and Voicemeeter |
| 0.29 | Home Assistant |

Version 1.0 follows OBS Studio and the local API, after tests by other users on their own hardware.

## OBS Studio

The connection uses the WebSocket server built into OBS Studio.

| Part | Actions | State |
|---|---|---|
| First (0.24) | Start and stop recording, pause and resume recording, streaming, virtual camera, scene, source visibility, audio mixer: volume and mute of a source on a fader, knob or key | Active scene, recording and streaming with their time, real level and mute of a source |
| Second (0.27) | Replay buffer and saving it, scene collection, OBS profile, media source, studio mode, transition and scene transition, filter, screenshot, splitting the recording file, chapter marker, refreshing a browser source, any OBS hotkey by its name, text of a source, projector | Preview and program scenes, dropped frames and other statistics, lights that follow the state |

## Later

- **Twitch**, which needs an account of the user: chat message, clearing the chat, followers-only, subscribers-only, emote-only and slow chat, shield mode, playing an ad, stream title and game, stream marker, creating a clip and opening the last one
- **Streamlabs Desktop**, through its local API with a token: recording, streaming, scene, source visibility, audio mixer, studio mode, transition
- Discord through its global shortcuts
- OSC, MIDI and MQTT, each separately and depending on requests
- Ready sets of actions for creative programs
- Plugins as separate processes, once the model of actions and states is stable

## Local API

Available since version 0.26 and described in [api.md](api.md). It is turned off by default, listens only on this computer and requires a token. It refuses requests from web pages and starts only macros and profiles that the user has already configured.

## Not planned for now

- Separate integrations for each lighting brand. Home Assistant and MQTT cover them together.
- A Spotify integration. Media keys and program volume cover most needs.
- Unofficial user tokens and other ways around the security of programs.

## Requests

Use the [integration request form](https://github.com/AzureVein/MasterHUB-X/issues/new/choose). A specific use, a link to an official API and an offer to test help the most.
