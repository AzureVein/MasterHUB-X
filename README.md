# MasterHUB X

[![CI](https://github.com/AzureVein/MasterHUB-X/actions/workflows/ci.yml/badge.svg)](https://github.com/AzureVein/MasterHUB-X/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

An open-source control center for Cooler Master MasterHUB modules on Windows 11. It works without the vendor software and is built with Rust, Tauri 2 and React.

[Polska wersja](README.pl.md)

![Studio with the module layout, action library and inspector](docs/images/studio.png)

> [!NOTE]
> MasterHUB X is beta software, tested on one set of modules. The user interface is available in English and Polish.

## Features

- **Actions** for every control: programs, folders, websites, scripts, keyboard shortcuts, media keys, sounds, screenshots, typing a ready text, undo, copy and paste, virtual desktops, microphone mute, scrolling, zoom, volume, screen brightness, locking the computer and sleep.
- **Per-program volume.** A fader or knob stays assigned to its program, even while that program is closed. One control can also change the volume of all other programs. The dial can show its name while the volume changes.
- **Gauges, clock, timer and stopwatch** on the dial and on the keys: processor, graphics card, memory, disks, network and battery.
- **Dial with several functions**: turning chooses a function and a press starts it.
- **Press, double click and hold** on the keys, the knobs and the dial, with adjustable times. Two actions can take turns on one key.
- **Turning** that does more when it is quick, or works in the opposite direction, set for each control.
- **Easy arranging**: controls can be dragged, copied and pasted, and a page can be a copy of another one.
- **Key folders and pages**: a key opens another layout of the 15 keys. Folders can be nested, and their upper left key always leads one level up.
- **Appearance** of every screen, independent of the action: pictures, about 2000 icons, colors, fonts and text position.
- **Lighting** for the base and for each knob and fader: static colors, flowing gradients, fader colors that follow the position, knob colors that follow the volume and other effects, with a live preview.
- **Macros**: several actions, waits, volume and brightness levels started with one press, steps with a condition, recorded keys and mouse clicks that can be edited, repeating.
- **Rules**: an action or a macro started by a program, a time, a reading of the computer or an event in OBS Studio.
- **Profiles** with their own actions, pages, pictures and lighting. A profile and a page of the keys can be opened by the program in use or by the title of its window.
- **OBS Studio**: recording, streaming, virtual camera, scenes, sources and their volume. The screens show the real state, including the recording time.
- **HTTP requests and a local API**: a key can call a webhook, and other programs on the computer can start macros and profiles. The [API](docs/api.md) is turned off by default.
- **Work in the background**, with an icon next to the clock and an optional start with Windows.
- **Automatic backups** that can be restored, and **profile files** for another computer.
- **Profiles from the original MasterHUB** (`.mhz` files): actions, folders, pictures and lighting. The application lists what has to be set again.
- **Layout as on the base**: the application shows each module where it stands. The pictures can stay straight when the base stands on its side or a module is attached sideways.
- **Hot-plug**: modules can be connected and disconnected at any time.

## Supported hardware

| Module | USB ID | Input | Screen | Lighting |
|---|---|---|---|---|
| Base 4×6 | `2516:01F6` | – | – | Yes |
| 15 IPS Buttons | `2516:01FE` | Yes | Yes | – |
| 5 Faders | `2516:0200` | Yes | – | Yes |
| 3 Knobs | `2516:0202` | Yes | – | Yes |
| IPS Dial | `2516:0206` | Yes | Yes | – |
| Dual Roller | `2516:0204` | Yes | – | – |

## Installation

1. Download the `setup.exe` file from [Releases](https://github.com/AzureVein/MasterHUB-X/releases).
2. Run it and allow it to make changes. It installs the application in `C:\Program Files\MasterHUB X`. The installer is not signed, so Windows SmartScreen may show a warning: choose **More info** and then **Run anyway**.
3. Close the Cooler Master software. Only one program should control the modules at a time.
4. Start MasterHUB X and choose **Połącz sprzęt** (Connect hardware).

To update, run the installer of the newer version. Profiles are kept.

## Connecting OBS Studio

1. In OBS Studio 28 or newer open **Tools > WebSocket Server Settings**, select **Enable WebSocket server** and apply.
2. Choose **Show Connect Info** and copy the server password.
3. In MasterHUB X open **Integrations > OBS Studio**, turn on the connection and paste the password.

## Building from source

Requirements: Windows 11, [Rust](https://rustup.rs) with the MSVC toolchain, and [Node.js](https://nodejs.org) 24 or later.

```powershell
npm ci
npm run tauri dev
```

To build the installer:

```powershell
npm run tauri build -- --bundles nsis
```

The result is placed in `target/release/bundle/nsis/`.

## Known limitations

- Icons of websites are loaded from the home page of each site. Sites that need signing in or refuse programs may have no icon.
- An HTTP request has no field for headers, so services that need a key in a header are not supported yet.
- OBS Studio is the only integration with another program so far, with its most used functions. See the [roadmap](docs/roadmap.md).
- The brightness of an external monitor can be set only if the monitor and its connection support DDC/CI.
- The processor temperature needs [LibreHardwareMonitor](https://github.com/LibreHardwareMonitor/LibreHardwareMonitor) running with its web server turned on (Options > Remote Web Server > Run), because Windows does not provide it.
- Starting with Windows works only in the installed application, not in a development build. The two also keep separate profiles, which can be moved with a file.
- A profile file contains the paths, addresses and pictures used in the profiles. Check it before sharing.
- Pictures are static. Animated files show their first frame.
- Light effects run only while the application is running. Lighting is not stored in the modules and returns to the module default when the application is not running and the hub is reconnected.
- Typing a text sends it to the program in front, and the text is stored in the profile without encryption. Do not use it for passwords.
- Windows does not deliver simulated keys to programs running as administrator.
- Rules work only while the application is running, also in the background. A time that passed while the computer was asleep is skipped.
- A fader applies its physical position, so the volume may jump on the first movement.

## Documentation

- [Roadmap](docs/roadmap.md)
- [Local API](docs/api.md)
- [Architecture](docs/architecture.md)
- [HID protocol notes](docs/protocol.md)
- [Changelog](CHANGELOG.md)
- [Contributing](CONTRIBUTING.md)
- [Security policy](SECURITY.md)
- [Third-party notices](THIRD_PARTY_NOTICES.md)

## License

Made by AzureVein x Entevo. Released under the [MIT License](LICENSE).

The icon library is [Font Awesome Free](https://fontawesome.com/license/free) by Fonticons, Inc., licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Brand icons are trademarks of their respective owners.

The volume window and the speed of turning are based on [HubDeck](https://github.com/Przemotar/hubdeck) by the HubDeck contributors, used under the MIT License. See [third-party notices](THIRD_PARTY_NOTICES.md).

MasterHUB X is an independent project. It is not affiliated with, endorsed by or supported by Cooler Master. Product names and trademarks belong to their respective owners.
