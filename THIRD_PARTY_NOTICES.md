# Third-party notices

MasterHUB X is released under the [MIT License](LICENSE). It also contains the works listed below, under their own licenses. Libraries installed by Cargo and npm keep the licenses given in their packages.

| Work | Used for | License |
|---|---|---|
| [HubDeck](https://github.com/Przemotar/hubdeck), The HubDeck contributors | The places where stores keep their games (`crates/action-executor-windows/src/games.rs`) and the default keys of popular games (`src/gameSets.json`), showing the volume window of Windows (`crates/action-executor-windows/src/popup.rs`), the moments of making backups (`src-tauri/src/backup.rs`), the speed of turning (`crates/action-engine/src/lib.rs`), choosing sound devices (`crates/action-executor-windows/src/devices.rs`), the current track and seeking in it (`crates/action-executor-windows/src/media.rs`), noticing that nobody uses the computer (`crates/action-executor-windows/src/idle.rs`), noticing sleep and the end of the session (`crates/action-executor-windows/src/power_events.rs`), inputs of a monitor (`crates/action-executor-windows/src/monitor_input.rs`) programs used for calls (`crates/action-executor-windows/src/sound.rs`), hiding windows when somebody comes in (`crates/action-executor-windows/src/away.rs`), noticing screenshots and downloaded files (`screenshot.rs` and `downloads.rs` in the same folder), values lent to the dial (`crates/action-engine/src/help.rs`), programs taken by free knobs (`src-tauri/src/catch.rs`) what the dial shows for a while (`src/moments.ts`) and one of its looks (`CoverMoment` in `src/ScreenFace.tsx`), updates (`src-tauri/src/update.rs`), shortcuts of programs (`src/programSets.json`), the messages of Home Assistant (`crates/home-assistant`), the requests and the sign-in of Spotify (`crates/spotify-client`), the order of the parts of the Pomodoro (`src/widgets.ts`), some of the ready styles (`src/themes.ts`), the search (`src/find.ts`) and the cards and the wave at a change of the page, with the common picture of the keys (`src-tauri/src/turns.rs`), open windows on the keys, their sets and a look at one of them (`arrange.rs`, `pictures.rs` and `peek.rs` in `crates/action-executor-windows/src`), the last copied things (`clips.rs` in the same folder), repeating with the dial (`crank.rs` in the same folder), the states and colors of Claude Code sessions, the entries for its hooks, answering its questions and running the assistant (`crates/claude-link`, `src/claude.ts`), values in labels (`src/liveText.ts`), colors of a value from a chosen number (`src/webValue.ts`), ways of playing a sound again (`crates/action-executor-windows/src/player.rs`), giving the dial back during a call (`src/moments.ts`), finding the beat of music (`crates/action-executor-windows/src/music.rs`), the volume of a monitor (`brightness.rs` in the same folder), the idea of a screen saver with a clock and of scenes that answer a press (`src/saver.ts`, `crates/live-scenes`), leaving out small movements of a fader that stands (`crates/action-engine/src/steady.rs`), what stays out of a report of a problem (`src-tauri/src/report.rs`), reading and keeping the place of the user (`crates/action-executor-windows/src/place.rs`, `src/keepPlace.ts`), proving that a clip was saved (`crates/action-executor-windows/src/saved_clip.rs`), learning which key comes next (`src/nextKey.ts`), suggesting actions (`src/suggest.ts`), the idea of files common to several computers and of a gallery (`src/shared.ts`, `src/gallery.ts`), setting the camera and its preview (`crates/action-executor-windows/src/camera.rs`), bringing the application back after a failure (`src-tauri/src/guard.rs`, `crates/action-executor-windows/src/ending.rs`), remembering what the driver of the graphics card has broken on (`crates/realistic-scenes/src/trouble.rs`), the way of signing in to Twitch (`crates/twitch-client`) and the messages of Streamlabs Desktop (`crates/streamlabs-client`) | MIT, chosen from MIT OR Apache-2.0 |
| [Simple Icons](https://simpleicons.org), The Simple Icons Collaborators | The sign of Streamlabs (`src/icons.tsx`) | CC0 1.0 |
| [Font Awesome Free](https://fontawesome.com/license/free), Fonticons, Inc. | Icons of keys and of the dial, signs of the programs in the integrations and of the cloud services | CC BY 4.0 |

HubDeck and MasterHUB X are separate projects. Neither is affiliated with or endorsed by the other or by Cooler Master.

## Open-Meteo

Weather data by [Open-Meteo.com](https://open-meteo.com), available under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The names and positions of places come from [GeoNames](https://www.geonames.org) through the same service. The application rounds the numbers and shows them with its own icons and words.

## HubDeck

```text
MIT License

Copyright (c) 2026 The HubDeck contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
