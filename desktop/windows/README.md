# Intendant Gateway for Windows

The tray app runs the external Discord Gateway companion without a persistent Cloudflare connection. It's an operator workstation tool, not part of the Worker deployment.

- The existing bot token is verified directly against Discord for the configured Intendant bot. Windows DPAPI stores it for the current Windows user. It is not sent to the Intendant website.
- **Pair server**: enter the Discord server ID, select **Generate key**, and copy it. In the target Worker, add a **Secret** (not a plain-text variable) named `COMMUNITY_RECEIVER_KEY_<guild-id>` with the generated 64-character hex value. The guild must already be in the operator allowlist and opted into member-event intake. Then choose **Test and save**. Setup verifies a signed, read-only request; it does not enable delivery or create an announcement.
- A working key is stored with Windows DPAPI only after verification. The app rechecks pairing when starting, then signs every submitted event and wake. It does not poll the website while idle.
- **Reset pairing** only unpairs this Windows account. To revoke a key on the server, remove its Cloudflare secret. To rotate it, stop the receiver, generate a new key, replace the named Secret, and verify before restarting. Keep roots, copied keys and encrypted credential files out of Git.
- The desktop process owns a single companion. Closing or minimizing the window hides it; **Stop** closes the companion cleanly and **Quit** closes the app. A forced shutdown can leave a checkpoint lock; verify no other host owns it before any recovery.
- Local history keeps the latest 200 entries without user IDs, bot tokens, or raw Discord payloads. “Received” means signed intake accepted an event, not that Discord accepted a message. Confirm actual posts in **Announcements → Delivery history**.
- Windows requests system availability (not screen-on) only while the tray app is running. Manual sleep, shutdown and OS policy still apply.
- With `--tray` the app starts hidden and starts the receiver only if both credentials already exist. An operator can add it to their Windows sign-in items using that switch; do not set up startup for other Windows accounts.

## Local build

Run `npm run build:community-gateway` from the checkout. Use Windows .NET Framework 4.x and the following PowerShell command, passing a local app directory that already contains `Runtime\Intendant.ico` and `Runtime\Intendant-logo.png` from approved branding:

```powershell
.\desktop\windows\Build-GatewayTray.ps1 -AppDirectory 'D:\Platforms\Windows Applications\Intendant Gateway'
```

Quit a running app before rebuilding it. The app directory holds the top-level EXE and separate `Runtime`, `Data` and `Credentials` folders. Run the executable with `--self-test` to check UI states, history redaction, the Windows keep-awake request, and DPAPI without starting Discord or contacting Intendant. This is not a live announcement test.


## Releases

Use [GitHub Releases](https://github.com/itschase/Intendant/releases) for the Windows package. To build the download, run `Package-GatewayTray.ps1 -AppDirectory <built-folder> -OutputDirectory <output-folder>`. It writes a ZIP and SHA-256 checksum using a fixed file list. Use a standalone `windows-gateway-v<version>` tag rather than marking the companion as the latest web release.
