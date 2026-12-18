# Security Policy

## Reporting a Vulnerability

Do not open a public issue for a security problem. Report it privately on GitHub instead: open the repository's **Security** tab and choose **Report a vulnerability**, or go to <https://github.com/nopeion/shopier/security/advisories/new>.

Please include:

- the `@nopeion/shopier` and Node.js versions,
- the affected area (PAT API client, payment flow, OAuth, REST webhooks, or OSB),
- reproduction steps or proof of concept,
- impact assessment, if known.

`@nopeion/shopier` has one maintainer, so reports are handled as time allows. Please allow time for a fix to ship before disclosing the problem.

## Supported Versions

| Version | Supported |
| ------- | --------- |
| 2.x     | Yes       |
| 1.x     | No        |
| < 1.0   | No        |

## Handling Shopier Credentials

- Never expose PATs, webhook tokens, or OSB passwords in frontend code.
- Only create PAT checkout flows and REST API calls on a trusted server.
- Keep `.env` files out of git and deployment logs.
- Treat Personal Access Tokens like passwords; rotate them if they are logged or shared.

## Webhook and OSB Safety

- Always verify REST webhook or OSB signatures before delivering a product, credit, or entitlement.
- The SDK uses hardened JSON parsing in its raw Webhook and OSB parsing paths. It removes `__proto__`, `constructor`, and `prototype` keys from the parsed payload; continue to verify signatures and validate payloads before fulfillment.
- Treat invalid signatures as a hard failure.
- Make webhook and OSB processing idempotent. Shopier or the network may retry notifications.
- Use stable provider identifiers such as webhook id, Shopier order id, or OSB order id to prevent duplicate fulfillment.
- Return the literal `success` body only after OSB verification and your own fulfillment logic have safely completed.

## Disclosure Scope

This package helps create PAT-based checkout flows and verify Shopier REST webhook and OSB notifications. Application-level authorization, database transactions, product delivery, refunds, and account recovery remain the responsibility of the integrating application.
