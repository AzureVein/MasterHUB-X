# All functions

[Wersja polska](features.pl.md)

Every function of MasterHUB X, in the same groups as in the application. There are 157 of them. Most of them are for a press of a key, a knob or the dial. Those marked *turned* are for a knob, a fader, a roller or the dial that is turned or moved.

[Programs and files](#programs-and-files) · [Editing and text](#editing-and-text) · [Media](#media) · [Sound and microphone](#sound-and-microphone) · [Windows and screen](#windows-and-screen) · [Time and information](#time-and-information) · [Computer](#computer) · [Modules and pages](#modules-and-pages) · [OBS Studio](#obs-studio) · [Home Assistant](#home-assistant) · [Spotify](#spotify) · [Claude](#claude) · [WhatsApp](#whatsapp) · [Twitch](#twitch) · [Streamlabs Desktop](#streamlabs-desktop) · [On their own](#on-their-own)

The animations are recorded from the interface of the application with sample data. The windows next to the modules are drawings.

## Programs and files

<table>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/programs.webp" width="100%" alt="Start a program"></td>
    <td width="50%" valign="top"><b>Start a program</b><br>Opens the chosen program, file or shortcut, as a double click would. You can add its parameters after the name of the program.<br><br><b>Folder on the computer</b><br>Opens the chosen folder of the disk in Windows Explorer.<br><br><b>Website</b><br>Opens a page in the default browser. The key can show the icon of that page.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/game.webp" width="100%" alt="Start a game"></td>
    <td width="50%" valign="top"><b>Start a game</b><br>Starts a game from Steam, Epic Games, GOG or Xbox, or shows its window. Without a chosen game it shows all of them on the keys with covers.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/macro.webp" width="100%" alt="Macro"></td>
    <td width="50%" valign="top"><b>Macro</b><br>Performs the steps of a macro one after another. You create and record macros in the Automation tab.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/request.webp" width="100%" alt="HTTP request"></td>
    <td width="50%" valign="top"><b>HTTP request</b><br>Sends a request to the given address, for example to a webhook or a device at home. For people who know such an address and what it does.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/script.webp" width="100%" alt="Run a script"></td>
    <td width="50%" valign="top"><b>Run a script</b><br>Runs your script: PowerShell (.ps1) or a batch file (.bat, .cmd).</td>
  </tr>
</table>

## Editing and text

<table>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/shortcut.webp" width="100%" alt="Keyboard shortcut"></td>
    <td width="50%" valign="top"><b>Keyboard shortcut</b><br>Presses a keyboard shortcut for you, for example Ctrl + Z. It goes to the program that is active at that moment.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/clipboard.webp" width="100%" alt="Copy to clipboard"></td>
    <td width="50%" valign="top"><b>Copy to clipboard</b><br>Copies a prepared text to the clipboard, and you paste it where you want. In a macro it can be one of the steps.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/text.webp" width="100%" alt="Type text"></td>
    <td width="50%" valign="top"><b>Type text</b><br>Types a prepared text where the cursor is. Useful for an address, a signature or a ready reply.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/copy.webp" width="100%" alt="Copy"></td>
    <td width="50%" valign="top"><b>Copy</b><br>Copies the selection to the clipboard, like Ctrl + C.<br><br><b>Cut</b><br>Cuts the selection and keeps it in the clipboard, like Ctrl + X.<br><br><b>Paste</b><br>Pastes the clipboard, like Ctrl + V.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/undo.webp" width="100%" alt="Undo"></td>
    <td width="50%" valign="top"><b>Undo</b><br>Undoes the last change in the active program, like Ctrl + Z.<br><br><b>Redo</b><br>Brings back what has just been undone. If it does not work in your program, choose the other shortcut.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/scroll.webp" width="100%" alt="Scroll up"></td>
    <td width="50%" valign="top"><b>Scroll up</b><br>Scrolls up what is under the pointer.<br><br><b>Scroll down</b><br>Scrolls down what is under the pointer.<br><br><b>Zoom in</b><br>Zooms in in the active program, like Ctrl and the mouse wheel.<br><br><b>Zoom out</b><br>Zooms out in the active program, like Ctrl and the mouse wheel.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/clips.webp" width="100%" alt="Last copied things"></td>
    <td width="50%" valign="top"><b>Last copied things</b><br>Shows up to 24 texts, pictures and files that you have copied. A press pastes the chosen one. Skips passwords that a password manager marks as private.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/crank.webp" width="100%" alt="Crank"></td>
    <td width="50%" valign="top"><b>Crank</b><br>Press it, do something once on the keyboard and press it again. Then every step of the Dial does the same, and turning left undoes it.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/turn-scroll.webp" width="100%" alt="Scrolling"></td>
    <td width="50%" valign="top"><b>Scrolling</b> <i>(turned)</i><br>Scrolls what is under the pointer, like the mouse wheel: up and down, or sideways.<br><br><b>Zoom</b> <i>(turned)</i><br>Zooms in and out in the active program, like Ctrl and the mouse wheel.<br><br><b>Two shortcuts</b> <i>(turned)</i><br>Turning left and right presses two different keyboard shortcuts of your choice.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/timeline.webp" width="100%" alt="Timeline"></td>
    <td width="50%" valign="top"><b>Timeline</b> <i>(turned)</i><br>Moves with the left and right arrows, for example frame by frame in a video editor.<br><br><b>Undo and redo</b> <i>(turned)</i><br>Turning left undoes changes in the active program, and turning right brings them back.</td>
  </tr>
</table>

## Media

<table>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/play.webp" width="100%" alt="Play / pause"></td>
    <td width="50%" valign="top"><b>Play / pause</b><br>Pauses the music or the film, and the next press resumes it. Works in the program that has played something last.<br><br><b>Stop playback</b><br>Ends the playback of music or a film. Not every program supports it; then use "Play / pause".<br><br><b>Previous track</b><br>Goes back to the previous track in the program that is playing.<br><br><b>Next track</b><br>Goes to the next track in the program that is playing.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/song.webp" width="100%" alt="Current track"></td>
    <td width="50%" valign="top"><b>Current track</b><br>Shows the cover, title, artist and progress bar from the program that plays now. A press pauses and resumes. It can take several keys.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/shuffle.webp" width="100%" alt="Shuffle"></td>
    <td width="50%" valign="top"><b>Shuffle</b><br>Turns shuffle on or off in the program that is playing. The key shows whether it is on.<br><br><b>Repeating</b><br>Switches between repeating the list, repeating one track and no repeating. The key shows which one is on.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/seek.webp" width="100%" alt="Move inside the song"></td>
    <td width="50%" valign="top"><b>Move inside the song</b> <i>(turned)</i><br>Moves the playing song forward and back, and the dial shows the new time. A fader sets the place in the whole song.<br><br><b>Change track</b> <i>(turned)</i><br>Turning right plays the next track, and turning left the previous one.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/camera.webp" width="100%" alt="Camera settings"></td>
    <td width="50%" valign="top"><b>Camera settings</b> <i>(turned)</i><br>Changes the zoom, the brightness, the focus or the warmth of a webcam. The Dial can show what the camera sees meanwhile.<br><br><b>Remembered camera settings</b><br>Brings back remembered settings of the camera, for example one for the day and another for the evening.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/clip-save.webp" width="100%" alt="Save a clip of the game"></td>
    <td width="50%" valign="top"><b>Save a clip of the game</b><br>Saves the last moments of the game with NVIDIA, Medal or Game Bar, and confirms only when the file is really there.</td>
  </tr>
</table>

## Sound and microphone

<table>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/mute.webp" width="100%" alt="Mute microphone"></td>
    <td width="50%" valign="top"><b>Mute microphone</b><br>Mutes the microphone in the whole system, and the next press turns it on. It can also work only while you hold the key.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/mute-program.webp" width="100%" alt="Mute a program"></td>
    <td width="50%" valign="top"><b>Mute a program</b><br>Mutes one chosen program, and the next press brings its sound back. Other programs keep playing.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/sound-device.webp" width="100%" alt="Change speakers or microphone"></td>
    <td width="50%" valign="top"><b>Change speakers or microphone</b><br>Changes the default speakers or microphone in Windows. With two devices chosen, every press switches between them.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/sound.webp" width="100%" alt="Play a sound"></td>
    <td width="50%" valign="top"><b>Play a sound</b><br>Plays a sound file from the disk, for example a fanfare, with its own volume and on the chosen speakers. The next press stops it or plays it again.<br><br><b>Stop sounds</b><br>Silences all sounds that the keys have started. Music in other programs goes on.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/volume.webp" width="100%" alt="Volume"></td>
    <td width="50%" valign="top"><b>Volume</b> <i>(turned)</i><br>Changes the volume of the whole computer, or only of the program you are using.<br><br><b>Program volume</b> <i>(turned)</i><br>Changes the volume of one program. The assignment stays also while the program is closed.<br><br><b>Volume of other programs</b> <i>(turned)</i><br>Changes all programs with sound except those that have a fader or a knob of their own on this page.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/microphone.webp" width="100%" alt="Microphone level"></td>
    <td width="50%" valign="top"><b>Microphone level</b> <i>(turned)</i><br>Changes the level of the default microphone, which is how loud others hear you.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/monitor-volume.webp" width="100%" alt="Monitor volume"></td>
    <td width="50%" valign="top"><b>Monitor volume</b> <i>(turned)</i><br>Changes the volume of the speakers built into the monitor. The monitor needs its DDC/CI control turned on.</td>
  </tr>
</table>

## Windows and screen

<table>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/desktop.webp" width="100%" alt="Switch desktop"></td>
    <td width="50%" valign="top"><b>Switch desktop</b><br>Goes to the neighboring virtual desktop of Windows, or shows the desktop by hiding the windows.<br><br><b>Change desktop</b> <i>(turned)</i><br>Turning goes through the virtual desktops of Windows.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/screenshot.webp" width="100%" alt="Screenshot"></td>
    <td width="50%" valign="top"><b>Screenshot</b><br>Takes a screenshot: of a selected area, of the whole screen to a file, or of the active window to the clipboard.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/place.webp" width="100%" alt="Place the window"></td>
    <td width="50%" valign="top"><b>Place the window</b><br>Moves the window that you work in: to a half, a quarter or a third of the screen, to the middle, to the full screen or to the next screen.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/window-set.webp" width="100%" alt="Set of windows"></td>
    <td width="50%" valign="top"><b>Set of windows</b><br>Puts several windows where you have remembered them, also on two screens. Starts programs that are closed.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/windows.webp" width="100%" alt="Open windows"></td>
    <td width="50%" valign="top"><b>Open windows</b><br>Shows all open windows on the keys, with live pictures. A press goes to the window, and holding shows a preview. Chosen programs can be hidden.<br><br><b>Window of a program</b><br>Shows a live picture of the window of the chosen program. A press goes to that window, and the next one to the next window of the program.<br><br><b>Look at a window</b><br>While you hold the key, a large picture of the window of the chosen program is on the screen. Then it goes away, and all windows stay in their places.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/tabs.webp" width="100%" alt="Browser tabs"></td>
    <td width="50%" valign="top"><b>Browser tabs</b><br>Shows the open tabs of your browser on the keys. A press goes to the tab and a hold closes it. Private windows are left out.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/tab-dial.webp" width="100%" alt="Choose a tab"></td>
    <td width="50%" valign="top"><b>Choose a tab</b> <i>(turned)</i><br>Turning shows the open tabs of your browser on the dial. A press of the dial goes to the one you see, and a hold closes the list.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/screen-part.webp" width="100%" alt="Part of the screen"></td>
    <td width="50%" valign="top"><b>Part of the screen</b><br>Shows a chosen part of the screen or of a window live, for example a counter or a progress bar. A press goes to that window. It can also blink when the picture stops changing.</td>
  </tr>
</table>

## Time and information

<table>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/display.webp" width="100%" alt="Display only"></td>
    <td width="50%" valign="top"><b>Display only</b><br>Starts nothing. It keeps a clock, a gauge or a picture on the Dial as one of the functions to choose.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/timer.webp" width="100%" alt="Timer"></td>
    <td width="50%" valign="top"><b>Timer</b><br>Counts down the set time and ends with a sound. A press starts and pauses it, a hold sets it again.<br><br><b>Stopwatch</b><br>Measures time on the screen of a key or of the Dial. A press starts and pauses it, a hold resets it.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/pomodoro.webp" width="100%" alt="Pomodoro"></td>
    <td width="50%" valign="top"><b>Pomodoro</b><br>Counts down work and breaks in turns, with a long break after a few rounds. A press starts, pauses and moves on, a hold starts over.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/weather.webp" width="100%" alt="Weather"></td>
    <td width="50%" valign="top"><b>Weather</b><br>Shows the weather in a chosen place. A press changes the view: now, today, tomorrow and the chance of rain.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/calendar.webp" width="100%" alt="Calendar"></td>
    <td width="50%" valign="top"><b>Calendar</b><br>Shows the next meeting from a calendar and the time left. A press opens the link to the call, if the meeting has one.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/gauges.webp" width="100%" alt="Gauges in turn"></td>
    <td width="50%" valign="top"><b>Gauges in turn</b><br>Shows the state of the computer, for example processor usage. A press goes to the next gauge on your list.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/command.webp" width="100%" alt="Value from a command"></td>
    <td width="50%" valign="top"><b>Value from a command</b><br>Runs your command from time to time and shows its result, for example a value from your own script. A press runs it at once.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/value.webp" width="100%" alt="Value from an address"></td>
    <td width="50%" valign="top"><b>Value from an address</b><br>Shows a number or a short text from an address on the internet or in the home network. A press reads it again or opens a page.</td>
  </tr>
</table>

## Computer

<table>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/lock.webp" width="100%" alt="Lock the computer"></td>
    <td width="50%" valign="top"><b>Lock the computer</b><br>Shows the sign-in screen of Windows, like Win + L. Programs keep running.<br><br><b>Sleep</b><br>Puts the computer to sleep or hibernates it. Hibernation uses no power, but the computer wakes up more slowly.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/monitor-input.webp" width="100%" alt="Monitor input"></td>
    <td width="50%" valign="top"><b>Monitor input</b><br>Changes the picture source of a monitor, for example from the computer to a console. DDC/CI control has to be on in the monitor.<br><br><b>Monitor input by turning</b> <i>(turned)</i><br>Turning goes through the chosen inputs of a monitor, which changes when you stop turning. The monitor needs DDC/CI control turned on.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/shutdown.webp" width="100%" alt="Turn off the computer"></td>
    <td width="50%" valign="top"><b>Turn off the computer</b><br>Turns the computer off, restarts it or signs you out. It counts down 10 seconds first, and a second press cancels it. Unsaved work may hold it up.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/away.webp" width="100%" alt="Someone came in"></td>
    <td width="50%" valign="top"><b>Someone came in</b><br>For when somebody comes to your desk: mutes the microphone, stops the playback, hides the windows and mutes the programs that are still playing. The second press brings back everything but the microphone.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/brightness.webp" width="100%" alt="Screen brightness"></td>
    <td width="50%" valign="top"><b>Screen brightness</b> <i>(turned)</i><br>Changes the brightness of the monitor. An external one needs its DDC/CI control turned on.</td>
  </tr>
</table>

## Modules and pages

<table>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/next-turn.webp" width="100%" alt="Next function of the knob"></td>
    <td width="50%" valign="top"><b>Next function of the knob</b><br>Switches what the knob controls, for example from the volume to the microphone. You add more functions in the panel of the knob.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/page-turn.webp" width="100%" alt="Turning pages"></td>
    <td width="50%" valign="top"><b>Turning pages</b> <i>(turned)</i><br>Turning goes to the next or the previous page of keys. On a fader every page has its own place.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/keep-place.webp" width="100%" alt="Keep the place"></td>
    <td width="50%" valign="top"><b>Keep the place</b><br>Keeps on this key the page, the folder or the program in front of you. On holding, it replaces what a usual press does.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/night-mode.webp" width="100%" alt="Night mode"></td>
    <td width="50%" valign="top"><b>Night mode</b><br>Dims the screens and the lights of the modules and, if you want, turns on a theme for the night. Set the hours and the brightness in the Look and lighting tab.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/other-side.webp" width="100%" alt="Other side of the key"></td>
    <td width="50%" valign="top"><b>Other side of the key</b><br>Shows another picture or value on the key and comes back after a moment. It works best on a double press or a hold.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/lights.webp" width="100%" alt="Module lights"></td>
    <td width="50%" valign="top"><b>Module lights</b><br>Turns the light of the modules on or off, or changes its effect or color.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/profile.webp" width="100%" alt="Switch profile"></td>
    <td width="50%" valign="top"><b>Switch profile</b><br>Switches all modules to another profile, which is another set of functions.<br><br><b>Automatic change of profiles</b><br>Pauses and resumes changing the profile together with the program, for example when you want to stay with one profile for a while.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/folder.webp" width="100%" alt="Button folder"></td>
    <td width="50%" valign="top"><b>Button folder</b><br>Replaces the keys with the contents of a folder, and one of them goes back up. It can also start a program.<br><br><b>Button page</b><br>Shows another page of keys: a chosen one, the next one or the previous one. In a macro and in a rule it can also be a folder.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/module-brightness.webp" width="100%" alt="Module brightness"></td>
    <td width="50%" valign="top"><b>Module brightness</b> <i>(turned)</i><br>Changes the brightness of the screens on the modules, of their lights, or of both.</td>
  </tr>
</table>

## OBS Studio

Recording, streaming, scenes, sources and sound on keys, knobs and faders. They appear after the integration has been connected on the `Integrations` page.

<table>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/obs-record.webp" width="100%" alt="Record in OBS"></td>
    <td width="50%" valign="top"><b>Record in OBS</b><br>Starts recording in OBS, and the next press ends it. The key shows the time of the recording.<br><br><b>Pause recording</b><br>Pauses the running recording in OBS, and the next press resumes it in the same file.<br><br><b>Stream in OBS</b><br>Starts a live stream from OBS, and the next press ends it. The key shows its time.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/obs-scene.webp" width="100%" alt="OBS scene"></td>
    <td width="50%" valign="top"><b>OBS scene</b><br>Switches OBS to the chosen scene. The key stands out while that scene is on air.<br><br><b>Show or hide a source</b><br>Shows or hides one source in a scene of OBS, for example a camera or a caption.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/obs-replay.webp" width="100%" alt="Replay buffer"></td>
    <td width="50%" valign="top"><b>Replay buffer</b><br>Makes OBS keep the last moments in memory all the time. Without it you cannot save a replay.<br><br><b>Save replay</b><br>Saves the last moments from OBS to a file. The replay buffer has to be on.<br><br><b>OBS virtual camera</b><br>Offers the picture from OBS as a camera that you can choose in a program for calls. The next press turns it off.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/obs-studio.webp" width="100%" alt="Studio mode in OBS"></td>
    <td width="50%" valign="top"><b>Studio mode in OBS</b><br>Turns on studio mode in OBS. You then see the scene that you prepare apart from the one that viewers watch.<br><br><b>Scene in the OBS preview</b><br>Prepares the chosen scene in the preview of studio mode. Viewers see it only after the transition.<br><br><b>Transition in OBS</b><br>Shows viewers the scene from the preview of studio mode. You can choose a transition for it, for example a fade.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/obs-scenes.webp" width="100%" alt="OBS scenes"></td>
    <td width="50%" valign="top"><b>OBS scenes</b> <i>(turned)</i><br>Turning goes through the scenes of OBS in their order, on air at once or only in the preview.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/obs-filter.webp" width="100%" alt="Turn an OBS filter on or off"></td>
    <td width="50%" valign="top"><b>Turn an OBS filter on or off</b><br>Turns one filter of a source or a scene on and off, for example a background blur or a color correction.<br><br><b>Change a text in OBS</b><br>Puts your text into a text source in OBS, for example “Be right back”. An empty field clears it.<br><br><b>Control media in OBS</b><br>Plays, pauses or restarts a film or a sound that is a source in OBS.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/obs-save.webp" width="100%" alt="Screenshot from OBS"></td>
    <td width="50%" valign="top"><b>Screenshot from OBS</b><br>Saves a picture of a scene or a source as a PNG file in the recordings folder of OBS, without windows and the pointer.<br><br><b>Split the recording</b><br>Closes the current file of the recording and goes on in a new one. Automatic file splitting has to be on in OBS.<br><br><b>Add a chapter to the recording</b><br>Marks a place in the recording that you will find easily later. It works in the Hybrid MP4 format.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/obs-sets.webp" width="100%" alt="Scene collection in OBS"></td>
    <td width="50%" valign="top"><b>Scene collection in OBS</b><br>Changes the whole set of scenes in OBS, for example from a podcast to gaming. It does not work while recording.<br><br><b>OBS profile</b><br>Changes the profile with the settings of OBS, for example the quality of a recording. It does not work while recording.<br><br><b>OBS hotkey</b><br>Runs any hotkey from the settings of OBS, also one of a plugin, even when it has no keys.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/obs-stats.webp" width="100%" alt="State of OBS"></td>
    <td width="50%" valign="top"><b>State of OBS</b><br>Shows lost frames, smoothness, processor use, upload speed or free space. A press does nothing.<br><br><b>Refresh a page in OBS</b><br>Loads again a page that is a source in OBS, for example a chat or alerts that got stuck.<br><br><b>Open an OBS projector</b><br>Opens the picture from OBS in a window of its own or on the whole chosen monitor.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/obs-sound.webp" width="100%" alt="Mute an OBS source"></td>
    <td width="50%" valign="top"><b>Mute an OBS source</b><br>Mutes one source of sound in OBS, and the next press turns it on. The sound in Windows does not change.<br><br><b>Volume of an OBS source</b> <i>(turned)</i><br>Changes the volume of one source of sound in OBS. The sound in Windows does not change.</td>
  </tr>
</table>

## Home Assistant

Lights, plugs, blinds, scenes and sensors of your home. They appear after the integration has been connected on the `Integrations` page.

<table>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/home-switch.webp" width="100%" alt="Turn a device on or off"></td>
    <td width="50%" valign="top"><b>Turn a device on or off</b><br>Turns a light, a plug or another device of Home Assistant on or off. The key shows whether it is on.<br><br><b>Start a scene or a script</b><br>Starts a scene, a script, an automation or a button of Home Assistant.<br><br><b>Show the state of a device</b><br>Shows a state from Home Assistant on a key or on the Dial, for example a temperature or whether a door is open. A press does nothing.<br><br><b>Own action of Home Assistant</b><br>Calls any action of Home Assistant with your own data. For people who know its name from the developer tools.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/home-level.webp" width="100%" alt="Brightness or level of a device"></td>
    <td width="50%" valign="top"><b>Brightness or level of a device</b> <i>(turned)</i><br>Changes the brightness of a light, the volume of a player, the position of a blind or the speed of a fan of Home Assistant.</td>
  </tr>
</table>

## Spotify

The current track with its cover, likes, playlists, the queue and devices. They appear after the integration has been connected on the `Integrations` page.

<table>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/spotify-like.webp" width="100%" alt="Like the track"></td>
    <td width="50%" valign="top"><b>Like the track</b><br>Adds the playing track to Liked Songs in Spotify, and the next press removes it. The key shows whether the track is liked.<br><br><b>Add the track to a playlist</b><br>Adds the track that Spotify is playing to the chosen playlist.<br><br><b>Remove the track from the playlist</b><br>Removes the playing track from the playlist it is played from, and starts the next one. Works on your own playlists.<br><br><b>Next in the queue</b><br>Shows on a key or on the dial what plays after the current track. A press starts it at once.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/spotify-playlist.webp" width="100%" alt="Play a playlist"></td>
    <td width="50%" valign="top"><b>Play a playlist</b><br>Starts the chosen playlist in Spotify. If Spotify is closed, it opens it first.<br><br><b>Change the Spotify device</b><br>Moves the music to the chosen device, for example a phone or a speaker, or every time to the next one. Spotify has to be open on it.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/spotify-pick.webp" width="100%" alt="Choose a playlist on the dial"></td>
    <td width="50%" valign="top"><b>Choose a playlist on the dial</b><br>The dial shows the covers of your playlists. Turning goes to the next one, a press plays it, and a hold closes the choice.<br><br><b>Browse playlists</b> <i>(turned)</i><br>Turning shows the covers of your playlists on the dial at once. A press of the dial plays the one that is shown.<br><br><b>Volume of the Spotify device</b> <i>(turned)</i><br>Changes the volume of the device that Spotify plays on now, also of a speaker. Phones usually do not allow it.</td>
  </tr>
</table>

## Claude

Sessions of Claude Code and of the Claude application, answers from the modules, limits and an assistant. They appear after the integration has been connected on the `Integrations` page.

<table>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/claude-sessions.webp" width="100%" alt="AI session"></td>
    <td width="50%" valign="top"><b>AI session</b><br>Shows one of the open sessions and whether the AI works in it, asks or has finished. A press opens the window of this session.<br><br><b>Browse AI sessions</b> <i>(turned)</i><br>Turning goes through the sessions of Claude, ChatGPT and Gemini on the key or the dial with the “Most urgent” session. The most urgent one returns after 10 seconds.<br><br><b>AI limit</b><br>Shows how much of the limit of your Claude or ChatGPT subscription is used and when it renews. A press opens the page with the usage.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/claude-answer.webp" width="100%" alt="Answer the AI"></td>
    <td width="50%" valign="top"><b>Answer the AI</b><br>When Claude shows a list of answers, the key shows one of them, and a press chooses it. Without a question the key is dimmed.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/claude-prompt.webp" width="100%" alt="Send a prompt to Claude"></td>
    <td width="50%" valign="top"><b>Send a prompt to Claude</b><br>Sends a ready prompt to a session that waits for you. In a terminal at once, and in the Claude app it types the prompt and waits for Enter.<br><br><b>Choose a prompt on the Dial</b><br>The Dial shows your list of prompts. Turning chooses, a press sends to Claude, and holding closes the list.<br><br><b>Interrupt Claude</b><br>Interrupts Claude in a terminal, like the Esc key. The conversation stays, so you can write at once what to do next.<br><br><b>New Claude session</b><br>Opens a new Claude Code session in a chosen folder, in the Claude app or in a terminal, with a ready prompt or without one.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/assistant.webp" width="100%" alt="Open the assistant"></td>
    <td width="50%" valign="top"><b>Open the assistant</b><br>Opens a conversation in the window with the chosen assistant: Claude, ChatGPT or Gemini. The screen shows which one is chosen now.<br><br><b>Choose the assistant</b> <i>(turned)</i><br>Turning chooses the assistant that you talk to in the window. It goes only through those that you have on the computer.</td>
  </tr>
</table>

## WhatsApp

Chats with chosen people, shortcuts of the app and the number of unread chats. They appear after the integration has been connected on the `Integrations` page.

<table>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/whatsapp.webp" width="100%" alt="Unread in WhatsApp"></td>
    <td width="50%" valign="top"><b>Unread in WhatsApp</b><br>Shows how many chats in WhatsApp have unread messages. A press opens WhatsApp.<br><br><b>Write to a person</b><br>Opens the chat with the chosen number in WhatsApp and writes your message there. You send it with Enter.<br><br><b>Shortcut in WhatsApp</b><br>Shows the window of WhatsApp and does the chosen thing there, for example goes to the next chat or mutes the open one.</td>
  </tr>
</table>

## Twitch

Viewers, chat, clips, markers, ads, and the title and the category of the stream. They appear after the integration has been connected on the `Integrations` page.

<table>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/twitch-live.webp" width="100%" alt="Numbers from Twitch"></td>
    <td width="50%" valign="top"><b>Numbers from Twitch</b><br>Shows the number of viewers, the time of the stream or the number of followers. A press opens the stream panel on Twitch.<br><br><b>Change the title and category</b><br>Sets the title and the category of the stream with one press. The key shows whether Twitch has them now.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/twitch-chat.webp" width="100%" alt="Write in the Twitch chat"></td>
    <td width="50%" valign="top"><b>Write in the Twitch chat</b><br>Sends a ready message to the chat of your channel, for example a greeting or a link.<br><br><b>Twitch chat mode</b><br>Turns a limit of the chat on and off: followers only, subscribers only, emotes only, slow mode or the shield.<br><br><b>Clear the Twitch chat</b><br>Removes all messages from the chat of your channel. This cannot be undone.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/twitch-moment.webp" width="100%" alt="Marker in the stream"></td>
    <td width="50%" valign="top"><b>Marker in the stream</b><br>Marks a moment of the stream, so that you find it easily on Twitch while editing. Works only live.<br><br><b>Make a clip on Twitch</b><br>Makes a clip of the last moments of the stream and copies the link, opens the clip or sends it to the chat. Works only live.<br><br><b>Ad on Twitch</b><br>Runs an ad of the chosen length for the viewers. Works during a stream on the channel of a partner or an affiliate.</td>
  </tr>
</table>

## Streamlabs Desktop

Streaming, recording, scenes, sources and sound in Streamlabs. They appear after the integration has been connected on the `Integrations` page.

<table>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/labs-stream.webp" width="100%" alt="Stream in Streamlabs"></td>
    <td width="50%" valign="top"><b>Stream in Streamlabs</b><br>Starts and ends the stream in Streamlabs Desktop. The key shows how long it lasts.<br><br><b>Record in Streamlabs</b><br>Starts and ends recording in Streamlabs Desktop. The key shows the time of the recording.<br><br><b>Replay buffer in Streamlabs</b><br>Turns on the buffer in Streamlabs that always remembers the last moments. Without it no replay can be saved.<br><br><b>Save a replay in Streamlabs</b><br>Saves the last moments from the replay buffer in Streamlabs to a file.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/labs-scene.webp" width="100%" alt="Scene in Streamlabs"></td>
    <td width="50%" valign="top"><b>Scene in Streamlabs</b><br>Switches Streamlabs to the chosen scene. The key shows which one is on air.<br><br><b>Show or hide a source in Streamlabs</b><br>Shows or hides one source in a scene of Streamlabs, for example the camera.<br><br><b>Studio mode in Streamlabs</b><br>Turns on the studio mode in Streamlabs. You then see separately the scene that you prepare and the one that the viewers watch.<br><br><b>Transition in Streamlabs</b><br>In the studio mode shows the viewers the scene from the preview of Streamlabs.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/labs-sound.webp" width="100%" alt="Mute a source in Streamlabs"></td>
    <td width="50%" valign="top"><b>Mute a source in Streamlabs</b><br>Mutes one audio source in Streamlabs, and the next press unmutes it. The sound in Windows does not change.<br><br><b>Volume of a source in Streamlabs</b> <i>(turned)</i><br>Changes the volume of one audio source in Streamlabs. The sound in Windows does not change.</td>
  </tr>
</table>

## On their own

The modules can do this without any function on a control. Each of these can be turned off in the settings.

<table>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/call.webp" width="100%" alt="A call starts, and the dial becomes the mute button"></td>
    <td width="50%" valign="top"><b>A call starts, and the dial becomes the mute button</b><br>One press turns the microphone off and on. Works with Teams, Zoom, Discord, Google Meet, WhatsApp and other programs that use the microphone.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/dial-screenshot.webp" width="100%" alt="A new screenshot waits on the dial"></td>
    <td width="50%" valign="top"><b>A new screenshot waits on the dial</b><br>A press pastes it where you are writing.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/dial-song.webp" width="100%" alt="The next track introduces itself"></td>
    <td width="50%" valign="top"><b>The next track introduces itself</b><br>The dial shows its title and cover for a moment, in one of several styles.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/hold.webp" width="100%" alt="Hold a key, turn the dial"></td>
    <td width="50%" valign="top"><b>Hold a key, turn the dial</b><br>While the key of a program is held, the dial changes the volume of that program. Let go, and the dial is what it was.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="images/clips/claude-question.webp" width="100%" alt="Claude Code asks on the dial"></td>
    <td width="50%" valign="top"><b>Claude Code asks on the dial</b><br>Turn to choose an answer, press to send it.</td>
  </tr>
</table>
