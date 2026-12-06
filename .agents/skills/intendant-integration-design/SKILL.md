---
name: intendant-integration-design
description: Evaluate an Intendant provider, webhook, API, connector, or MCP proposal without installing a service or granting new access.
---

# Integration design

Map the owner, caller identity, tenant permission, documented scopes, side effects, and the data crossing each boundary. Compare direct documented APIs, existing connectors, and local-only fixtures before proposing another MCP server or n8n/Composio. Protect OAuth redirects and retained secrets; reject unsupported events or formats rather than guessing compatibility.

Design for timeout, rate limits, retry ordering, revocation, idempotency and clear user-visible failure. Test contract examples with synthetic payloads. Define retention and redaction plus a minimal access model; document setup prerequisites without running a connector install or changing production configuration. Only consider MCP/third-party execution if explicitly requested for that specific integration.
