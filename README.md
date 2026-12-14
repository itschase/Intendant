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

## Windows applications

[Intendant Gateway](desktop/windows/README.md) receives Discord member events in the tray without a persistent Cloudflare connection. The Windows setup guide covers pairing, credential storage, sign-in startup, and building the executable.

## Local development

Use the Node version in [`.node-version`](.node-version) to match CI and Cloudflare Workers Builds. In a clean checkout, run:

```sh
npm ci
npm run dev
```

`npm run dev` starts the fixture dashboard on port 3000. Look for the **Fixture Preview** banner and use the synthetic Alder Community and Birch Workshop servers. This mode does not connect to Discord or Cloudflare. To run the actual Worker and local D1, see [local Worker development](docs/development.md#local-worker).

## Production setup

`main` is the only production branch. Cloudflare Workers Builds deploys to [Intendant](https://intendant.itschase.workers.dev/); branch previews are off. See the [production runbook](docs/development.md#production-release) for setup, migrations, build checks, and rollback. A deployed build does not mean a Discord feature is enabled.
