# Intendant Gateway for Windows

![Use: Forward opted-in Gateway events](https://img.shields.io/badge/Use-Forward%20opted--in%20Gateway%20events-176B70?style=for-the-badge&labelColor=24283B)
![Platform: Windows](https://img.shields.io/badge/Platform-Windows-6D4292?style=for-the-badge&labelColor=24283B)
![Discord: Gateway companion](https://img.shields.io/badge/Discord-Gateway%20companion-176B70?style=for-the-badge&labelColor=24283B&logo=discord&logoColor=white)

A tray companion for the single Discord Gateway connection used by this Intendant deployment. It does not host the website or send announcements itself. An enrolled server keeps its own delivery settings; the app learns which servers are opted in from Intendant rather than asking for an ID.

## Setup and daily use

- Open the executable to see guided setup. Generate a Gateway token, add `GATEWAY_TOKEN` as a Cloudflare Worker **Secret**, then **Test and save**. The authenticated check returns only opted-in server IDs. It does not write D1, post to Discord, or turn on delivery. Treat the Gateway token as an operator credential for this deployment.
- Verify the existing Intendant bot token separately with Discord. The website never receives the Discord token from the desktop app.
- Credentials are encrypted with Windows DPAPI. Policy and per-server intake are enforced by the Worker. At startup the receiver fetches its current scope and derives guild-specific signing keys. It refreshes the server list while running and forwards only signed events for enrolled servers. No server ID or re-pairing is needed.
- The main window shows connection status and up to 200 sanitized history entries. **Settings** contains pairing checks and credential changes. Local reset forgets the Gateway token; it does not revoke it remotely. Replace or remove the Cloudflare Secret to rotate or revoke it.
- X and Minimize hide the window; **Quit** closes the receiver. **Stop** closes the child cleanly. If an abrupt shutdown leaves a lock, verify no other receiver owns it before recovery.
- While open, the app requests that Windows stay awake without holding the display on. Manual sleep and OS policy still apply. The optional `--tray` argument starts silently and only connects when both credentials are saved.

## Build and package

On Windows x64 with .NET Framework 4.8 and Node.js 22+, run `npm run build:community-gateway`. Use an install staging folder with `Runtime/Intendant.ico` and `Runtime/Intendant-logo.png` from approved branding. Then:

```powershell
.\desktop\windows\Build-GatewayTray.ps1 -AppDirectory <built-folder> -Version 1.2.1
.\desktop\windows\Package-GatewayTray.ps1 -AppDirectory <built-folder> -Version 1.2.1 -OutputDirectory <output-folder>
```

The installed app has a top-level EXE and separate Runtime, Data and Credentials folders. The release ZIP and SHA-256 sidecar are built from a fixed public file list. No credentials, runtime history or installer settings are part of the package. Run the EXE with `--self-test` for offline checks. Use a standalone `windows-gateway-v<version>` tag under [GitHub Releases](https://github.com/itschase/Intendant/releases).

The tray recovers an unexpectedly exited receiver with up to three local retries and opens the window once for a sustained or definite connection problem. Incomplete setup never raises a recovery issue. Healthy sessions are not restarted and this does not add website polling.
## Windows updates

**Settings** shows the installed version. **Check for updates** checks official Intendant Windows releases. The app also checks quietly 30 seconds after opening and once every 24 hours while it runs, without contacting Cloudflare. It ignores drafts, prereleases, older versions, unrelated tags, and source archives. Only an official x64 ZIP with a GitHub-provided SHA-256 digest and the expected five files can be applied.

Checking or downloading does not interrupt the receiver. **Install** restarts it briefly. The app prepares and checks the version-specific runtime before replacing the executable. The updater retries temporary Windows file locks and records the failing step in the update attempt folder. If the new app fails to open, it restores and reopens the previous executable. The updater doesn't copy or replace Data, Credentials, or the legacy Runtime folder. If an interrupted update needs manual recovery, the previous executable is retained under Updates. After setup, a background check can download and verify an update without stopping the gateway. It installs on the next launch before the receiver starts, at most once per version automatically. It never restarts an open gateway to update it.

To upgrade from a release without the updater (v1.0.0), follow the new release's **START HERE.txt** once. Run `Test-GatewayUpdate.ps1` with separate local baseline and candidate executables, the candidate ZIP, and an isolated test directory to exercise replacement, a temporary Windows file lock, and a failed candidate startup without using Discord or the live installation.

With Gateway 1.2.0 or later, the paired receiver refreshes its server list while it is running. Install Intendant on the server and enable an announcement in that server’s dashboard. You do not need to enter a server ID or re-pair the app. The Windows receiver stays announcement-only.
