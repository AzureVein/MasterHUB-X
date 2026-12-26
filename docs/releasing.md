# Releasing

1. Set the version in `package.json`, `src-tauri/tauri.conf.json` and the `Cargo.toml` files, and describe it in [CHANGELOG.md](../CHANGELOG.md).
2. When the [3D-printed stand](../stand/README.md) has changed, export it and run `node scripts/update-stand.mjs <folder of the export>`. Check the numbers in `stand/README.md` and the picture `docs/images/stand.png`. The interactive project shows its newest version by itself, and the links to the files lead to the `main` branch.
3. Push the commit and a tag such as `v0.31.4`. The [release workflow](../.github/workflows/release.yml) runs the tests, builds and signs the installer, checks it and saves a draft release with the installer and `latest.json`.
4. Read the draft and publish it as the latest release. Installed applications find it through `releases/latest/download/latest.json`, so a draft or a pre-release is not offered to anyone.

## Signing key

Installed applications accept only installers signed with one key. Its public half is in `src-tauri/tauri.conf.json`. The private half is known only to the maintainers and is kept in two secrets of the repository: `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`.

A key is made once:

```powershell
npx tauri signer generate -w "$HOME\.tauri\masterhub-x.key"
```

Keep a copy of the file and of its password in a safe place. Without them no update can reach the applications that are already installed: users would have to download the next version by hand.
