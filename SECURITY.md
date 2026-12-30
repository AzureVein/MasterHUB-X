# Security policy

## Supported versions

Security fixes are provided for the latest version only.

## Reporting a vulnerability

Please do not open a public issue. Use [private vulnerability reporting](https://github.com/AzureVein/MasterHUB-X/security/advisories/new) and include the affected version, the steps to reproduce the problem and its impact.

## Scope

MasterHUB X starts programs and scripts chosen by the user, simulates keyboard input, controls OBS Studio, Home Assistant and Streamlabs Desktop through their WebSocket servers, and Spotify and Twitch through their web APIs, sets the webcam, sends HTTP requests, offers a local API that is turned off by default, and sends HID reports to connected modules. Reports are especially valuable when a way is found to trigger these functions without the user's intent, or to send a module a command outside the documented set.
