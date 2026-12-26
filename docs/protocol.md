# HID protocol notes

These notes are based on USB captures, tests on physical modules and the public projects listed at the end. They are not official documentation. All numbers are hexadecimal unless stated otherwise.

> [!WARNING]
> The same command number has a different meaning in Feature and Output reports. Feature `03 34` sets the key screen brightness, but Output `02 34` starts a firmware update. Sending an undocumented command can make a module unusable.

## Startup

### IPS Dial (`2516:0206`)

1. Wait 3 seconds after the module is connected.
2. `SET_FEATURE 03 49 01`, padded with zeros to 32 bytes.
3. Wait 200 ms.
4. `GET_FEATURE 48`. Byte value 32 (decimal) confirms software mode, 0 means that the dial is locked.

`GET_FEATURE 48` must never be sent before the `SET_FEATURE`. It locks the dial in hardware mode until the hub is reconnected. An A/B test on a physical dial confirmed this: the correct order produced 192 input reports, the reverse order produced none.

### 15 IPS Buttons (`2516:01FE`)

Two `03 3A` Feature reports, 4 seconds apart, with selector `00` and then `01`.

## Input: Dual Roller (`2516:0204`)

The rollers need no startup sequence. Each notch produces one report: `01 2A 04 00 01 02 <right> <left>`, where `00` is up, `01` is down and `FF` means that the roller did not move. The rollers have no push switch and no lights. Verified on a physical module.

## Input: base (`2516:01F6`)

The base repeats `01 2B 01 00 <flat>` about twice a second, where `01` means that it lies flat and `00` that it stands on its left side. MasterHUB X reports only a change. Confirmed on a real base: the right side and the upside-down position are not reported as `00`, and the reports can stop for more than ten seconds after the base is moved.

## Fader positions (`2516:0200`)

The faders report only movements. Their positions after connecting are read once with `GET_FEATURE 33`. The answer is `33 05 <5 values>`, 0–100 (decimal), from the leftmost fader. MasterHUB X shows them and performs no action. When the answer is different, the positions stay unknown until a fader is moved. Documented by cmh-sdk and confirmed on a real module.

## Place on the base

The base is a chain of USB hubs and each of its 27 pads is a separate port. Windows knows the ports that lead to a module, so its place and turn are found without any command to the hardware. The controller of the base is at `1.4.4` below its first hub. The base has marks for both positions: **VERTICAL** means that it is turned counterclockwise and stands on its left side. The positions of all 27 pads and of the module contacts agree with photos of a physical set. The numbers of the ports come from cmh-sdk, and the resulting layout was confirmed on a real base with the keys, faders, knobs and dial. The original program turns the base the same way. The table of the pads and the sizes of the modules are in `crates/hardware-protocol/src/placement.rs`.

The base has four USB-C ports in two pairs, on the upper and the left edge of the horizontal position. One port of each pair is marked as DisplayPort. Its purpose and the purpose of the 12-pin block are not known, and none of the supported modules uses them.

## Screens

Pictures are baseline JPEG files without chroma subsampling: 72×72 pixels for a key, 240×240 for the dial. They are split into 320-byte Output reports:

| Bytes (decimal) | Meaning |
|---|---|
| 0 | Report ID `02` |
| 1 | `36` for keys, `45` for the dial |
| 2–3 | Part number, little-endian, starting at 0 |
| 4–5 | Data length in this part, little-endian, up to 312 (decimal) |
| 6 | Key 0–14 (decimal) in reading order, or `30` for the dial |
| 7 | `01` in the last part, otherwise `00` |
| 8–319 | JPEG data, padded with zeros |

Command `35` with byte 6 set to `00` shows one JPEG of 480×272 pixels on all 15 keys at once. The key screens lie at x = 5, 104, 203, 303, 402 and y = 1, 101, 199, each 72 pixels wide and high. HubDeck measured the places and the command. MasterHUB X uses it while the page changes and while more than two keys show moving pictures. When the motion ends, every key gets its own picture. It is not stored in the module. Output `35` has nothing to do with Feature `03 35`, which writes the serial number and is never sent.

Screen brightness is a 32-byte Feature report: `03 34 <percent>` for keys and `03 44 <percent>` for the dial. MasterHUB X never sends a value below 5 percent, because 0 has been reported to make the dial unresponsive.

## Lighting

Output reports of 64 bytes, sent to the base, faders or knobs:

| Report | Meaning |
|---|---|
| `02 2C <module> <index> <effect> 00` | Effect |
| `02 2D <module> <index> <R> <G> <B> 00` | Color, used by effects 1–4 |
| `02 2E <module> <index> <percent>` | Brightness |
| `02 30 <percent>` | Speed. No visible effect on physical modules, not used by MasterHUB X |

Module: `00` base, `01` faders, `02` knobs. Index: `00` for the base, 0–4 for faders, 0–2 for knobs (lower left, lower right, top), `FF` for all elements of a module other than the base. The fader order, from left to right with one color per fader, was confirmed on a physical module. Each fader has three LEDs with a common color. The module turns them on at 25%, 50% and 75% of the travel, in every effect. Color commands with index 5 to 14 have no visible effect. The knob order was confirmed on a physical module. Each knob ring has several LEDs that no known command addresses separately. The final `00` of effect and color means that the setting is not saved in the module.

Effects: 0 off, 1 static, 2 breathing, 3 strobe, 4 spring, 5 cycling, 6 random, 7 wave, 8 water, 9 rainbow.

MasterHUB X uses effect 1 and changes the color itself, so that the speed can be controlled. It sends at most 20 reports per second to the faders and 30 to the base and knobs. About 50 per second have been reported to disconnect the faders.

## Commands that must not be sent

| Module | Commands | Reason |
|---|---|---|
| Base, faders, knobs | Output `02 2A`, `2B`, `2F`, `31`, `49`, `4A` | Firmware, serial number, calibration, factory data |
| 15 IPS Buttons | Output `02 34`, `38`; Feature `03 35`, `39`, `3C`, `3D`, `3E` | Firmware, writes to flash |
| IPS Dial | Output `02 44`, `47`; Feature SET `03 45`, `48`, `4B`, `4C`, `4D` | Firmware, writes to flash |
| 15 IPS Buttons, IPS Dial | Feature `03 3A 00` or `03 49 00` during normal operation | Leaves software mode |

## Acknowledgements

The screen and lighting formats were compared with the work of these projects:

- [bitfocus/companion-surface-coolermaster-masterhub](https://github.com/bitfocus/companion-surface-coolermaster-masterhub)
- [sergeron/opendeck-masterhub](https://github.com/sergeron/opendeck-masterhub)
- ryu-decks, hubdeck and openmasterhub

The place on the base, the positions of the faders and the report of the base come from [infinitygp/cmh-sdk](https://github.com/infinitygp/cmh-sdk) (Apache-2.0 or MIT).
