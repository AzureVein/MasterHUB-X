# Local API

Other programs on the same computer can start macros and activate profiles of MasterHUB X. The API is turned off by default. Turn it on in **Integrations > Local API** and copy the token.

## Rules

- The API listens only on `127.0.0.1`, port `41990` unless the user changes it. Other computers cannot reach it.
- Every request needs the header `Authorization: Bearer <token>`. The token is stored in the Windows Credential Manager. It works like a password. A new token replaces the previous one at once.
- Requests sent by web pages are refused, also with a correct token: every request with an `Origin`, `Sec-Fetch-Site` or `Sec-Fetch-Mode` header, and every request whose `Host` is not `127.0.0.1` or `localhost` with the right port. Programs that add these headers have to leave them out.
- Only macros and profiles that already exist can be started. There is no command that performs any other action or changes a setting.
- The connection is not encrypted, because it does not leave the computer.

## Commands

Requests need no body. Answers are JSON in UTF-8.

| Request | Effect | Answer |
|---|---|---|
| `GET /v1/status` | | `200` `{"name", "version", "activeProfile", "runningMacros"}` with ids |
| `GET /v1/macros` | | `200` `{"macros": [{"id", "name", "running"}]}` |
| `POST /v1/macros/{id}/start` | Starts the macro | `202` `{"started": true}`, or `false` when it was already running |
| `POST /v1/macros/{id}/stop` | Stops the macro. A macro that does not run is not a mistake | `202` `{}` |
| `GET /v1/profiles` | | `200` `{"profiles": [{"id", "name", "active"}]}` |
| `POST /v1/profiles/{id}/activate` | Activates the profile | `202` `{}` |

`202` means that the command was accepted. A step of a macro may still fail later, and the application then shows the reason.

An id stays the same when the name changes.

## Errors

An error has the form `{"error": {"code": "not_found", "message": "..."}}`. The message is for people and may change.

| Status | Code | Meaning |
|---|---|---|
| 400 | `bad_request` | The request is not correct HTTP |
| 401 | `unauthorized` | The token is missing or wrong |
| 403 | `forbidden` | The request comes from a web page or uses another host name |
| 404 | `not_found` | There is no such address, macro or profile |
| 405 | `method_not_allowed` | `GET` reads, `POST` starts |
| 409 | `not_ready` | The macro cannot start, for example because it has no steps |
| 411 | `length_required` | The body was sent without `Content-Length` |
| 413, 431 | `too_large` | The body or the headers are over 8 KB |
| 503 | `unavailable` | The application is busy |

## Examples

PowerShell:

```powershell
$headers = @{ Authorization = "Bearer $env:MASTERHUBX_TOKEN" }
(Invoke-RestMethod http://127.0.0.1:41990/v1/macros -Headers $headers).macros
Invoke-RestMethod -Method Post http://127.0.0.1:41990/v1/macros/macro-1/start -Headers $headers
```

Python:

```python
import os
import urllib.request

request = urllib.request.Request(
    "http://127.0.0.1:41990/v1/macros/macro-1/start",
    method="POST",
    headers={"Authorization": f"Bearer {os.environ['MASTERHUBX_TOKEN']}"},
)
print(urllib.request.urlopen(request).read().decode())
```

The application can also create a ready command with the token: **Integrations > Local API > Ready command**.
