# Intendant build notifications

![Use: Relay build events to Discord](https://img.shields.io/badge/Use-Relay%20build%20events%20to%20Discord-176B70?style=for-the-badge&labelColor=24283B)
![Deploy: Cloudflare Workers](https://img.shields.io/badge/Deploy-Cloudflare%20Workers-9A4C17?style=for-the-badge&labelColor=24283B&logo=cloudflare&logoColor=white)
![Delivery: Build events to Discord](https://img.shields.io/badge/Delivery-Build%20events%20to%20Discord-176B70?style=for-the-badge&labelColor=24283B&logo=discord&logoColor=white)

Cloudflare Workers Builds sends Intendant's started, succeeded, failed, and canceled events to the `intendant-build-alerts` queue. The independent `intendant-build-notifier` Worker consumes the queue and posts the status, branch, short commit, and build ID. It has no HTTP route, D1 binding, or access to the Discord bot's credentials. These alerts cover Cloudflare Workers Builds; direct Wrangler/Dashboard deployments outside that pipeline are not covered.

The notifier source is `index.mjs`. When updating that separate Worker, preserve its `DISCORD_BUILD_WEBHOOK` secret and the existing queue consumer and event subscription. To rotate the webhook, replace only that secret in the notifier’s Cloudflare Settings. Never commit the URL. Discord rejects or rate-limits deliveries independently of build success; the queue retries transient delivery failures.
