# Privacy policy

Effective from December 31, 2026. It covers MasterHUB X from the Microsoft Store and from GitHub.

MasterHUB X is a free, open-source control center for the Cooler Master MasterHUB. It is made by AzureVein x Entevo, an independent project that is not affiliated with Cooler Master.

**In short:** there is no account, no advertising and no telemetry. The authors receive nothing from the application. Your data stays on your computer, unless you turn on a function that needs a service on the internet. Then the application talks to that service directly.

## What stays on your computer

- **Profiles, macros, themes, rules and settings**, with the paths, addresses, texts and pictures that you put in them. They are not encrypted, so do not put passwords in them.
- **A log** about the modules and about errors. It has no names of programs, no paths and no contents of profiles.
- **Passwords and access tokens** of the services that you connect. They are kept in the Windows Credential Manager.

These are only used while a function needs them, are kept in memory and are never saved or sent:

- the pictures of windows and of parts of the screen, and the titles of browser tabs
- what was copied last, while a key for it is in the active profile
- the picture of the webcam, the sound of the speakers used for lights in time with music, and the level of the microphone. The microphone itself is not recorded
- keys pressed while you record a macro. The macro that you save stays in your settings
- the state of the computer, such as the load of the processor

An animation recorded from the avatar of the Muse application is saved on your computer, because you ask for it.

## What is sent, and when

| Function | Who receives it | What is sent |
|---|---|---|
| Icon of a website on a key | That website | A request for its home page and icon. It can be turned off |
| Looking for a new version, only in the edition from GitHub | GitHub | A request for the description of the newest version. It can be turned off |
| Gallery of profiles and themes | GitHub | A request for the list and for what you choose, when you open the gallery |
| Weather | Open-Meteo | The name of the place that you search for, and its position rounded to about a kilometer |
| Calendar, a value from an address, an HTTP request | The address that you have entered | What you have entered |
| Google Drive, OneDrive or Dropbox, after you sign in | The service that you have chosen | Your profiles, macros, themes, rules and settings. The application sees only its own files there |
| Spotify, after you connect it | Spotify | What you press on the modules, and questions about the current track and your playlists |
| Twitch, after you connect it | Twitch | What you press on the modules, and questions about your own channel |
| OBS Studio, Streamlabs Desktop and Home Assistant, after you connect them | That program or server | What you press on the modules, and questions about its state |
| Building profiles and the assistant with Claude, ChatGPT or Gemini | The provider that you have chosen, through its own program | Your question, and the names and the contents of your profiles. Texts typed by a key and HTTP requests are left out |
| Reporting a problem | GitHub, in your browser | Only what you see in the form, after you send it yourself |

As with every connection, these services see the IP address of your computer. Each of them has its own privacy policy. The authors of MasterHUB X do not receive any of this data, do not sell it and do not use it for anything else.

The use of information received from Google APIs follows the [Google API Services User Data Policy](https://developers.google.com/terms/api-services-user-data-policy), including the Limited Use requirements.

## Permissions of Windows

- **Microphone**: to mute it and to show its level. The application does not listen to what you say.
- **Camera**: to change its settings and show its picture on the dial, only after you put such a function on the modules.

Both can be turned off in **Settings > Privacy & security** in Windows. The Microsoft Store itself may give the authors anonymous statistics about installations and failures, under the privacy statement of Microsoft.

## Removing your data

- Disconnect a service, or sign out of it, in the place where you connected it. This removes its token from this computer. You can also withdraw the access on the account of that service.
- Delete the files kept on a cloud account in the folder of the application on that account.
- Windows removes the data of the edition from the Microsoft Store together with the application. The edition from GitHub leaves its settings in `%APPDATA%\pl.entevo.masterhubx`, and that folder can be deleted by hand. If the edition from GitHub was used before, the edition from the Store uses that folder too.

## Children

The application is not directed at children and does not knowingly collect data about anyone.

## Changes and contact

Changes to this policy are published in this file, and [its history](https://github.com/AzureVein/MasterHUB-X/commits/main/docs/privacy.md) shows all of them. Questions can be asked in [an issue on GitHub](https://github.com/AzureVein/MasterHUB-X/issues). Please do not put private data there.
