# Intendant

[![Use: Run a Discord bot + dashboard](https://img.shields.io/badge/Use-Run%20a%20Discord%20bot%20%2B%20dashboard-6D4292?style=for-the-badge&labelColor=24283B&logo=discord&logoColor=white)](docs/intendant-discord-install.md)
[![Deploy: Cloudflare Workers](https://img.shields.io/badge/Deploy-Cloudflare%20Workers-9A4C17?style=for-the-badge&labelColor=24283B&logo=cloudflare&logoColor=white)](#production-setup)
[![Discord: Installation guide](https://img.shields.io/badge/Discord-Installation%20guide-315CA8?style=for-the-badge&labelColor=24283B&logo=discord&logoColor=white)](docs/intendant-discord-install.md)
[![Docs: Release status](https://img.shields.io/badge/Docs-Release%20status-49566D?style=for-the-badge&labelColor=24283B)](docs/status.md)
[![kofi: buy me a coffee](https://img.shields.io/badge/kofi-buy%20me%20a%20coffee-blue?style=for-the-badge)](https://ko-fi.com/itschase)

Intendant is a Discord server management bot and dashboard. Each server has its own settings, permissions, and delivery history.

- **Operate the bot:** [Install Intendant](docs/intendant-discord-install.md), then use the [operator guide](docs/operator-operations.md).
- **Check what is live:** [Current release and open checks](docs/status.md).
- **Develop or hand off work:** [Development and release](docs/development.md), [agent instructions](AGENTS.md), and the [AI Studio handoff](docs/ai-studio/README.md).
- **Find the rest:** [Documentation index](docs/README.md).

## Find the right workspace

| If you want to… | Start with | What confirms it worked |
| :--- | :--- | :--- |
| Install the bot or find a missing server | [Discord installation and server discovery](docs/intendant-discord-install.md) | The selected server opens with your current access. |
| Review what the bot can do in one channel | [Review workflow permissions](docs/operator-operations.md#review-workflow-permissions) | A current observation for that channel; a guild-level role alone is insufficient. |
| Send a Welcome, Goodbye, Boost, or Ban announcement | [Announcement delivery runbook](docs/announcement-delivery.md) | A confirmed Discord message receipt in the correct server's Delivery history. |
| Preview, revise, or publish an embed | [Embed Studio revisions and publishing](docs/embed-studio-revisions.md) | The preview matches the draft; verify the published message separately. |
| Check creator and social alert support | [Current release and open checks](docs/status.md) | Live evidence for the specific provider and destination, not just a saved URL or fixture. |

<details>
<summary><strong>Troubleshoot an announcement that did not arrive</strong></summary>

1. Open the correct server and event tab. Check the destination, content, and any banner in draft preflight.
2. Check the external receiver, server intake, dispatcher scope, and channel permissions separately. An enabled draft and a good preview do not establish that the delivery path is enabled.
3. Filter Delivery history to the event. Look for **Confirmed sent** and its Discord receipt. If the result is uncertain, check the destination before sending again.
4. For Goodbye, allow for the departure correlation window. It prevents a confirmed ban from generating a second, ordinary Goodbye notice.

</details>

## Windows applications

[Intendant Gateway](desktop/windows/README.md) is the external tray receiver for Discord member events. It does not send announcements by itself. Check the current deployment and per-server activation before relying on it. The Windows setup guide covers pairing, credential storage, sign-in startup, and building the executable.

## Local development

Use the Node version in [`.node-version`](.node-version) to match CI and Cloudflare Workers Builds. In a clean checkout, run:

```sh
npm ci
npm run dev
```

`npm run dev` starts the fixture dashboard on port 3000. Look for the **Fixture Preview** banner and use the synthetic Alder Community and Birch Workshop servers. This mode does not connect to Discord or Cloudflare. To run the actual Worker and local D1, see [local Worker development](docs/development.md#local-worker).

## Production setup

`main` is the only production branch. Cloudflare Workers Builds deploys to [Intendant](https://intendant.itschase.workers.dev/); branch previews are off. See the [production runbook](docs/development.md#production-release) for setup, migrations, build checks, and rollback. A deployed build does not mean a Discord feature is enabled.
