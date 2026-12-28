# Contributing

Thank you for your interest in MasterHUB X. Bug reports, hardware test results and pull requests are welcome.

## Reporting a problem

Use the issue templates. Include the application version, the Windows version, the connected modules and the steps to reproduce the problem. Remove personal data from logs before attaching them.

## Development setup

See [Building from source](README.md#building-from-source). Run all checks before opening a pull request:

```powershell
npm run build
npm test
cargo test --workspace
```

Run `npm run build` first, because `cargo test --workspace` needs the generated `dist/` directory.

Some tests change the real system volume, mute the microphone or send a key press. They restore the previous state and run only on request:

```powershell
cargo test -p action-executor-windows -- --ignored --test-threads=1
```

## Animations and the list of functions

[All functions](docs/features.md) and its Polish version are written from the texts of the application. After adding or changing a function, run:

```powershell
node scripts/features.mjs
```

A new function also needs a scene in `scripts/clips`. The recorder opens the built interface in a hidden Microsoft Edge, with the native part replaced by sample data, so nothing from your computer gets into a recording. It records all clips, or only those named:

```powershell
npm run build
node scripts/clips/record.mjs volume
```

## Guidelines

- Keep hardware access, action logic and the user interface separate. See [Architecture](docs/architecture.md).
- Keep pull requests small and focused, and describe how the change was tested.
- State clearly whether a change was tested on physical hardware. A successful HID write does not prove that the firmware accepted a command.
- Write code comments, commit messages and documentation in English.
- Add notable changes to the `Unreleased` section of [CHANGELOG.md](CHANGELOG.md).

## Releases

A pushed tag such as `v0.18.0` starts the release workflow. It checks that the tag matches the version in `package.json` and `CHANGELOG.md`, runs all tests, builds the installer, installs and uninstalls it, and saves it as a draft release. A maintainer tests the installer from the draft and publishes it.

## Hardware safety

Read [HID protocol notes](docs/protocol.md) before changing anything that is sent to a module. Some commands start a firmware update or overwrite factory data and can make a module unusable. All reports must be built in `crates/hardware-protocol/src/output.rs`, except for the documented startup sequences.

Contributions are accepted under the [MIT License](LICENSE).
