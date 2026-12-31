# Texts for the Microsoft Store

What is entered in Partner Center, so that every submission starts from the same texts. The privacy policy is [docs/privacy.md](../../docs/privacy.md), and how the package is made is described in [docs/releasing.md](../../docs/releasing.md).

## English (en-US)

**Short description**

A free, open-source control center for the Cooler Master MasterHUB: keys with screens, a dial, knobs, faders and rollers. It is an independent project.

**Description**

MasterHUB X needs the Cooler Master MasterHUB: a base with at least one module (15 IPS Buttons, IPS Dial, 3 Knobs, 5 Faders or Dual Roller). Without this hardware you can look around, but there is nothing to control. Some functions also need another program or an account of yours, for example OBS Studio, Spotify Premium, Twitch, Home Assistant or Claude Code.

MasterHUB X is an independent, open-source project. It is not affiliated with, endorsed by or supported by Cooler Master. Close the original software before you start MasterHUB X. You can go back to it at any time, because MasterHUB X never writes firmware and stores nothing in the modules.

WHAT IT DOES
• Every key, knob, fader, roller and the dial gets a function: programs, folders, websites, shortcuts, texts, macros, media, windows and more. There are 157 of them.
• Press, double click and hold can each do something else. Keys can open folders and pages with more keys.
• A fader or a knob keeps the volume of its own program, even when that program is closed.
• Open windows and browser tabs appear on the keys. Press one and you are there.
• When a call starts, the dial becomes its mute button.

HOW IT LOOKS
• Still and animated pictures, about 2000 icons, captions and gauges on every screen.
• 42 themes and 33 living backgrounds that move across the keys and on the dial.
• Lighting of the base, the knobs and the faders, also in time with music.

WHAT IT WORKS WITH
OBS Studio, Streamlabs Desktop, Twitch, Spotify, Home Assistant, WhatsApp, and the assistants Claude, ChatGPT and Gemini through their own programs. Everything is optional.

YOUR DATA
No account, no advertising and no telemetry. If you like, your profiles can be kept on your own Google Drive, OneDrive or Dropbox.

This is beta software. Please report problems on GitHub.

**Features**

- 157 functions for keys, knobs, faders, rollers and the dial
- Press, double click and hold on one key
- Folders and pages of keys
- Volume of each program on its own fader or knob
- Open windows and browser tabs on the keys
- Macros with a recorder and an editor
- Profiles that change with the program in front
- 42 themes and 33 living backgrounds
- Lighting of every element, with a live preview
- OBS Studio, Streamlabs Desktop, Twitch, Spotify and Home Assistant
- Two or more bases at once
- Import of profiles from the original software
- English and Polish interface

**Search terms**: macro pad; stream controller; volume mixer; OBS control; shortcut keys; RGB lighting; MasterHUB

**Pictures**: `docs/images/studio.png`, `look.png`, `macros.png`, `obs.png`, `lighting.png`, `saver.png`. The logos for both languages are in [store](store): the poster, the box art and the tile

**Copyright**: © AzureVein x Entevo. MIT License.

## Polish (pl-PL)

**Krótki opis**

Darmowe, otwarte centrum sterowania dla Cooler Master MasterHUB: klawisze z ekranami, pokrętło, gałki, suwaki i rolki. Projekt niezależny.

**Opis**

MasterHUB X wymaga urządzenia Cooler Master MasterHUB: bazy z co najmniej jednym modułem (15 IPS Buttons, IPS Dial, 3 Knobs, 5 Faders lub Dual Roller). Bez niego można obejrzeć aplikację, ale nie ma czym sterować. Część funkcji potrzebuje też innego programu lub Twojego konta, na przykład OBS Studio, Spotify Premium, Twitch, Home Assistant lub Claude Code.

MasterHUB X to niezależny projekt open source. Nie jest powiązany z firmą Cooler Master, przez nią wspierany ani polecany. Przed uruchomieniem zamknij oryginalny program. Możesz do niego wrócić w każdej chwili, bo MasterHUB X nie zapisuje oprogramowania układowego ani niczego w modułach.

CO POTRAFI
• Każdy klawisz, gałka, suwak, rolka i pokrętło dostaje funkcję: programy, foldery, strony, skróty, teksty, makra, multimedia, okna i inne. Jest ich 157.
• Naciśnięcie, dwuklik i przytrzymanie mogą robić różne rzeczy. Klawisze otwierają foldery i strony z kolejnymi klawiszami.
• Suwak lub gałka pamięta głośność swojego programu, nawet gdy jest on zamknięty.
• Otwarte okna i karty przeglądarki widać na klawiszach. Naciskasz i jesteś na miejscu.
• Gdy zaczyna się rozmowa, pokrętło staje się przyciskiem wyciszenia.

JAK WYGLĄDA
• Obrazki, animacje, około 2000 ikon, podpisy i wskaźniki na każdym ekranie.
• 42 motywy i 33 żywe tła, które poruszają się na klawiszach i pokrętle.
• Podświetlenie bazy, gałek i suwaków, także w rytm muzyki.

Z CZYM WSPÓŁPRACUJE
OBS Studio, Streamlabs Desktop, Twitch, Spotify, Home Assistant, WhatsApp oraz asystenci Claude, ChatGPT i Gemini przez ich własne programy. Wszystko jest opcjonalne.

TWOJE DANE
Bez konta, reklam i telemetrii. Jeśli chcesz, profile mogą być zapisywane na Twoim Dysku Google, OneDrive lub Dropbox.

To wersja beta. Problemy można zgłaszać na GitHubie.

**Funkcje**

- 157 funkcji dla klawiszy, gałek, suwaków, rolek i pokrętła
- Naciśnięcie, dwuklik i przytrzymanie na jednym klawiszu
- Foldery i strony klawiszy
- Głośność każdego programu na osobnym suwaku lub gałce
- Otwarte okna i karty przeglądarki na klawiszach
- Makra z nagrywaniem i edycją
- Profile zmieniane razem z aktywnym programem
- 42 motywy i 33 żywe tła
- Podświetlenie każdego elementu z podglądem na żywo
- OBS Studio, Streamlabs Desktop, Twitch, Spotify i Home Assistant
- Dwie lub więcej baz jednocześnie
- Import profili z oryginalnego programu
- Interfejs po polsku i angielsku

**Wyszukiwane hasła**: makra; panel do streamowania; mikser głośności; sterowanie OBS; skróty klawiszowe; podświetlenie RGB; MasterHUB

## Why the package needs its capabilities

- **runFullTrust**: The application is a classic Win32 desktop program (Tauri, Rust). It communicates with the modules of the MasterHUB over USB HID, starts programs chosen by the user, sends keyboard shortcuts, changes the volume of programs and arranges windows. These functions are not available in an app container. The application never asks for administrator rights and installs no drivers or services.
- **graphicsCaptureWithoutBorder**: The user can put live pictures of open windows, or of a part of the screen, on the keys. Without this capability Windows draws a yellow frame around every window that is shown. The pictures stay in memory and are never saved or sent.
- **globalMediaControl**: Shows the current track with its cover on the modules, and lets the keys play, pause and skip.
- **microphone** and **webcam**: Muting the microphone and showing its level; settings of the webcam and its picture on the dial. Only after the user chooses such a function. Nothing is recorded.

## Notes for certification

MasterHUB X controls the Cooler Master MasterHUB, a USB device with keys, a dial, knobs and faders. Without the device the application starts, shows "No modules" and lets you open all the pages: Studio, Look and lighting, Automation, Integrations and Settings. Nothing can be pressed then, because the presses come from the device.

No account is needed. Signing in to Spotify, Twitch, Google Drive, OneDrive or Dropbox is optional and happens in the browser. The application never asks for administrator rights and does not update itself in this edition. After the window is closed it can stay next to the clock, and it can be ended from the menu there.

The functions of AI are optional. They use a program that the user has installed and signed in to (Claude Code, Codex or Antigravity).

The product is independent of Cooler Master. Its name is mentioned only to say which hardware is required.
