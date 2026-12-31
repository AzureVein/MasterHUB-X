# Releasing

1. Set the version in `package.json`, `src-tauri/tauri.conf.json` and the `Cargo.toml` files, and describe it in [CHANGELOG.md](../CHANGELOG.md).
2. When the [3D-printed stand](../stand/README.md) has changed, export it and run `node scripts/update-stand.mjs <folder of the export>`. Check the numbers in `stand/README.md` and the picture `docs/images/stand.png`. The interactive project shows its newest version by itself, and the links to the files lead to the `main` branch.
3. Push the commit and a tag such as `v0.39.0`. The [release workflow](../.github/workflows/release.yml) runs the tests, builds and signs the installer, checks it and saves a draft release with the installer and `latest.json`.
4. Read the draft and publish it as the latest release. Installed applications find it through `releases/latest/download/latest.json`, so a draft or a pre-release is not offered to anyone.

## Package for the Microsoft Store

The Store takes the application as an MSIX package and signs it itself, so no certificate is needed. The package holds the same files as the installer. The application recognizes that it runs from a package: it hides its own updates, uses the startup task of Windows and gives other programs paths that stay the same after an update.

1. In Partner Center create a product of the type **MSIX or PWA app** and open **Product identity**.
2. Save its values in a JSON file outside the repository:

   ```json
   { "name": "Package/Identity/Name", "publisher": "Package/Identity/Publisher", "owner": "Package/Properties/PublisherDisplayName", "display": "the reserved name" }
   ```

3. Build the application with `npm run tauri build -- --no-bundle`, and then the package with `node scripts/msix.mjs <file.json>`. It needs the Windows SDK. The package is saved in `target/msix`. A build on your own computer writes the paths of your folders into the program. To leave them out, set `RUSTFLAGS` to `--remap-path-prefix=<your home folder>=home --remap-path-prefix=<the repository>=app` first.

The Store does not accept versions that begin with 0, so the first number is one higher there: 0.39.1 is 1.39.1.

The texts and the reasons for the capabilities are in [src-tauri/msix/listing.md](../src-tauri/msix/listing.md), and the privacy policy is [docs/privacy.md](privacy.md).

To try a package before it is sent, use the publisher `CN=Trial, OID.2.25.311729368913984317654407730594956997722=1` and install it in PowerShell run as administrator with `Add-AppxPackage -AllowUnsigned -Path <file>`.

## Signing key

Installed applications accept only installers signed with one key. Its public half is in `src-tauri/tauri.conf.json`. The private half is known only to the maintainers and is kept in two secrets of the repository: `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`.

A key is made once:

```powershell
npx tauri signer generate -w "$HOME\.tauri\masterhub-x.key"
```

Keep a copy of the file and of its password in a safe place. Without them no update can reach the applications that are already installed: users would have to download the next version by hand.

## Sign-in to the services

Signing in with one button needs a registration of MasterHUB X at each service. The maintainers make it once, and it is free. The numbers that come out of it are public. While a number is empty, that sign-in is not available.

| Service | Where | What to enter | Where the number goes |
|---|---|---|---|
| Google Drive | [Google Cloud console](https://console.cloud.google.com/auth/clients), with the Google Drive API turned on | Scope `drive.file`, client type **Desktop app**, publishing status **In production** (in **Testing** a sign-in lasts seven days) | `src-tauri/src/cloud.rs`, and the client secret in the repository secret `MASTERHUB_X_GOOGLE_SECRET` |
| OneDrive | [Microsoft Entra admin center](https://entra.microsoft.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade), **App registrations** | Personal Microsoft accounts, platform **Mobile and desktop applications**, address `http://localhost:43126/callback`. The permission `Files.ReadWrite.AppFolder` is asked for at the sign-in, so it needs no entry | `src-tauri/src/cloud.rs` |
| Dropbox | [Dropbox App Console](https://www.dropbox.com/developers/apps) | Scoped access, **App folder**, address `http://localhost:43126/callback`, public clients (PKCE) allowed, permissions `files.metadata.read`, `files.content.read` and `files.content.write` | `src-tauri/src/cloud.rs` |
| Twitch | [Twitch console for developers](https://dev.twitch.tv/console/apps/create) | Address `http://localhost:3000`, category **Application Integration**, client type **Public** | `TWITCH_APP` in `src/twitch.ts` |

A new Dropbox app is in development status and accepts only its owner until **Enable additional users** is pressed; then it takes up to 500 users. Dropbox asks for an application for production status after the fiftieth of them.
