# Architecture

MasterHUB X consists of two processes: the desktop application and a separate HID transport. A failure in the transport does not close the application, which restarts it automatically. A third, very small process waits for the end of the application and brings it back after a failure, as described in [Coming back after a failure](#coming-back-after-a-failure).

```mermaid
flowchart LR
  M[MasterHUB modules] <-->|USB HID| T[hardware-transport-windows]
  T -->|events, JSON Lines on stdout| A[src-tauri]
  A -->|screens and lights, JSON Lines on stdin| T
  A --> E[action-engine] --> X[action-executor-windows]
  A --> O[obs-client] <-->|WebSocket| B[OBS Studio]
  A --> H[home-assistant] <-->|WebSocket| D[Home Assistant]
  A --> S[spotify-client] -->|HTTPS| W[Spotify Web API]
  A --> TW[twitch-client] -->|HTTPS| TA[Twitch API]
  A --> CC[cloud-client] -->|HTTPS| CA[Google Drive, OneDrive, Dropbox]
  A --> SL[streamlabs-client] -->|WebSocket| SD[Streamlabs Desktop]
  C[Claude Code, Codex, Antigravity] -->|hooks and MCP| K[the same program without a window] -->|named pipe| A
  P[Other programs] -->|HTTP on 127.0.0.1| L[local-api] --> A
  A <-->|Tauri commands and events| U[src: React UI]
```

| Part | Responsibility |
|---|---|
| `crates/hardware-protocol` | Decodes input reports and builds the permitted output reports |
| `crates/hardware-core` | Keeps a separate decoder state for each device |
| `crates/hardware-transport-windows` | Opens HID devices, handles hot-plug, reads input, sends screens and lights |
| `crates/usb-ports-windows` | Finds the USB ports that lead to a device |
| `crates/system-readings-windows` | Reads the use and temperatures of the computer |
| `crates/action-engine` | Selects the action for a press, double click, hold, turn or fader movement, runs macros and decides when a rule starts. Independent of Windows and of the hardware |
| `crates/action-executor-windows` | Performs actions in Windows |
| `crates/obs-client` | Connects to OBS Studio, follows its state and sends commands. Independent of Windows and of the UI |
| `crates/home-assistant` | Connects to Home Assistant, follows the chosen entities and sends commands. Independent of Windows and of the UI |
| `crates/spotify-client` | Signs in to Spotify and sends commands to its Web API. Independent of Windows and of the UI |
| `crates/twitch-client` | Signs in to Twitch, follows the channel of the user and sends commands. Independent of Windows and of the UI |
| `crates/streamlabs-client` | Connects to Streamlabs Desktop, follows its state and sends commands. Independent of Windows and of the UI |
| `crates/claude-link` | Follows the sessions of Claude Code, prepares its hooks, answers its questions, describes the tools for profiles and reads the conversation of the assistant. Independent of Windows and of the UI |
| `crates/local-api` | Lets other programs on the computer start macros and profiles. Independent of Windows and of the UI |
| `crates/live-scenes` | Draws the moving backgrounds from their settings and the time. Independent of Windows and of the UI |
| `crates/realistic-scenes` | Draws the realistic backgrounds with shaders on the graphics card, in OpenGL 3.3 without a window. Its pictures of color, light and depth were computed for this project |
| `src-tauri` | Supervises the transport and connects events, actions and the UI |
| `src` | User interface |

## Input

Each HID device has at most one worker thread. A supervisor checks the device list every second, starts a worker for a new device and retries failed ones with an increasing delay. A failure of one module does not affect the others.

The transport also sends the place of each module on the base (`place` in its status), the fader positions read after connecting (`faderPosition`) and the position of the base (`baseTurned`). They only change the view and never start an action. When the screens match the modules, `src/orientation.ts` adds the turn of each module to the view, and the stored profile stays unchanged.

Actions run in the Rust process, so they also work while the window is minimized.

## Output

The UI draws the key and dial screens as RGBA pixels. `src-tauri` encodes them as JPEG and keeps the latest picture, light and brightness for each target. The transport keeps the same state and sends only what has changed. After a module is reconnected or the transport is restarted, the complete state is sent again.

Light effects are calculated twice from the same formulas: in the transport for the modules (`lights.rs`) and in the UI for the preview (`light.ts`). `tests/light-colors.json` keeps both in agreement. The transport calculates them so that effects continue while the window is minimized.

A separate thread (`src-tauri/src/levels.rs`) reads the volume controlled by each knob about eight times a second. Changes go to the transport for the lights and to the UI for the preview. The thread sleeps when no knob controls a volume.

Windows announces sleep and the end of the session to `crates/action-executor-windows/src/power_events.rs`. `Outputs::sleep` then sends black pictures and the effect "off" and keeps every later change to itself until `Outputs::wake`. The end of the session is acted on at `WM_QUERYENDSESSION`, because the window library ends the process at `WM_ENDSESSION`; when another program stops the shutdown, the modules light up again. The application asks Windows to be told before its transport, which would otherwise be closed too early.

The keys may disconnect under a heavy load, although no cause has been proved. When more than two keys move, `Player::due_panel` therefore draws all 15 keys on one picture, with the still ones taken from `Turner::stills`, and sends it at most every 40 ms. A key gets a picture of its own again with the next `Outputs::set_line`. When a picture for the keys times out, the transport sends `KeysStuck`, and `Player::hold_keys` stops the motion on the keys until the application is started again.

## Several bases and modules of one kind

Windows gives every module and base its own number. `crates/usb-ports-windows` reads the USB controller, the chain of ports and the serial number of each. A module belongs to the base whose hub is on its chain. Only a hash of the serial number (`unit`) leaves the transport, so the number itself is never stored or logged.

The transport gives each module of a kind a seat from 0 to 7 (`seats.rs`). The first one keeps the old names (`keys`, `button-1`), and the next ones go on with the numbers: `keys.2` has `button-16` to `button-30`, and the second dial is `dial-2`. A seat stays with its module until the transport ends.

A profile knows only its own base, so its names start again on every base. `src/hubs.ts` keeps the known bases with their modules and translates the names of a profile into the names of the transport and back. A module that is away keeps its place, and a new one of the same kind takes the first place whose module is away. `src/deck.ts` joins the profiles of all bases into one for the actions, while screens, lights and brightness are prepared for each base. With one base nothing is translated.

The first base uses the active profile. Another base follows it, page aside, until it gets a profile of its own. Profiles that switch by themselves change the first base and those that follow it. A list, such as the open windows, opens on the module that asked for it. News appear on the dial that was used last or on the base chosen for them.

The transport measures how long a module takes a picture of all its keys and tells it as `Pace`. When that is longer than usual, for example with several modules on one cable, `Player::set_pace` makes fewer pictures.

`src/severalKeys.ts` gives a change of the look of one key to other chosen keys.

## Background work

`src-tauri/src/background.rs` owns the icon next to the clock. Closing the window only hides it, so the WebView stays loaded and keeps drawing the screens. The UI sends the list of profiles for the menu, and a choice in the menu returns as the `action-switch-profile` event, the same one that a key uses.

The WebView does not notice that its window is hidden, and would go on drawing the moving previews. `background.rs` therefore sends `window-away`, and the previews ask `src/seen.ts` whether anybody can see them. The pictures for the modules come from other threads and do not stop.

Until the UI has started, closing the window ends the application, so a broken UI cannot keep it running.

Start with Windows is a task of Task Scheduler, made by `crates/action-executor-windows/src/sign_in.rs` for the current user, with the `--background` argument and a delay of 2 seconds. Programs in the `Run` key of the registry start one after another and can wait for more than a minute. An entry of an older version in this key moves to the task at the first start. The window is created hidden and is shown only without this argument. The setting is read from Windows, including a task that the user has turned off. The uninstaller removes the task, but not during an update. The choice is also kept in `autostart.json`, together with the time of the installation, and the task comes back at the first start after a new installation. A task removed without a new installation does not come back.

## Coming back after a failure

`src-tauri/src/guard.rs` starts the program once more with `--guard`. This process has no window and only waits for the end of the application. The exit code tells it what has happened: a fault in the program or in a driver has a code from the range that Windows keeps for errors. Closing the application, ending it in Task Manager, an update and the end of the session have other codes, and then the guard ends too. After a failure it writes a line to the log, waits 2 seconds and starts the application again, with the window only if it was open. The third start within ten minutes is the last one. A development build has no guard.

The application ends itself with a code of failure when it cannot go on:

- A thread started with `guard::vital` has broken. These are the threads for the actions, the screens, the readings and the rules, without which the application would run and do nothing.
- The process of the page has ended for the fourth time within ten minutes, or all of WebView2 has ended. Before that, the page is only loaded again.
- The page has not answered the `page-works` event for about 80 seconds. A page that has not started yet is not asked, and the time when the computer sleeps does not count.

An error while drawing the UI loads the page again, at most once in ten minutes.

A driver of the graphics card can end the whole program while it prepares a realistic background. `crates/realistic-scenes/src/trouble.rs` notes this work in `graphics.txt` while it runs. A scene found there after two failures is left alone until the next version, and the simpler background is shown instead.

## Macros

Macros are stored next to the profiles under `masterhubx.macros.v1` and are shared by all of them. A `macro` action keeps the id of the macro.

`crates/action-engine/src/macros.rs` decides which step is due and never performs anything itself, so it is tested without Windows. `src-tauri/src/actions.rs` performs the steps on the action thread. A step that may take long, such as opening a program, runs on its own thread, and the next step starts after its result. There are at least 50 ms between two steps.

A running macro uses a copy of its steps, so editing does not change it. Removing the macro stops it. A macro cannot contain another macro, a timer or a key folder, and it opens only pages that exist in every profile.

A step can have a condition (`crates/action-engine/src/condition.rs`). The engine asks about it only when the time of the step comes, through the `World` trait, and `src-tauri/src/actions.rs` answers. A step whose condition does not hold is left out. A fact that is not known does not hold, and OBS without a connection counts as not recording and not streaming.

The `macros-running` event tells the UI which macros run.

A recording is one step. `crates/action-executor-windows/src/record.rs` captures it with low-level keyboard and mouse hooks, which exist only while the user records. It ends with the button, with Ctrl + Shift + F9, after 3000 events or 10 minutes, and when the window is hidden. Keys are recorded in every program, and clicks only in the recording field, whose place the UI sends with `set_recording_area`. Clicks have no position. Input sent by the application itself is left out. Every event is sent to the UI at once with `recording-event`. The window does not register for raw input (`DeviceEventFilter::Always`), because Windows would then not call the keyboard hook while the window is active. `crates/action-engine/src/recording.rs` then removes presses without a release and releases without a press. The recorded times are always kept, so a fixed time can be turned off again.

`src/recording.ts` turns the events into the list that the user edits. A press and its release are replaced and removed together, so an edited recording never leaves a key held down. Windows repeats the press of a held key. The list hides these repeats and counts their time into the next position.

A recording is played on its own thread, because the action thread is not exact enough for short times. The thread checks every 20 ms whether the macro was stopped, and at the end it releases everything that is still held down. A macro with a single recording repeats inside this thread. Ctrl + Shift + F9 is registered in Windows only while a macro runs.

## Gestures and two actions in turns

The engine counts the time between two turns of the same control. Turning with the `fast` option is multiplied, and `reverse` changes its sign.

An action may contain a `second` one. The engine remembers which of them comes next for each control and action, also when another page or profile is open, and forgets it when the application closes. The `actions-switched` event tells the UI, and `src/alternate.ts` prepares the page as the next press sees it. Only the screens use this page. Editing works on the stored profile.

`action-error` marks the key for five seconds.

## Icons of programs and websites

`src/programIcons.ts` gives the icon of the program or of the website that an action opens, unless the user has chosen another icon or a picture. Program icons are read from Windows. `site_icon` in `crates/action-executor-windows/src/web.rs` reads the home page of the website, follows its `icon` and `apple-touch-icon` links and falls back to `/favicon.ico`. The rest of the address is never requested, because reading it could start something. No other service takes part. The WebView decodes the file, puts a dark sign on a white background and keeps a PNG picture for 30 days in `masterhubx.siteIcons.v1`. The setting `siteIcons` turns these requests off.

## Profiles activated by programs

A profile keeps the file names of its programs (`programs`), and a program belongs to only one profile. `src-tauri/src/foreground.rs` checks the window in front five times a second and sends the `active-program` event when another program stays there for two checks. The taskbar, the list of windows and the Start menu are left out. The thread sleeps when no profile has a program.

`src/programProfiles.ts` decides which profile and which page of the keys to open. The profile from before returns with a program that has no profile of its own, but a profile chosen by the user in the meantime stays. After the window of MasterHUB X was in front, the same program counts as a new one.

## Rules

Rules are stored under `masterhubx.rules.v1` and are shared by all profiles. The UI sends only those that are turned on and complete (`set_rules`), with limits converted to the units of the readings (`src/rules.ts`).

`crates/action-engine/src/rules.rs` gets the known facts about the computer and OBS and decides which rules start. It is tested without Windows. Each rule keeps its last known state and starts only when this state changes from false to true, so nothing starts because of what was there before. An unknown fact changes nothing. A reading has to stay over the limit for the chosen time, and the rule can start again after the value has been back for at least 10 seconds. A rule that starts more than five times in ten seconds rests for a minute.

The thread in `src-tauri/src/rules.rs` collects only the facts that the rules need: the window in front five times a second, and the clock, the readings and the list of programs once a second. OBS tells about its changes by itself. Without any rule the thread sleeps. The action starts on the action thread in the same way as a step of a macro. A rule never stops a macro that already runs.

The UI follows the `rule-started`, `rule-problem` and `rule-readings` events.

## Local API and HTTP requests

`crates/local-api` is a small HTTP/1.1 server without other libraries: one request for each connection, at most 16 connections, 8 KB of headers and 5 seconds for a request. `routes.rs` first checks where the request comes from, then the token, and only then looks at the command. The commands and the rules are described in [api.md](api.md). The `Host` trait gives it exactly what may be started, so it cannot perform a freely chosen action.

`src-tauri/src/api.rs` keeps the token in the Windows Credential Manager and starts the server again after every change of the port or the token. The profiles come from the menu next to the clock, the names of macros from `set_api_macros`, and running macros from the action thread.

The `http` action keeps the method, the address and the content in one text, in this order, in lines. `crates/action-executor-windows/src/web.rs` sends it with WinHTTP on its own thread. Only the status of the answer counts. Messages leave the address out, because it may contain a secret.

## Screen brightness

`crates/action-executor-windows/src/brightness.rs` works on its own thread, because a monitor needs over 100 ms for one change. Movements that come in the meantime are joined. The built-in screen is set through WMI (`WmiMonitorBrightnessMethods`), the others through DDC/CI. A known level is used for three seconds and then read again, because the buttons of the monitor may change it. The volume of the speakers in a monitor goes the same way, with the DDC/CI code `62`.

The engine knows one function of turning for each control. `src/knobTurns.ts` keeps which function of a knob works now and gives the engine a profile with only this one. The `nextTurn` action reports the knob to the UI, which goes to the next function.

During the test of the modules (`src/trials.ts`) the native part passes hardware events only to the window, so no action runs. The window ends the test when it leaves the page and when it is loaded again.

## OBS Studio

`src/integrations.ts` lists the integrations. An action names its integration in `src/model.ts`, and the action library shows it only on the list of that integration.

`crates/obs-client` speaks version 5 of the obs-websocket protocol on its own thread. `link.rs` keeps the connection: it tries again every three seconds while OBS is closed, and stops trying after a refused password until the user changes it. `state.rs` turns answers and events into one `Snapshot`, and a task into a request. The tests of the crate use a small server instead of OBS. A later integration should be a separate crate of the same shape.

`src-tauri/src/obs.rs` sends every new snapshot to the UI as the `obs-state` event. The UI (`src/obs.ts`) decides from it what the screens show: `on`, `off` or `missing`. A state changes only after OBS confirms it.

A fader moves faster than OBS answers, so only one volume request per source waits at a time, and the newest level follows it. Percent are converted with a cubic curve, so half of the way sounds about half as loud.

The address is a setting of the application. The password goes from the window to the Windows Credential Manager (`crates/action-executor-windows/src/secret.rs`), and no command returns it.

## Home Assistant

`crates/home-assistant` has the same shape as `obs-client`. It uses the WebSocket API with a long-lived token. A connection that is closed comes back after five seconds, and a refused token is not tried again until the user changes it, because Home Assistant may block the address. The certificate of an `https` address is checked by Windows.

The UI (`src/home.ts`) collects the entities used by all profiles, macros and rules and asks the crate to follow only these (`subscribe_entities`). Their states come as the `home-state` event. The list of everything that can be chosen comes separately as `home-entities`.

An action keeps the id of the entity in `param` and its friendly name in `name`. A fast fader sends only its newest level, like in OBS Studio.

## Spotify

`crates/spotify-client` signs in with the authorization code flow and a proof key (PKCE), so the application needs no secret. `sign_in.rs` listens on `127.0.0.1:43125` only until the browser comes back, and accepts only the answer with its own random state. Requests, secrets and the browser come through the `Outside` trait, which `src-tauri/src/spotify.rs` implements with Windows. The tests use a fake one and never reach Spotify.

The window tells what its screens and controls need (`Wanted`: the like, the queue, the device, the playlist). Only that is asked about: every 30 seconds and after a new track or another order that Windows reports. A device is stored as its id and its name in two lines of `param`, because Spotify does not promise that the id stays the same. Movements of the volume are joined and sent at most four times a second, and the state has the new level at once. After an answer with the code 429 nothing is sent for as long as Spotify asks.

Covers of playlists are loaded by `get_spotify_cover` only over HTTPS and only from the picture servers of Spotify, without the access token. The window makes them as small as the screen of the dial, loads at most four at once and refreshes them after a day (`src/playlistCovers.ts`). The addresses that Spotify gives stop working within a day, so they are not stored. While a playlist is chosen with the dial, the dial is a guest of the window in the same way as during a notification (`src/usePlaylists.ts`).

## Twitch

`crates/twitch-client` signs in with the device code flow, so the application needs no secret and no address to come back to. The browser shows a page of Twitch and the window shows the same code. Twitch gives an app of the public type refresh tokens that work once, so a new one is stored in Windows before the old one is forgotten. An app of the confidential type would stop working after a few hours; the first renewal happens right after signing in and tells about it at once. As with Spotify, requests, secrets and the browser come through the `Outside` trait, and the tests use a stand-in.

The window tells what its screens need (`twitchWanted` in `src/twitch.ts`), and only that is asked about every 30 seconds. A clip is not ready at once, so its end is checked without holding other commands.

## Streamlabs Desktop

`crates/streamlabs-client` talks JSON-RPC over the WebSocket server that Streamlabs offers for its remote control, on this computer only. Streamlabs is made from OBS Studio, so `src/streamlabs.ts` turns its state into the one of OBS, and both show the same things. Movements of a fader are joined and only the last level waits.

## Camera

`crates/action-executor-windows/src/camera.rs` sets the camera through its driver (`IAMCameraControl` and `IAMVideoProcAmp`) on a thread of its own, which does not turn its light on. The preview opens the camera in the shared mode, so that a call keeps its picture, and ends 4 seconds after the last turn. The pictures go to the window as events and stay in memory.

## Claude

Claude Code starts `masterhub-x-app.exe` in one of three ways without a window (`serve_claude` in `src-tauri/src/claude.rs`): `--claude-event` as a hook, `--claude-status` as its status line, and `--claude-tools` as an MCP server on the standard input and output. All of them only pass one line to the running application through a named pipe (`crates/action-executor-windows/src/pipe.rs`) and wait for one line back. The pipe is named after the identifier of the application, belongs to the user and refuses other computers. When the application does not run, the hook ends at once without a word, so Claude Code works as usual. A hook always ends with the code 0, because another code could stop a tool.

- **Sessions** (`crates/claude-link/src/sessions.rs`): a hook tells the event, the folder and the process of Claude Code. The text of the prompt is not passed on. A closed terminal does not say anything, so every five seconds the processes of the known sessions are checked. At the same time the list that Claude Code keeps in `sessions/<process>.json` in its folder is read, because a session that waits sends no events and would stay unknown after a start of this program. The format of these files is not documented, so a file that cannot be understood is left out. Events decide about the state of a session that has sent any, and only the end of its work is taken from the list. The other files in that folder hold secrets of Claude Code and are never opened.
- **Settings of Claude Code** (`hooks.rs`): the file `settings.json` is read each time and is the only truth about what is turned on. Changing it keeps everything else, leaves a copy next to it and replaces the file at once. A file that cannot be read is never written.
- **Questions**: only questions with one answer to choose, and permissions for tools that read (`Read`, `Glob`, `Grep`, `LS`, `WebSearch`). They wait 60 seconds, or share 130 seconds when several come at once, and only while there is a module to answer on and the user is at the computer. When Claude stops waiting, the pipe closes and the question disappears. An answer in the first 600 ms is left out, because it was meant for what the screen showed before.
- **Commands** (`Bash` and `PowerShell`) need a setting of their own and a working dial, and wait 60 seconds. The dial shows the exact text of the command, without the description, which Claude writes itself. The window tells when the last page was shown (`claude_question_read`), and before that the native part refuses to allow. A command longer than 400 characters, with characters that are not seen, or with settings that the dial does not show, never gets there.
- **Prompts** go only to a session that is ready or has finished: while Claude asks for a permission, Enter would give it. For a session in a terminal the program starts itself with `--claude-type`, joins the console of that session and writes into its input (`console.rs`), so the window does not have to be in front. In the Claude app the text is typed into the window without Enter.
- **Interrupting** writes Escape into the console in the same way (`--claude-stop`), only for a working session in a terminal, because Escape refuses a permission. Claude Code does not report it, so the state is changed here.
- **New sessions** use the documented link `claude://code/new` or start Claude Code in the folder. Only folders of this computer are taken.
- **Limits** (`limits.rs`) come from `rate_limits` in the input of the status line and from `rate_limit_event` in the stream of the assistant. Nothing is asked with the account of the user, and the numbers are kept only in memory.
- **Tools** (`mcp.rs` describes them and `src/claudeTools.ts` performs them in the window, which owns the profiles). A call with any mistake changes nothing. Programs have to come from the list of installed ones. Functions that run scripts, send requests, call services or give prompts can be set only by the user, and texts typed by keys and prompts are not shown to Claude. Every change goes through the same undo as a change of the user.
- **Other providers** (`others.rs`): Codex and Antigravity call the same hook with the name of the provider after the pipe. Their events get the names of Claude Code, so one list holds all sessions. Codex keeps its hooks in `hooks.json` in its own folder and the user has to trust them there with `/hooks`. Its permissions are answered like those of Claude Code. Antigravity keeps them in `~/.gemini/config/hooks.json`, expects `{}` as the answer and has no event for a permission. Prompts and interrupting are only for Claude Code, because the others may take a fast text for a pasted one. Codex is found as a command, or inside its application from the Store, whose folder the list of packages in the registry tells. The application of Antigravity has no command in it, so it gives only the state of its sessions, and the user signs in there.
- **The assistant of another provider** is one process for each message, which goes on with the same conversation: `codex exec --json` in a read-only sandbox without its shell, or `agy` with commands and writing of files denied. Both get only the tools of this application. Choosing another provider starts a new conversation with the next message.
- **The avatar of Muse** (`muse.rs` in `action-executor-windows`, `src/avatar.ts`): the place of the largest avatar is asked from the accessibility tree of the window, and only that part is recorded. The window with the avatar for sharing has it moving. The loop is cut where the picture comes back to itself and becomes an animated WebP file.
- **Turning pages** (`pageTurn`): the engine gives `next`, `previous` or `at-NN` for a fader, and `targetPage` in `src/keyPages.ts` finds the page. An open list turns its own pages first.
- **The other side of a key** (`src/sides.ts`): its look is kept under `button-1:back`. While the key is turned over, `turnedOver` puts that look in the place of the usual one, so everything that draws a key works for both sides.
- **An empty key that keeps the place** (`place.rs` in `action-executor-windows`, `src/keepPlace.ts`): the window gives the engine a hidden action for the hold of every empty key. The address comes from the accessibility tree of the browser. Private windows, pages of the browser itself and addresses with a password are left out. Nothing is read until a key is held.
- **Clips** (`saved_clip.rs`): the shortcut of the recorder is pressed, and the key says that the clip is saved when a new video file is in the folder and has stopped growing. OBS Studio tells the path of its replay itself.
- **Night mode** (`src/night.ts`): a switch by hand holds until the next hour of the plan. The usual levels are multiplied, and the theme for the night takes the place of the one of the profile without changing it.
- **Fitting to the modules** (`src/fitModules.ts`): what is turned goes to a free element of the same job, and volume may become two keys. Nothing is taken from the profile, so it still works after the missing module is connected.
- **Suggestions** (`src/suggest.ts`) come from the rules in the file, from what the profile already has and from the program it belongs to. No service is asked.
- **The next key** (`src/nextKey.ts`): the application counts which key was pressed within 30 seconds after another key, a program or a call. It lights the key after three such times that make at least half of all. Keys are kept as marks without their texts, in the file `next`.
- **Cloud storage** (`src/shared.ts`, `src-tauri/src/cloud.rs`, `crates/cloud-client`): the user signs in to Google Drive, OneDrive or Dropbox in the browser (OAuth with a proof key, the answer comes to `127.0.0.1:43126`), and the token is kept in the Windows Credential Manager. The permissions cover only what the application has made: files in the folder `MasterHUB X` on Google Drive, and the application folder of the two others. The account is asked every 30 seconds and shortly after a change. Every profile is one file with the macros and themes it uses. The state from the last look tells which side has changed. When both have, both versions stay. A missing file never deletes a profile; only a file named `gone-`, written when the user deletes a profile, does. The settings and the rules are one file named `settings`, each compared on its own. When both sides have changed, the settings of the cloud win and the rules are joined. Passwords, connections with other programs and the arrangement of the bases stay on the computer (`OWN_SETTINGS` in `src/storage.ts`).
- **The gallery** (`gallery/`, `src-tauri/src/gallery.rs`): files from this repository, written by `scripts/gallery.mjs` and read only when the gallery is open. The address is fixed in the native part.
- **Limits of ChatGPT** come from `codex app-server`, which is started for a moment every five minutes while something on the modules shows them.
- **The assistant** (`talk.rs`) is Claude Code in its headless mode, without its own tools and without the settings of the user. Its calls carry a random key, so the tools work for it also when they are turned off for other sessions.

## WhatsApp

`crates/action-executor-windows/src/whatsapp.rs` uses only what WhatsApp and Windows offer to every program. A chat is opened with the link `whatsapp://send`, or with the documented `https://wa.me` when the app is missing. The text waits in the message box, and the program never sends it. A phone number has to start with the code of a country, so that the chat of somebody else does not open. Shortcuts come from the [help pages of WhatsApp](https://faq.whatsapp.com/6204576529560565) and are pressed only when its window is in front. Blocking a person is left out on purpose.

The number of unread chats is read from the button of the app on the taskbar through UI Automation, every three seconds and only while a screen or the page of the integration shows it. Unofficial libraries that sign in as WhatsApp Web are not used, because they may cost the user their account.

## Windows on the desktop

`crates/action-engine/src/windows.rs` reads the settings of the actions for windows. The same texts are in `src/windows.ts`. `arrange.rs` in the executor places windows by their visible edges, and keeps a set as programs with their screens and places in parts of the screen, without titles.

`pictures.rs` draws live pictures of windows with the window manager of Windows. The UI asks only for the pictures that are on a screen (`useDeskPictures` in `src/useDesk.ts`), and with dark modules for none. They go to the UI as events and are not written anywhere. `peek.rs` shows a large picture of a window above the others while a key is held.

Open windows and copied things take the keys as a sheet (`src/sheet.ts`). It is a view of the profile with other keys, so it is not saved, and it closes after a choice, after a change of the page and after 30 seconds. `clips.rs` keeps the last 14 copied things in memory, with up to 9 pinned ones at the front, only while an action needs them, and skips those that their program marks as private.

`crank.rs` records keys in one window with the recorder of macros. Every step of the dial plays them once and a step back sends `Ctrl + Z`, only while that window is in front. The recorded keys stay in memory and are gone after a press of the dial or two minutes without use.

`power.rs` ends the session without the flags that close programs by force. The countdown runs in `src-tauri/src/actions.rs`. With the variable `MASTERHUB_X_NO_POWER` set, its end only writes to the log, which is meant for tests.

## Descriptions of actions

`src/actionHelp.ts` has one text for every action. A test fails when a new action has none. `src/ActionHint.tsx` shows it for elements with `data-about`, both for the pointer and for the keyboard.

## Program volume

An `appVolume` action stores the file name of a program and changes only the audio sessions of that program, on all active output devices. When the program is closed, nothing else is changed. The last fader level is remembered and applied when the program plays sound again.

## Gauges, clocks and timers

The thread in `src-tauri/src/displays.rs` reads the values shown on the screens once a second with `crates/system-readings-windows`, and sends the `display-tick` event. It also ticks four times a second while a clock or the time of a recording is visible, or a timer runs. It sleeps when nothing on the screens changes with time. The time comes from this thread, because Windows may slow down the timers of a minimized window.

The thread in `src-tauri/src/surroundings.rs` watches what happens in the computer apart from the actions, such as the current track, the sound devices, the microphone, a call and whether anybody uses the computer, once a second. The window tells it which of these it needs. Without any it sleeps. It sends an event only after a change; the cover of a track goes separately, because it is large and changes rarely.

Modules help on their own only after the user has turned it on:

- Free knobs: `src-tauri/src/catch.rs` decides which program that makes a sound goes to which knob without its own turning. The levels thread asks it once a second, passes the result to the action engine and to the UI (`knobs-caught`), and the UI adds these programs to the page that it shows. They are never written to the profile.
- A held key: `crates/action-engine/src/help.rs` says which value belongs to an action. While such a key is held, the engine sends the turning of the dial to that value, and the action of the key runs on release only when nothing has been lent.
- What has just happened: `src/moments.ts` keeps the list, `src/useMoments.ts` fills it. While it is shown, the engine passes the movements of the dial to the UI (`dial-guest`) instead of running the actions of the profile. This starts 600 ms after the moment has appeared, so a movement that had begun earlier still means the usual action.
- What is left of the time of a notification: the UI draws the dial twice, with all of the time and with none of it, and `src-tauri/src/countdown.rs` makes the pictures between them, 25 a second. The looks and the way in which each of them goes down are in `src/momentStyles.ts`.
- The current track on several keys: `src/songTile.ts` decides which part of the cover, the text and the progress bar belongs to each key. The progress of every key is rounded to its own pixels, so only the keys that change are sent again.
- Seeking, shuffle and repeat go through the media session of Windows (`media.rs`), so they work with any player. While the user turns a control, `SeekControl` shows the target and sends only the last position, 180 ms after the last turn. The reading of the player is ignored until it can know the new position.
- Somebody comes in: `src-tauri/src/away.rs` keeps the list of hidden windows, stopped players and muted programs in a file, so they can be brought back also after a restart.

Windows does not count the modules as input, so the same thread also remembers when a control was last used. The base tells its position about twice a second, and Windows can take that for input, so input that comes together with such a report is left out (`LastInput`). Dark modules show black pictures, because the screens cannot be turned off, and their lights get the effect "off". `src/moduleLights.ts` decides what the lights show: the profile, then the level set by actions, then a warning on the base.

Readings use performance counters and other documented Windows interfaces, without administrator rights and without a driver. The processor temperature is requested only from this computer (127.0.0.1:8085).

### Weather, calendar and values from an address

`src/feeds.ts` decides which addresses are due, and `src/useFeeds.ts` reads them through `read_feed` in `src-tauri/src/displays.rs`. The window itself has no access to the internet. Only what is on a screen now is read: the weather every 20 minutes, a calendar every 10 minutes and a value as often as the user has chosen. After an error the next try comes after 2 minutes. Nothing is read while the screens are dark. An answer has at most 8 MB and stays in memory.

- `src/weather.ts` builds the requests to Open-Meteo and reads its answers. The position is rounded to two decimal places.
- `src/calendar.ts` reads the iCal format. Times are kept as they stand on the clock of their zone until the repeating is done, so a meeting stays at its hour when the clocks change. The supported rules are DAILY, WEEKLY, MONTHLY and YEARLY with INTERVAL, COUNT, UNTIL, BYDAY, BYMONTHDAY, BYMONTH and BYSETPOS. Anyone can send an invitation, so only `https` links to known services for calls are opened.
- `src/webValue.ts` finds a value in a JSON answer, or takes a short answer as it is.
- `crates/action-executor-windows/src/command.rs` runs the command of the user without a window, for up to 20 seconds, and ends everything that it has started. Accepted commands are kept in the data file `computer`, which is never a part of an exported profile or of a backup, so a file from somebody else cannot run its commands.

A press reaches the window as `action-feed`, because only the window knows what is shown. Addresses of calendars and values are not given to Claude.

The Pomodoro is a timer with a phase (`nextPhase` in `src/widgets.ts`). The state of programs comes from the thread of the gauges, which compares the list of processes every 2 seconds and only while a key asks for it.

## Appearance of the screens

What a control does (`bindings`) and what its screen shows (`looks`) are stored separately. `src/looks.ts` combines them into a `Face`. Without a chosen content, the screen shows the icon of the action. Every function of the dial has a look under its own key, for example `dial:menu-2`.

`src/ScreenFace.tsx` draws the face for the preview and for the real screen. The icon library (`src/iconSet.ts`) is loaded only when it is opened. The shape of a chosen icon is stored in the profile.

A theme (`src/themes.ts`) lies under these looks. Its four parts are the background, the style of the keys, the dial and the lights. A profile has a general theme, and each page can have its own. A folder without one takes the theme of the page that it is on. A part that is turned off comes from the general theme. `withTheme` works the result out every time a page is shown and adds it to the profile as `skin` and `lights`; it is never stored there. Themes are common to all profiles and are kept in `themes.json`.

What the user has changed on a single screen covers the theme, and so do the colors of a function that is on. `adoptLooks` turns the looks of profiles from before 0.30 into themes. It runs once, after a backup.

The preview of a theme changes only what is sent to the modules. The lights that a new page does not set go back to their usual state (`lightsAfter` in `src/moduleLights.ts`).

A caption is divided into lines in `src/caption.ts`, for the preview and for the modules alike. `src/wallpaper.ts` cuts one picture into 15 parts by the real places of the keys, also when the module is turned.

The profile keeps only the name of an animated picture. The file is in the folder of the application data. The UI decodes it once and sends its frames to `src-tauri/src/animations.rs`, which plays them, because Windows slows down the timers of a minimized window. The UI also sends what is drawn over the frames.

`src-tauri/src/turns.rs` makes the pictures on the way. When the page changes, the UI sends the new pictures of all 15 keys with `turn_page`, and the keys get one common picture about every 42 ms, which is as fast as they can show them. Then every key gets its own final picture. `src/pageMotion.ts` holds the kinds of motion. A single screen, for example with another track, turns like a card.

An animated picture on all keys is read once and sent as 15 films, one for each key. They share one clock, so the parts stay together.

### Living backgrounds

A scene has no film. `src-tauri/src/scenes.rs` draws one picture for all keys and one for the dial with `crates/live-scenes`, 20 times a second or 10 in the sparing mode, and `animations.rs` cuts it and puts the icons of the UI over it. The keys get it as the common picture of the module. A press on a key starts a wave at its place. The preview in the window asks for the same pictures with `scene_picture`, so it shows what the modules show. The motion stops while a program covers the whole screen and on battery power; both can be turned off.

Three scenes show live data. `src-tauri/src/facts.rs` gives them the time, the load of the computer and the tones of the music, which `crates/action-executor-windows/src/tones.rs` finds in the sound of the default speakers. The sound is never stored.

A look can depend on a condition. `src/whenLook.ts` decides which one is on: the first true condition wins, also over the look of an active function. A reading has to go back by 5 percent of its limit before the look changes again, so it does not flicker. A sensor of Home Assistant works the same with 2 percent, and the devices in conditions are followed like those of actions. `src/useDisplays.ts` asks only for the facts that the shown screens need.

`crates/action-executor-windows/src/music.rs` finds the beat of what the default speakers play. It runs only while a scene or a light follows music, keeps a moment of the sound in memory and passes on one number from 0 to 1. `src-tauri/src/sound.rs` gives this number to the scenes and to the transport, where the light effect 13 uses it.

The screen saver (`src/saver.ts`) replaces the pictures of all screens in the same way as the test of the modules does, through `cover` in `src/useDisplays.ts`. `surroundings.rs` decides when it starts and ends. When the first press only wakes the screens, the native part drops that press before it reaches the engine.

`src/placing.ts` says where a picture lies on a screen. The preview, the still pictures and the animations use the same rule. A picture is stored whole, and only its place is changed.

The action of the pressed key never waits for a motion.

## Functions of programs

`src/programSets.json` lists the programs with their file names and the names, icons and default shortcuts of their functions. A chosen function is a usual keyboard shortcut with a name and an icon, so the rest of the application does not have to know about programs.

## Volume notice

While a fader or a knob changes a volume, `src/useVolumeNotice.ts` replaces the dial screen with the name of the program and the level. The change applies to the real screen and to the preview. The notice ends one second after the last movement, or as soon as the dial is used.

A resting fader can alternate between two neighboring positions. `src/volumeNotice.ts` therefore ignores a change of one step until the fader moves further.

## Dial functions

The list of functions is stored next to the other actions of the dial as `menu-1`, `menu-2` and so on (`src/dialMenu.ts`). The action engine keeps the chosen function, so the list also works while the window is minimized. Each change is sent to the UI as the `dial-menu` event, and the UI draws the dial screen.

## Key folders

Folders and pages are stored in one flat list in the profile (`src/keyPages.ts`). A folder also has a `parent`: the page above it. The key that leads back is added when the folder is shown and is not stored. A folder that no action opens any more is removed.

## Languages

The Polish text is the key of its translation. `t` in `src/i18n.ts` returns the text in the chosen language from the dictionary in `src/en.ts`. Tables such as `ACTIONS` keep Polish texts and are translated when they are shown. Values stored in profiles, for example `Cały system`, do not depend on the language.

The native part reports problems in Polish, and `localize` translates the finished message, also with a path or an error inside. The texts of the menu next to the clock and of the file dialogs come from the UI (`set_native_labels`). Errors that Windows describes itself stay in the language of Windows.

`tests/i18n.test.mjs` fails when a text in the UI or in the Rust code has no translation.

## Storage

Profiles, macros, rules and settings are JSON files in the folder `data` next to the backups (`%APPDATA%\pl.entevo.masterhubx`). Each profile has its own file in `data\profiles`, and `order.json` names the active profile and the order. `src/dataFiles.ts` keeps the content in memory and writes only the files that changed. `src-tauri/src/data.rs` replaces a file only after the new content is complete on the disk. `order.json` is written last.

A file that is not valid JSON is renamed to `.broken`, and the user is told. When a file cannot be read at all, for example because another program holds it, the application shows an error instead of starting, so that it never writes over data that it has not seen.

Up to 0.29.2 the data was in the WebView local storage. The first start moves it to the files. The old copy stays unchanged and is not read again, so an older version installed later shows the state from before the move. The storage of the window still keeps small things that can be lost, such as icons of websites and the order of the action list. In a browser, which is used only for development, it keeps everything.

A profile file is JSON with a `format` and a `version`. It also contains the macros and the rules. A macro or a rule identical to an existing one is not added again, and loaded rules are turned off, because a file from someone else must not start anything by itself. Its content is checked in the same way as the stored profiles. Loaded profiles get new ids, and actions that change the profile are redirected to them.

A `.mhz` file of the original MasterHUB is a ZIP archive with one JSON file per profile. `src-tauri/src/masterhub_file.rs` unpacks it with a size limit, `src/masterhub.ts` converts it and lists every assignment that has no counterpart. From then on it is loaded like our own file.

## Diagnostics

`src-tauri/src/journal.rs` writes `logs/masterhub-x.log` in the data folder of the application. At 256 KB the file becomes `masterhub-x.old.log` and a new one starts. The transport sends the lines worth keeping as `log` messages. `[CRASH]` marks a failure, and `[GUARD-RESTART]` a start after one. Paths of devices, names of programs and contents of profiles never go there.

Set `MASTERHUBX_CAPTURE` to write raw input reports to `captures/`:

```powershell
$env:MASTERHUBX_CAPTURE = "1"; npm run tauri dev
```
