# Changelog

All notable changes to this project are documented in this file. The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Added

- **A package for the Microsoft Store**, built with `scripts/msix.mjs`. In this edition the Store installs the updates, and Windows keeps the start at sign-in on its own list. It has not been published yet.
- **A privacy policy** that says what stays on the computer, what is sent, when and to whom.

### Changed

- **A new icon of the application**, the same violet X as in its window. `scripts/icons.mjs` draws it in every size.

## [0.39.1] - 2026-12-31

### Fixed

- **Tabs of Opera GX with a moving background.** The background does not answer other programs and hid everything behind it, so only the open page was shown, and holding an empty key could not keep the page. The application now goes around it. Tried on another browser that was made to be read in the same way, not yet on Opera GX itself.

## [0.39.0] - 2026-12-31

### Added

- **Several bases at once**, each with its own name, layout, light and profile, or with the profile of the main one. A base and its modules are recognized after they are plugged in elsewhere.
- **Several modules of one kind** on one base, each with its own functions and looks.
- **Profiles on your account.** After one sign-in to Google Drive, OneDrive or Dropbox the application keeps profiles, macros, themes, rules and settings there, the same on all your computers.
- **Tabs of the browser** on the keys and on the dial, also in Opera and Opera GX. A press brings a tab to the front, and holding the key closes it.
- **ChatGPT and Gemini next to Claude**, each with an integration of its own: the sessions of Codex and Antigravity on the keys, a choice of the assistant and the limits of ChatGPT. The avatar of the Muse application can move on the dial.
- **Twitch**, connected with one button: viewers, the time of the stream, followers, the chat, markers, clips, adverts, the title and the category.
- **Streamlabs Desktop**: streaming, recording, replays, studio mode, scenes, sources and their volume.
- **A webcam on knobs**: zoom, brightness, focus and warmth, with its picture on the dial, and remembered settings on a key.
- **Pages by turning** a knob, a roller, a fader or the dial. Their tabs can be dragged into another order.
- **Two sides of a key**: a hold or a double press shows another picture or a live value.
- **Keeping a place**: holding an empty key keeps the page, the folder or the program in front.
- **Saving a clip** in NVIDIA, Medal, Game Bar or OBS Studio, confirmed only when its file is there.
- **Profiles that fit by themselves**: a profile for calls, profiles for installed programs, fitting to the connected modules, suggestions of actions and a gallery of profiles and themes.
- **Night mode**, from a key or at set hours.
- **Ctrl, Shift, Alt and Win alone** as a shortcut, and keys held for as long as the key of the module is held.
- **A choice of what counts as a song** on the screens, so that films and short clips in a browser can stay out.
- **Clearing the clipboard** from the list of the last copied things.
- **Changing the look of several keys together.**
- **Reporting a problem or an idea** with a preview of everything that will be sent.

### Changed

- A fader at rest has to move by at least 2 percent before it counts as moved. The threshold can be changed.
- The application comes back by itself after a failure of its own, of its window or of the driver of the graphics card.
- Previews stand still while the window is hidden, which takes less of the computer.

### Fixed

- Open windows, copied things and games are a page of their own in the window. The functions of the page under them can no longer be changed by mistake.
- Looking for connected modules no longer interrupts a moving picture on the dial, which could show as a short white flash.
- Macros and rules can set the level of Home Assistant and Spotify.

### Known limitations

- Several bases, two modules of one kind, the camera, Streamlabs Desktop, the sessions of Codex and Antigravity, and the same profiles on two computers were tested with stand-ins only. The [roadmap](https://github.com/AzureVein/MasterHUB-X/blob/main/docs/roadmap.md) lists what is still to be tried.
- Only the tab in front has a live picture. The others show the last seen picture or the icon of the page.
- Windows names only the browser that plays, not the page. Pages can be told apart only when the title of the window names them.
- The assistant of Gemini needs the terminal version of Antigravity. The Muse application does not tell other programs about its sessions.

## [0.38.0] - 2026-12-29

### Added

- **Starting games.** A key starts a game from Steam, Epic Games, GOG or Xbox, or shows its window when it already runs. The key shows the cover of the game and whether it runs. Without a chosen game the key shows all of them on the keys, with the last played ones first.
- **Ready profiles for games**, made in the menu of profiles: one with common keys for any installed game, and seven with the default keys of Baldur's Gate 3, Counter-Strike 2, Diablo IV, Fortnite, League of Legends, Minecraft and VALORANT. Such a profile switches on together with its game and sends the keys in game mode.
- **Ready set for OBS Studio.** One button makes a folder of keys with the scenes, the sound and the sources that OBS has at the moment, next to recording and streaming.
- **Looks that depend on Home Assistant**: a device is on or off, or a sensor is above or below a limit.
- **Copying a look** from one key to others, with its looks for conditions. Texts, icons and pictures can stay or be copied too.
- **Five new realistic backgrounds with themes**: a storm over a lake, a coral reef, an enchanted forest, dunes at sunset and a frozen peak.
- **Themes of the season** stand at the beginning of the list of themes.

### Fixed

- Thin steps in the clouds and the fog of some realistic backgrounds on some graphics cards.

### Known limitations

- The ready keys are the default ones of each game. After a change of the keys in the game, the profile has to be changed too.
- A game with protection against cheating may ignore keys that a program sends.
- Games of other stores, such as Riot Client or Battle.net, are not on the list. The function `Start a program` starts them.
- When a store does not say which file starts a game, the application cannot tell that it runs, and its profile is switched on by hand.

## [0.37.0] - 2026-12-29

### Added

- **The rest of OBS Studio**, 16 new functions: studio mode, scene in the preview, transition, filter, media source, text of a source, refreshing a browser source, scene collection, OBS profile, screenshot, splitting the recording, chapter marker, any OBS hotkey, projector, changing scenes by turning, and live numbers such as lost frames, use of the processor and free space.
- **Warning about lost frames.** The base can flash red while OBS loses frames, and a rule can start an action then.
- **Thirteen realistic backgrounds** drawn by the graphics card: a dark studio with a car, a flooded platform, an orbital station, a clockwork, a fireplace, a black hole, a cherry tree, a koi pond, a lava lamp, Tokyo at night, northern lights, a frozen window and a summer night.
- **Backgrounds with live data**: a spectrum of the music, a large clock across the keys, and a graph of the processor and the graphics card.
- **Sixteen new themes** with these backgrounds. They join the existing themes once.
- **Looks that depend on a condition.** A key or the dial can change its icon, colors, text, frame or picture while a program runs or is in front, a reading of the computer passes a limit, at a chosen time of the day, with a muted microphone, during a call, while music plays, or while OBS records, streams or loses frames. Each screen can have three such looks.

### Changed

- The screen saver hides its own clock when its scene is the large clock.

### Known limitations

- The realistic backgrounds need a graphics card with OpenGL 3.3. Without it a simpler background is shown instead.
- OBS splits a recording only when automatic file splitting is turned on in its settings, and it adds chapters only to formats that support them.

## [0.36.0] - 2026-12-29

### Added

- **Living backgrounds.** Twelve moving scenes lie behind the keys and on the dial, such as a night drive, digital rain, an aurora or lava. Each has its own colors, speed and amount. A press sends a wave from the pressed key, and a scene can move in time with music. The motion stops during a full-screen game or film and on battery power, and `Look and lighting > Motion and brightness` has a sparing mode.
- **Twelve new themes** with these scenes and matching lights. They join the existing themes once.
- **Screen saver.** After 1 to 8 minutes without use the modules show a scene, a picture or black with a large clock and the date. The first press can only wake them. It waits during a game, a film and a recording.
- **Lights in time with music**, a new effect for the base, the knobs and the faders. The application listens to what the speakers play and does not store or send anything.
- **Several functions on a knob.** A knob can turn up to four things. A press goes to the next one, and the dial shows which one works.
- **Monitor volume**: a knob, a fader or the dial changes the volume of the speakers built into a monitor, if the monitor allows it.
- **Test of the modules** in `Settings > Hardware`. The application asks for every key, knob, fader and roller and shows which ones do not answer. Actions do not run during the test.

### Changed

- **Integrations have the icons of their programs**: OBS Studio, Spotify, Claude and WhatsApp.

## [0.35.0] - 2026-12-29

### Added

- **Game mode (emulated keyboard)** at a keyboard shortcut and for a whole macro. Keys are sent as the codes of a physical keyboard and held for a moment, for games and programs that ignore ordinary shortcuts. It is off at first.
- **Copy to clipboard.** A prepared text goes to the clipboard, as a step of a macro or from a key, and can be pasted where it is needed.
- **A chosen page or folder in macros and rules.** The step that opens a page of keys has a list of the pages and folders of every profile, so one key can press a shortcut and open a folder.
- **A value from a command.** A key or the dial shows what a PowerShell command writes. A command that came in a file or in a backup runs only after consent on this computer.
- **A value from an address** can turn yellow and red from chosen numbers, show a bar, be read every 30 seconds and open a page with a press.
- **Gauges in turn.** A press shows the next gauge of the computer, and any gauge can open Task Manager.
- **Live values in labels**, for example `{cpu}`, `{time}`, `{song}` or `{app}`.
- **Two places on one clock.**
- **The size of one step** of turning, from 1 to 10%, for volume and brightness.
- **Horizontal scrolling** with a knob, and **changing the input of a monitor** by turning.
- **Sounds** have their own volume and output device. Another press can stop the sound, play it from the start or play it together with the previous one, and a new function stops all sounds.
- **A list of programs for open windows**: hidden ones, or the only ones shown.
- **A part of the screen can call** with a blinking frame when its picture stops changing.
- **Pausing the automatic change of profiles** with a key or in `Automations > Profiles and pages`.

### Changed

- **Start with Windows is faster.** The application starts about 2 seconds after signing in, from Task Scheduler, instead of waiting in the queue of startup programs. An existing setting moves by itself at the first start of this version.
- During a call, the user's own picture on the dial returns after 8 seconds. A touch of the dial keeps the call on the screen for another 8 seconds.

## [0.34.0] - 2026-12-28

### Added

- **All functions on one page**, each with a description and an animation, in English and Polish. The animations are recorded from the application by a script.

### Changed

- **Functions are in eight groups** instead of three: programs and files, editing and text, media, sound and microphone, windows and screen, time and information, computer, modules and pages. The list has a heading for each group, and a menu shows only one of them.

### Fixed

- **Start with Windows** no longer turns off after a new version is installed from a downloaded file. The installer removes the previous version first, and with it the entry in Windows. The application now remembers the choice and brings the entry back when it is opened after the installation.
- The name of a level no longer breaks in the middle of a word on the dial, for example for the microphone.

## [0.33.0] - 2026-12-27

### Added

- **Weather** on a key or on the dial, for a place found by its name. A press goes through four views: now, today, tomorrow and the chance of rain. The data comes from Open-Meteo, without an account.
- **Calendar.** The next meeting with the time left to it, from the iCal address of Google Calendar, Outlook or another calendar. The key warns 5 minutes before the start, and a press opens the link to the call in Google Meet, Teams, Zoom and similar services. Repeating, moved and cancelled meetings and other time zones are taken into account.
- **Pomodoro.** Counts down work and breaks in turns, with a long break after a few rounds. A press starts, pauses and goes on to the next part.
- **A value from an address.** A number or a short text from the internet or from the home network, also from a chosen place in a JSON answer.
- **Clocks of other places.** The clock has a choice of the time zone.
- **The state of a program.** A key that starts a program can light its frame while the program is running. This is a switch at the key, and existing keys look as before.
- **Pinning copied things.** Holding a copied thing on the keys keeps it at the front when new ones come, and holding it again lets it go. Up to 9 things can be pinned.

## [0.32.0] - 2026-12-27

### Added

- **Turning off the computer.** A key turns the computer off, restarts it or signs out of Windows. It counts down 10 seconds on the key, on the dial and in the window, and a second press, a press of the dial or `Cancel` stops it. No program is closed by force, so unsaved work may hold it up.
- **Open windows on the keys.** One key shows all open windows with live pictures. A press goes to a window, and holding a key only looks at it. More windows than fit have further pages.
- **A window of a program on a key**, with a live picture.
- **Looking at another window.** While a key is held, a large picture of the chosen window is on the screen. No window changes its place.
- **Placing a window** in a half, a quarter or a third of the screen, in the middle, on the full screen or on the next screen, or minimizing it.
- **Sets of windows.** A key puts several windows back in their remembered places, also on two screens, and starts the programs that are closed.
- **A part of the screen on a key.** A chosen part of a screen or of a window is shown live, for example a counter or a progress bar.
- **Last copied things.** Up to 14 texts, pictures and files appear on the keys, and a press pastes the chosen one. They are kept only in memory. Things that a password manager marks as private are skipped.
- **The crank.** Something done once on the keyboard is repeated by every step of the dial, and turning left undoes it. It works only in the window in which it was recorded.

## [0.31.9] - 2026-12-27

### Added

- **WhatsApp.** A key opens the chat with a chosen number and writes a prepared message there, and the user sends it. Another function presses a shortcut of the WhatsApp app, for example the next chat, mute, archive or search. A third one shows how many chats are unread. Nothing has to be connected, and the program reads no messages and no contacts.
- **Signing out of Claude** from its integration, after a confirmation. It signs out the assistant and Claude Code in the terminal. The Claude app has its own account.
- **A trial question for the modules.** The Claude page shows a question with three answers on the dial and on the keys, so that answering can be checked without Claude.
- The Claude page lists the open sessions with their numbers.

### Changed

- An answer for Claude can be given for 60 seconds instead of 30. Several questions that come at once share the time of the hook, at least 32 seconds each.
- The places of sessions and answers are described in the Studio: which session has the place now, what `Most urgent` means, and which answer allows or refuses.
- A key for a session or an answer that is not there says its number.
- Sessions are shown by the name given to them, and those in a worktree by the project it belongs to.
- The log tells when a question of Claude came to the modules, or why it stayed in the window of Claude. The content of the question is not written.

### Fixed

- **Sessions of Claude Code that were open before MasterHUB X started are found.** Until now a session was known only after it had done something, so waiting ones were missing after every start of the program.
- A session interrupted in the Claude app no longer stays as working.

## [0.31.8] - 2026-12-26

### Added

- **Clicking a module opens its look or its light.** In `Look and lighting`, a click on a key, the dial, a knob, a fader or the base opens the part of the theme that belongs to it. From there, one button leads to the look of the clicked key alone.
- **Signing in to Claude from its integration.** The Claude page shows whether Claude Code has an account and opens the window for signing in.

### Changed

- **Moving pictures on the keys are sent as one picture.** With more than two moving keys, the module gets at most 25 shared pictures a second instead of up to 300 separate ones. The 15-key module was disconnecting after some minutes of such a load. The cause has not been proved, so this may not remove every disconnection.
- When the keys stop taking pictures, everything on them stands still until the application is started again. The dial keeps moving. Before, the keys only moved slower.

### Fixed

- The `Sign in` button in the assistant disappears after signing in, also when it was done in a terminal. The last message can then be sent again with one button.

## [0.31.7] - 2026-12-26

### Added

- **A picture for the dial while nothing plays.** A dial that shows the current track can have a fixed picture or a moving one for the time without music, in place of the words `Nothing plays`. The cover comes back with the next track.
- **Pressing a key again puts a program away.** With `Go to the program if it is running`, a key whose program is already in front hides its window, and the next press shows it again. When the program has several windows, each press goes to the next one instead. Keys that also open a page or a folder, macros and rules only show the window.

### Fixed

- The list of modules under the state of the hardware has proper spacing, and the state dots no longer touch the names.
- Going to File Explorer shows a window with a folder instead of the desktop.

## [0.31.6] - 2026-12-26

### Added

- **A page or a folder of keys can start a program when it is opened with a key.** One press opens, for example, the keys for Spotify and starts Spotify. The key takes the icon of the program, until another one is chosen.
- **Going to a program that already runs.** A switch at `Start a program`, and at a program that starts with a page or a folder, shows the window of the program instead of starting it again. It is on for new actions. Older ones start the program every time, until the switch is turned on.
- **Choosing a prompt for Claude on the dial.** A key opens a list of own prompts: turning chooses, a press sends, and holding or eight seconds without a movement closes it.
- **Interrupting Claude** in a terminal with a key, like Escape. The conversation stays.

### Fixed

- A session of Claude Code that was interrupted while it used a tool is no longer shown as working.

## [0.31.5] - 2026-12-26

### Added

- **More functions for Claude.** All of them are optional.
  - **A ready prompt on a key**, for example "run the tests", for the most urgent session or for a chosen one. In a terminal it is sent at once, whichever window is in front. In the Claude app it is typed into the open conversation, and the user sends it with Enter. A session that is working or asking does not get it.
  - **A new session in a chosen project**, in the Claude app or in a terminal, with a ready prompt or without one.
  - **The light of the base** blinks orange when Claude asks, for a minute at most, and is blue for 20 seconds when it has finished. Both can be turned on in **Settings**.
  - **The limit of the subscription** on a key or on the dial: how much of the five hours or of the week is used, and when it starts anew. The numbers come from the status line of Claude Code in a terminal and from the assistant in the window. A status line of the user is never replaced.
  - **Allowing commands on the dial**, with a switch of its own that is off by default. The dial shows the whole command page by page, and it can be allowed only after the last page. Commands that are long or have hidden characters, and changes in files, stay in the window of Claude.

## [0.31.4] - 2026-12-26

### Added

- **Claude**, a new integration for people who work with Claude Code. Every part is optional and turned off by default.
  - **The state of the sessions** on keys and on the dial: the project, and whether Claude is working, asks or has finished. A press brings the window of the session to the front, and turning goes through the sessions. The dial can also tell when Claude is waiting and its window is not in front.
  - **Answering from the modules.** A question with ready answers appears on the dial with all its answers, and on the keys chosen for them. The same works for permissions to read files and to search. Permissions for commands and for changes in files stay in the window of Claude.
  - **Building profiles.** Claude Code gets tools that read the profiles and create or change them. A change is shown at once and can be taken back in one step.
  - **An assistant in the window**, a conversation beside the modules that sets them up. It uses the Claude account of the user.
  - A ready set of keys: five sessions and the answers in a new folder.
- **A stand for 3D printing**, with an interactive project, files and instructions in [stand](stand/README.md). A print has confirmed the fit of the frame in the slot. The whole stand has been checked by calculation and has not been printed yet.

The entries in the settings of Claude Code are added only after the user turns the function on, and turning it off removes exactly those entries.

## [0.31.3] - 2026-12-26

### Added

- **Playlists with covers on keys.** The page of Spotify in **Integrations** shows the covers of all playlists. The chosen ones get a key each in a new folder, and more folders are made when one is not enough. A key that plays a playlist shows its cover and is marked while the playlist plays. An own picture or icon still comes first.
- **Choosing a playlist with the dial.** A new action opens the covers on the dial: turning goes to the next playlist, a press plays it, and a hold or eight seconds without a movement closes the choice. Another action does the same directly with the turn of the dial, a knob, a roller or a fader.
- **The look of the current track on the dial can be adjusted.** Separate sliders set how much of the cover is seen and how strong the information on it is. The title, the artist, the time, the progress bar and the heart can each be turned off.
- The visibility of an own picture under an icon or a gauge.

### Changed

- The cover behind the current track on the dial is much brighter. The texts have a dark edge, so that they can be read on every cover.

## [0.31.2] - 2026-12-26

### Added

- **The dial shows the time and the like of the current track**: the time now, the length of the track and a heart that is full for a liked track. On the keys a heart in the corner of the cover marks a liked track. The heart needs a connection with Spotify and appears only for music played by Spotify itself.
- **Moving inside the track** with the dial, a knob, a roller or a fader. The step can be 5, 10 or 30 seconds, and the dial shows the new time at once.
- **Shuffle and repeat on keys.** The keys show whether they are on and what is repeated.
- **The next track in the queue of Spotify** on a key or on the dial. A press starts it.
- **Devices of Spotify.** A key moves the music to a chosen computer, phone or speaker, or every time to the next one. A knob or a fader changes the volume of the device that plays.
- **A ready music set** on the page of Spotify in **Integrations**: the cover with the title, and previous, pause and next under it. It takes only free keys. Without nine of them it makes a folder or a page.

### Changed

- The volume shown on the dial while a fader or a knob is moved has the look chosen for the notifications.

Seeking, shuffle and repeat work with every player that lets Windows control them, without a connection with Spotify. The new functions of Spotify use the permissions given before, so there is no need to sign in again.

## [0.31.1] - 2026-12-26

### Added

- **The current track on keys and on the dial.** A new action shows the cover, the title, the artist and a progress bar of whatever plays, and a press pauses and resumes. On the module with 15 keys it takes any area from one key to all of them, for example 1 x 3, 2 x 4 or 3 x 5, chosen on a small grid with a preview. The covered keys keep their own actions and get their usual look back when nothing plays. It works with every player that reports its track to Windows and needs no connection to Spotify.
- **A list of functions on the page of every integration**, with descriptions and the kind of control that each of them fits. Choosing one opens it in the Studio.
- **Six looks of the notifications on the dial**: Ring, Cover, Neon, Minimal, Ticks and Fill. They are in the **Behavior** tab of the dial, and choosing one shows an example on the module.

### Changed

- The time that is left of a notification on the dial goes down smoothly, with 25 pictures a second instead of one.
- The progress of the current track is also drawn on a single key.

## [0.31.0] - 2026-12-26

### Added

- **A description of every action.** It appears when the pointer rests on the action or when it is reached with the keyboard, and says what the action does, what another press does and what it needs. The same text stays in the panel of a control that uses the action. The search looks through the descriptions as well.
- **Home Assistant.** Keys turn devices on and off, start scenes and scripts and call any action of Home Assistant. Knobs and faders change the brightness of a light, the volume of a player, the position of a blind or the speed of a fan. The keys follow the state of the device with their icon, text and color, and a key or the dial can show a sensor.
- **Spotify.** A key likes the playing track and shows whether it is liked. Other keys add the track to a playlist, remove it from the current one or start a playlist. An app registered at Spotify by the user is needed, and that requires Spotify Premium.

Both integrations are turned off until the user sets them up. The token of Home Assistant and the sign-in to Spotify are kept by Windows and never go into profiles, backups or exported files.

## [0.30.1] - 2026-12-26

### Added

- The screens and the lights of the modules go dark before the computer goes to sleep, shuts down or restarts, and before the user signs out. After waking up everything comes back.
- The clocks on the screens can have 12 or 24 hours (**Settings > General**).
- A small log file about the modules: disconnections, sending errors and the number of pictures sent just before them. **Settings > Diagnostics** opens its folder. It holds no names of programs and no contents of the profiles.

### Changed

- When the module with 15 keys disconnects on its own, moving pictures on the keys slow down from 20 to about 12 a second until the application is started again.
- Clear messages when checking for updates or downloading one fails. The technical details go to the log.

### Fixed

- Sound devices with the same name could not be told apart, and the first one was always chosen. They now have numbers on the list, and the one in use is marked. A key set up earlier keeps working; for such devices choose the right one again.
- Darkening the modules when nobody is there did not work with a base that stands or leans, because Windows can take its reports for use of the computer.

## [0.30.0] - 2026-12-26

### Added

- **Themes.** A theme holds the background, the style of the keys, the look of the dial and the light of the modules. There are nine ready ones, and new ones can be made, copied, renamed, saved to a file and loaded.
- A theme can belong to the whole profile or only to chosen pages and folders. A part of a theme can be turned off, and then it comes from the general theme.
- The light of the modules can be different on every page.
- A theme is shown on the modules as soon as it is clicked, before it is used.
- A key shows what has been changed on it by hand, with a way back to the theme for one key or for all of them. The look of a key can become a new theme.

### Changed

- A new layout of the window: modules in the middle and one panel on the right with everything about the chosen control. The profile, the pages and the search are in the bar at the top. The arrangement of the modules has a mode of its own.
- Macros, rules and settings use the same layout, with a list on the left and details next to it.
- Profiles from earlier versions get themes that look the same as before. A backup is made first.
- Files with profiles also contain their themes. Earlier versions read such files without the themes.
- Animated pictures on all 15 keys and the dial keep 20 pictures a second. Before, 16 moving screens got about 13 to 16, because the dial and the keys waited for each other.

### Fixed

- With the newest version of Microsoft Edge WebView2 the window went blank after moving through the results of the search.

## [0.29.3] - 2026-12-25

### Added

- Settings > Profiles opens the folder with the data.

### Changed

- Profiles, macros, rules and settings are kept as files instead of in the storage of the window, which had a limit of a few megabytes. The first start moves the present data by itself. The old copy stays, so an older version still shows the state from before the move.
- A damaged file no longer takes the other profiles with it. It is set aside and the program says which one it was.

## [0.29.2] - 2026-12-25

### Added

- An animated picture can also lie on all 15 keys together. Only its first frame used to be shown there. Add the file again to make it move.

### Known limitations

- Fifteen moving keys show up to about 16 pictures a second.

## [0.29.1] - 2026-12-25

### Added

- Round corners of the background and of the picture on a key. The ready styles with a background use them.
- Five kinds of motion for a change of the page: cards, slide, wave, zoom and fade. The choice is in **Look and lighting** and is shown on the modules at once.
- A picture can fill the screen, fit in it or be stretched. It can be scaled, moved with the mouse or by exact pixels, and centered. This works for keys, for the dial, for animations and for one picture on all keys. The color of the background is seen around a smaller picture.
- **Smoother motion** for an animated picture: frames that the file lacks are mixed from the neighboring ones.

### Changed

- All keys change the page together, as one picture, at about 24 pictures a second. Each key used to get its own.
- A new picture is stored whole and not cut to a square. Pictures added earlier stay cut until they are added again.

### Fixed

- The magnifying glass in the search window was too high.
- A key with only a picture did not show its frame.
- Animated pictures and turning pages were uneven, because the transport looked for a new picture only every 100 ms. It now does so every few milliseconds while something moves. Other changes of the screens appear sooner too.
- The preview showed round corners on keys that had square ones on the module.

### Known limitations

- The key screens show about 24 different pictures a second, so 30 or 60 frames a second are not possible. Fifteen animated pictures on keys share the time and move slower.

## [0.29.0] - 2026-12-25

### Added

Texts and pictures:

- Captions with several lines, up to five with the wrapped ones. A long text gets smaller before it is cut off.
- The position of a caption in pixels, with a slider or typed.
- Animated pictures (GIF, WebP and animated PNG) on the keys and on the dial. They also move while the window is minimized.
- A background color or gradient, a frame, and filled icons.
- A look of its own for a function that is on, for example a red key while the microphone is muted.

**Look and lighting**, a new section of the menu:

- Eight ready styles for a page or for the whole profile.
- One picture spread over all 15 keys, for a page or for the whole profile, also when the module is turned.
- A style or a picture is tried on the modules first, and then kept or taken back.
- The screens turn like cards when the page or the track changes. This can be turned off.
- The lighting of the modules and the brightness of the screens are now here instead of the Studio.

Functions of programs:

- 379 functions of 21 programs, such as Word, Excel, Teams, Photoshop, DaVinci Resolve and Visual Studio Code, chosen by their names. Each one sends the default shortcut of the program.
- Ready profiles for these programs. Such a profile turns on together with its program.

Application:

- **Ctrl+F** finds keys, pages, profiles, actions, macros, rules and settings, and opens them.
- Names of the functions at the knobs, faders and rollers in the Studio.
- The value of every slider can be typed.

### Changed

- The place of a caption (top, middle or bottom) has become a position in pixels. Places chosen earlier are kept.
- A changed page appears on the screens without the former delay of 150 ms.

### Known limitations

- An animated picture that was loaded before this version has only one frame. It has to be loaded again.
- Functions of programs use the default shortcuts. They do not work after the shortcuts of the program have been changed, and some programs have others in other languages.

## [0.28.0] - 2026-12-25

### Added

Sound:

- **Change speakers or microphone**: a chosen device, two devices in turns, or the next one on the list. The key shows the name of the device in use.
- **Mute microphone** can now also mute, unmute, talk only while a key is held, or mute only while it is held. Letting the key go always ends it, also after a change of the page or the profile.
- **Current track** as the content of a key or the dial: cover, title and artist from any program that reports them to Windows. The dial also shows how much has played.
- Play, previous and next now control the program shown as playing.

States:

- Lights that warn: the base changes its color when a timer is up, OBS Studio records or streams, the microphone is muted, or a call is on. Each one has its own switch in **Settings**.
- The modules can go dark when nobody has used the computer for a chosen time, or while it is locked. The first use wakes them up. Both are off by default.
- **Module brightness** for a knob, a roller, a fader or the dial, and **Module lights** for a key: on or off, the next effect, the next color, or a chosen effect. The **Lighting** panel shows when an action has lowered the brightness.
- **Monitor input**: switches an external monitor to a chosen input, or between two inputs.
- **Replay buffer** and **Save replay** for OBS Studio.
- Seconds in the timer.
- Headers in an HTTP request.
- A key that mutes the microphone shows its state.

Modules that help on their own. All of it is off until it is turned on:

- A free knob takes the volume of the program that plays, and shows it with its light. A press mutes the program.
- A held key lends its value to the dial: the volume of its program, the level of the microphone, or the brightness of the monitor.
- The dial shows what has just happened: a call with the state of the microphone, a screenshot ready to paste, a downloaded file, the end of a timer or a new track. A press does the obvious thing, holding the dial puts it away.

Actions:

- **Someone came in**: mutes the microphone, stops players, hides the windows and mutes programs that still make a sound. Another press brings everything back except the microphone.
- Calls are recognized in WhatsApp and Signal too, and in programs that make calls through a page inside them. A call in a browser is shown by the name of Google Meet or WhatsApp when the title of the window tells it. The microphone of the call does not have to be the default one.
- **Mute a program** as an action of a key.
- The list of actions is sorted by name. It can also start with the most used ones.

Application:

- Updates: the application looks for a new version, shows what has changed and installs it after a confirmation. Looking by itself can be turned off in **Settings**.
- Going back to the previous version, from version 0.28 on.
- **Report a problem** in **Settings** opens the form on GitHub with the versions and the state of the modules already filled in.
- A link to the changelog.

### Changed

- The settings of the dial are in the Studio, in a tab shown after clicking the dial.

### Fixed

- A script that started just when the window of another one was closing sometimes did not run, and no error was shown.

## [0.27.0] - 2026-12-24

### Added

Profiles and programs:

- Backups of profiles, macros and rules, made once a day and before a file is loaded, a profile is deleted or a backup is restored. The last 30 are kept. A backup can be restored in **Settings**.
- A default profile for programs that have no profile of their own, and rules that choose a profile by the title of a window.
- Groups and a search on the list of profiles, a menu that opens when the pointer is over the name of a profile, and saving one profile to a file.
- A list of installed programs with their icons. A key that starts a program or controls its volume shows the icon of this program.
- A key that opens a website shows the icon of this website. The icon comes directly from the home page of the site and is remembered. It can be turned off in **Settings**.
- The volume of all programs except the chosen ones, as one action.
- The volume window of Windows appears when a control changes the volume. It can be turned off in **Settings**.

Working with controls:

- Double click and hold on the knobs and on the dial.
- Quick turning that does more, and a reversed direction, set separately for each knob, roller and the dial.
- Dragging a key, knob, fader or roller to another place of the same kind.
- Copying, pasting and clearing a control with the right mouse button or with Ctrl + C, Ctrl + V and Delete. Ctrl + Shift + V pastes only the look.
- A new page can be a copy of any page of any profile, together with its folders.
- Pressing or moving a control on a module selects it in the open Studio. It can be turned off in **Settings**.
- A red mark on a key whose action has just failed.

Actions and macros:

- A second action that takes turns with the first one, for example start and stop. The screen shows the action of the next press.
- A condition for a step of a macro: the state of the microphone, of OBS Studio or of a program.
- Typing a ready text, also with the current date and time.
- Keys F13–F24 on a list in the shortcut field.

### Changed

- The project contains parts based on [HubDeck](https://github.com/Przemotar/hubdeck). They are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## [0.26.0] - 2026-12-23

### Added

- Local API: other programs on the same computer can start macros and activate profiles. It is turned off by default, listens only on `127.0.0.1`, needs a token and refuses requests from web pages. Turn it on in **Integrations > Local API**. The commands are described in [docs/api.md](docs/api.md).
- A ready command with the token for a chosen macro or profile, for scripts and shortcuts.
- HTTP request: an action that sends a request to a chosen address, for example a webhook, from a key, a macro or a rule. It tells when the server answers with an error.

### Security

- The token of the local API is stored in the Windows Credential Manager and never gets into a profile file.
- An HTTP request never signs in with the Windows account, keeps no cookies and does not accept a user name or a password in the address.

## [0.25.0] - 2026-12-23

### Added

- Rules in **Automation > Rules**: an action or a macro that starts by itself. A rule waits for one of these events:
  - a program comes to the front, leaves the front, starts or closes,
  - a time on the chosen days of the week,
  - a reading of the computer goes above or below a limit for a chosen time,
  - OBS Studio starts, pauses or stops recording, starts or stops streaming or the virtual camera, activates a scene, connects or disconnects.
- Every rule can be turned off and tried out. It shows when it last started, what went wrong, and the present value of its reading.
- Profile files contain the rules. Loaded rules are turned off until the user turns them on.
- A macro shows which rules start it.

### Notes

- A rule starts when something changes, and not because it was already so when the application or the rule was turned on.
- A time that passed while the computer was asleep or the application was closed is skipped.
- A rule that starts more than five times in ten seconds rests for a minute, so rules that start each other do not run without an end.

## [0.24.1] - 2026-12-23

### Added

- A program can open a chosen page of the keys, and not only a profile. After switching to another program, the previous profile and page return.
- Integrations are shown as tiles or as a list, with the state of the connection. Choosing one opens its settings.
- The action library has a list of integrations with the recently used first. The search also finds the actions of an integration by its name.

### Changed

- Programs that activate a profile are set in one place: **Automation > Profiles and pages**. The option in the menu of the profile was removed, and the existing settings are kept.
- Actions of an integration are shown after choosing it, in **Studio** and in the steps of a macro, so the main list stays short.
- The steps of a macro are chosen by category or with the search, like in **Studio**.
- Starting a program, opening a folder and opening a website belong to the **System** category. The **Programs** and **Streaming** categories were removed.
- More space between the elements of the **Automation** page.

### Fixed

- The page shown before the first macro is added is centered again.

## [0.24.0] - 2026-12-23

### Added

- **OBS Studio** on the **Integrations** page. The connection uses the WebSocket server built into OBS (version 28 or newer). OBS may be started later or restarted: the connection returns by itself, and everything else works without it.
- Actions for OBS: recording, pausing the recording, streaming, the virtual camera, choosing a scene, showing or hiding a source, and muting an audio source. Each of them can switch, or always turn on or off. All of them can be used in macros.
- **Volume of an OBS source** on a fader, knob, roller or the dial, and as a level in a macro. The dial and the light of a knob follow the volume that is set in OBS.
- The keys and the dial show the real state from OBS: a green frame for an active action, the time of a recording or a stream, a hidden source and a muted one. An action that cannot work now, because OBS is closed or has no such scene, is dimmed, and its settings say why.
- Scenes, sources and recording actions are read from the profiles of the original MasterHUB. A source has to be chosen again, because the file has only its number.

### Security

- The OBS password is stored in the Windows Credential Manager. It is never shown again, and it is not a part of profiles or exported files.

### Known limitations

- Scenes and sources are remembered by their names. After a name is changed in OBS, it has to be chosen again.
- The volume of a source can be set up to 0 dB, like with the slider in OBS.
- A fader that was moved while OBS was closed does not set the volume later. The next movement does.
- A connection to OBS on another computer is not encrypted, because the server in OBS does not offer it. The password itself is not sent.
- Uninstalling the application does not remove the password. It can be removed on the **Integrations** page, or in the Windows Credential Manager.

## [0.23.0] - 2026-12-23

### Added

- A profile can be activated by programs: **Activate with a program** in the menu of the profile. When you switch to one of the chosen programs, the profile is activated, and when you switch to another one, the previous profile returns. This also works while the window is closed to the background. Profiles without a chosen program work as before.
- **Screen brightness** works on the dial, the knobs, the rollers and the faders, for all screens, the main one, or the one with the pointer. It sets the built-in screen of a laptop and external monitors that support DDC/CI. In a macro it sets a chosen level.
- Actions: locking the computer, and sleep or hibernation. If the computer does not support the chosen method, the settings of the action say so.

### Changed

- Choosing a shortcut instead of a program file is refused with an explanation, because a shortcut has another name than the program that it starts.

### Fixed

- The same error of a slow action, such as opening a program, is shown once instead of repeatedly, as for the other actions.

### Known limitations

- A program that Windows does not let other programs check, for example one with an anti-cheat protection, cannot activate a profile.
- A macro that locks the computer or puts it to sleep runs only once, even if it is set to repeat.
- After a restart of the application, the profile activated by a program stays as the current one, because the previous one is not stored.
- Some monitors, docking stations and adapters do not pass DDC/CI on, and then the brightness of that screen cannot be set.

## [0.22.0] - 2026-12-23

### Added

- Actions: stop playing, previous track, undo, redo, copy, cut, paste, zoom in and out, scroll up and down, switching the desktop, a screenshot, and playing a sound from a file on the disk.
- Actions for turning and faders: changing the track, undo and redo, changing the desktop, and two shortcuts of your own, one for each direction.
- Loading profiles from the original MasterHUB (`.mhz` files) with their actions, folders, pictures, dial screen and lighting. After loading, a list shows what has no counterpart or has to be chosen again. Existing profiles stay unchanged.
- **As on the base** layout: each module is shown where it stands on the base. A module that is not on the base stands below it, or beside it when the base stands on its short side.
- Fader positions are read once after the module is connected, so the preview is right from the start. Reading them changes no volume.
- **Position of the base** in the layout panel: horizontal, on the left side, on the right side, upside down, or automatic. The pictures on the keys and the dial stay straight in each of them.
- **Match the screens to modules attached sideways** in the layout panel, off by default.

### Changed

- The modules are drawn with their real proportions, which fit the grid of the base.

### Fixed

- The vertical layout turned the screens to the wrong side. It now agrees with the **VERTICAL** mark on the base: the base is turned counterclockwise. In a folder the way back is therefore on the upper right key of the horizontal layout, which is then in the upper left corner.

### Known limitations

- The place of the Dual Roller on the base follows the documentation of the cmh-sdk project and has not been confirmed on a real base yet. The other modules have been.
- The automatic position depends on the sensor of the base. It reports only the left side, and it may stay silent for several seconds after a movement. The other positions have to be chosen by hand.
- Switching between several functions of a knob is not carried over from the original program. The function in use is loaded.

## [0.21.3] - 2026-12-23

### Added

- A recording shows the press and the release of a key separately, also while recording.
- Editing a recording: replacing a key or a mouse button, removing it, and changing the time before any press or release. A press and its release are always replaced and removed together.

### Fixed

- A timer or a stopwatch on a double click or a hold was not visible when the press had another action. Once started, it covers the icon until it is reset.
- Holding the control resets a timer on a double click as well, unless the hold has its own action.

## [0.21.2] - 2026-12-23

### Changed

- A recording is a sequence of keys that belongs to no program and no place on the screen. It is recorded in the window of the application, which shows every key and the time since the previous one at once. The step shows the same list.
- Mouse clicks and wheel movements are recorded only in the recording field and are played where the pointer is. Clicks that switch windows are no longer a part of a recording. Positions saved by version 0.21.1 are ignored.
- **Try it** waits three seconds when a macro presses keys, so that there is time to switch to another program.

### Fixed

- Keys were not recorded while the window of the application was active.
- A step that opens a program or a script waits until Windows has started it. Before, the next steps could overtake it.

## [0.21.1] - 2026-12-23

### Added

- Recording keys, mouse clicks and wheel movements into a macro. The times between them stay as recorded or are replaced with a fixed one, which can also be changed after recording. Movements of the pointer between clicks are not recorded.
- Repeating a macro: once, a given number of times or until it is stopped. Another press always stops an endless macro.
- **Ctrl + Shift + F9** ends a recording and stops all running macros. A stopped macro releases every key and mouse button that it holds down.

### Changed

- A macro that opens programs, folders, pages or scripts waits a second before each repetition.

### Known limitations

- A recording contains every pressed key, including passwords, and is saved as plain text next to the profiles and in the profile file.
- Windows does not pass keys and clicks between this application and programs that run as administrator.

## [0.21.0] - 2026-12-23

### Added

- Macros on the **Automation** page: several actions started one after another, with waits between them and volumes set to a chosen level. A macro is assigned to a key, a knob or the dial with the **Macro** action and also works while the window is closed.
- For each macro: whether a failed step stops it, and whether another press stops it or does nothing. A macro never runs twice at the same time.
- Macros are shared by all profiles and are included in the profile file.
- [Roadmap](docs/roadmap.md) and a form for integration requests.

### Fixed

- A test that sometimes failed on GitHub Actions.

## [0.20.0] - 2026-12-23

### Added

- English user interface. The language is chosen in Settings and changes at once, also on the screens of the modules, in the menu next to the clock and in messages. The first start uses the language of Windows: Polish, or English for every other language.

## [0.19.0] - 2026-12-23

### Added

- While a fader or a knob changes a volume, the dial shows the name of the program and the level. They disappear one second after the last movement. This can be turned off in Settings.

## [0.18.1] - 2026-12-23

The first beta version with a public installer. It also contains the changes listed under 0.18.0, which was not published.

### Changed

- The application is installed in `C:\Program Files\MasterHUB X`, for all users of the computer. The installer needs administrator rights.

### Fixed

- The Dual Roller was listed twice, and a message about its disconnection appeared although it was connected.

## [0.18.0] - 2026-12-22

### Added

- Installer in Polish and English, built by GitHub Actions from the public source code.
- Licenses of all libraries, installed together with the application.

### Fixed

- Updating or uninstalling a running application waits until the hardware part has closed. Before, its old file could be left behind.

### Changed

- Development builds no longer create library types that only mobile systems need. The build folder grows by about 1 GB less with each build.

## [0.17.0] - 2026-12-22

### Added

- Work in the background. Closing the window leaves the application next to the clock, where the keys, gauges and timers keep working. The first time, the application explains this. It can be turned off in Settings.
- Icon next to the clock. A click opens the window, and its menu changes the profile or quits the application.
- Start with Windows, without the window and with an automatic connection to the hardware. It is off by default and available in the installed application.
- Saving all profiles to a file and loading them back. Loaded profiles are added to the existing ones.

### Changed

- Only one copy of the application can run. A second start shows the window of the first one.

## [0.16.0] - 2026-12-22

### Added

- The Appearance tab sets what the dial or a key shows, independently of its actions. A screen can show a gauge, a clock, a timer, an icon or only a caption, also on a control without any action.
- Icon library with about 2000 icons and logos from Font Awesome Free. The search accepts Polish and English words, and the library works offline.
- Colors of the icon, of the caption and of the gauge from the full RGB palette.
- Caption at the top, in the middle or at the bottom of the screen, or no caption.
- Choice of any installed font, and separate sizes of the caption and of the icon or the value.
- Memory, free disk space and network gauges can show a number, a percentage or both. For the network it is a percentage of the link speed.
- Every function of the dial has its own appearance, including a picture.
- A timer or a stopwatch can be assigned to a double click or a hold.
- The style of one key can be copied to all keys of the open page.
- Screen only: a function of the dial that shows something and does nothing.

### Changed

- The action library is taller and grows with the window.
- A gauge and a clock are no longer actions. Existing ones are converted. A key that had a gauge still opens Task Manager, and this action can now be changed or removed.
- Changing or removing an action keeps the appearance of the control.

## [0.15.0] - 2026-12-22

### Added

- Gauges on the dial and on the keys: use, temperature and clock of the processor, use, temperature and memory of the graphics card, RAM, disk use, disk read and write speed, free disk space, download and upload speed, battery and time since the start of Windows. A press opens Task Manager.
- Clock with a choice of three looks.
- Timer with a chosen number of minutes. A press starts and pauses it, a hold starts it over. The end is announced with a sound, a message and a blinking screen, also when another page or profile is open.
- Stopwatch.
- All of them can be functions of the dial. In the mode with one function, the dial can show a gauge while turning changes the volume.

### Changed

- Messages appear at the top of the window, so they no longer cover the list of actions.

### Fixed

- A screen could stay unchanged when it was drawn while the application was updating its window.

### Known limitations

- Windows does not provide the processor temperature. It is read from LibreHardwareMonitor when that program is running with its web server turned on at the default port 8085.
- Gauges of the graphics card show the card with the most memory of its own.
- Network speed counts physical adapters only, so data in a VPN is not counted twice.
- Timers stop when the application is closed.

## [0.14.0] - 2026-12-22

### Added

- Several functions on the dial, up to 12. Turning the dial chooses a function and a press starts it. For functions that follow the movement, such as volume, turning then controls the function, and another press goes back to choosing. The dial screen shows the function and its place on the list.
- Double click as a third action of each key.
- Settings for the hold time (200 to 2000 ms) and the double click time (150 to 1000 ms).

### Known limitations

- On keys with a double click action, a single press starts only after the double click time has passed. Other keys are not delayed.
- A picture chosen for the dial is not shown while the dial has a list of functions.

## [0.13.0] - 2026-12-22

### Added

- "Folder przycisków" action: a key opens a new set of 15 keys with its own actions, captions and pictures. Folders can be nested without a limit.
- The upper left key of a folder always leads one level up. It cannot be reassigned, so the way back cannot be lost.
- The path of the open folder above the modules, and a double click on a key that opens its folder or page.
- "Poziom wyżej" as a target of the "Strona przycisków" action.

### Changed

- The action that opens a folder in File Explorer is now called "Folder na komputerze" and has a different icon.
- Removing the last key that opens a folder also removes the folder and everything inside. This can be undone.

## [0.12.0] - 2026-12-22

### Added

- "Poziom głośności" light effect: the ring of a knob changes color with the volume that the knob controls, between a selectable quiet and loud color. It also follows changes made outside of the application. Muted sound counts as zero.
- The preview shows the volume as an arc around each knob that controls the system, a program or the microphone.

### Changed

- The order of the knob lights was confirmed on a physical module.

### Known limitations

- A knob ring has one color at a time. The documented commands do not address its single LEDs, so the arc is shown only in the preview.
- With the new effect a ring stays dark when its knob controls no volume, or when the program is closed.

## [0.11.1] - 2026-12-22

### Changed

- "Pozycja fadera" shows the bottom color at 25% instead of 0%, because the module keeps a fader dark below that position.
- The preview shows the three LEDs of each fader, which the module turns on at 25%, 50% and 75%.
- "Migotanie" was renamed to "Woda". Its preview is an approximation of the firmware effect.

### Known limitations

- The three LEDs of a fader cannot be set separately. The color command has no visible effect for indexes 5 to 14, and all nine firmware effects keep a fader at the bottom dark. Tested on a physical module.

## [0.11.0] - 2026-12-22

### Added

- "Pozycja fadera" light effect: the color of each fader follows its position, between a selectable bottom and top color.

### Changed

- Separate colors of the faders and their order from left to right were confirmed on a physical module.
- Modules with a static light are checked for changes less often.

### Fixed

- `npm test` found no tests on Node.js 24.

### Known limitations

- A fader has one color at a time. The parts above and below the cap cannot have different colors.
- The faders report no position until one of them is moved after connecting. Until then the effect shows the middle color.

## [0.10.0] - 2026-12-22

### Added

- Dual Roller support. The left and right roller can be assigned turn actions. Decoded from reports recorded on a physical module.
- Flowing gradient between two colors, with a selectable direction.
- Separate lighting for the base, each knob and each fader.
- Live lighting preview in Studio, calculated in the same way as the colors sent to the modules.

### Changed

- Light effects are calculated by the application instead of the module firmware. "Migotanie" is the only remaining firmware effect.
- "Fala" was merged into "Tęcza" and "Błyski" into "Miganie", because the effects are nearly identical. Saved profiles are converted.
- The connection status no longer counts modules that are not plugged in.

### Fixed

- The speed setting had no visible effect on the modules. The firmware speed command is no longer used.

### Testing

- Automated tests compare the preview with the colors sent to the modules and check the report rate limit.
- Base and knobs accepted all effects on physical hardware. The animated effects have not been tested on a physical 5 Faders module yet.

## [0.9.0] - 2026-12-22

### Added

- Pictures on the key screens and on the dial. Keys without a picture show their icon and caption.
- An idle picture on the dial while it has no action and no picture of its own.
- Lighting for the base, knobs and faders: effect, color, brightness and speed. Lighting is not changed until an effect is selected.
- Brightness of the key and dial screens.
- Key pages: additional layouts for the 15 keys, with an action to open them.
- Program volume: a control stays assigned to one program. While the program is closed, the system volume is not changed, and the last fader level is applied when the program returns.
- "O programie" in the settings: version, authors, source code and license.
- A message when profiles cannot be saved because storage is full.
- License, contribution guide, security policy, issue templates and continuous integration.

### Changed

- The volume of the active program now covers all output devices, not only the default one.
- "Otwórz stronę" was renamed to "Strona internetowa" to distinguish it from key pages.
- Documentation was consolidated and translated into English.

### Testing

- Automated tests cover report contents, resending after a reconnection, pages and storage.
- The built application was tested with a simulated transport, including closing and restarting a program assigned to a fader.
- Physical modules accepted all pictures and lighting without errors and stayed connected. The visual result on the hardware still has to be confirmed.

## [0.8.0] - 2026-12-22

### Added

- Controls perform their actions, also while the window is minimized. Confirmed on physical hardware.
- Press and hold (0.5 s) as separate actions.
- File selection, shortcut recording and a button to try an action without the hardware.

## [0.7.0] - 2026-12-22

### Changed

- New user interface with a single menu, profile tabs, one action library and undo.
- Profiles from 0.6 are migrated. The original data is kept.

## [0.6.2] - 2026-12-22

### Changed

- Modules are drawn as vector graphics and follow the movement of the real controls.

## [0.6.1] - 2026-12-22

### Added

- The transport is restarted automatically after a failure.

### Fixed

- The installer now contains the HID transport.

## [0.6.0] - 2026-12-22

### Added

- USB hot-plug with a separate supervised worker for each module.

### Fixed

- Connecting and disconnecting no longer block the window.
- Values of a disconnected module are cleared.

## 0.4.0 – 0.5.6

Early development versions without a published source history.

- Separate HID transport process, input decoding for the dial, keys, knobs and faders, and the first Studio interface.
- Initialization of the 15 IPS Buttons and the IPS Dial. The working dial sequence is described in [docs/protocol.md](docs/protocol.md).
