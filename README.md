<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./.github/logo-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="./.github/logo-light.svg" />
  <img src="./.github/logo-light.svg" alt="@nopeion/shopier" height="54" />
</picture>

[![npm version](https://img.shields.io/npm/v/@nopeion/shopier?style=flat-square&color=7c3aed)](https://www.npmjs.com/package/@nopeion/shopier)
[![npm downloads](https://img.shields.io/npm/dm/@nopeion/shopier?style=flat-square&color=10b981)](https://www.npmjs.com/package/@nopeion/shopier)
[![unpacked size](https://img.shields.io/npm/unpacked-size/@nopeion/shopier?style=flat-square&color=0ea5e9)](https://www.npmjs.com/package/@nopeion/shopier)
[![dependencies](https://img.shields.io/badge/dependencies-0-brightgreen?style=flat-square)](https://www.npmjs.com/package/@nopeion/shopier?activeTab=dependencies)
[![CI](https://img.shields.io/github/actions/workflow/status/nopeion/shopier/ci.yml?branch=main&style=flat-square&label=CI)](https://github.com/nopeion/shopier/actions/workflows/ci.yml)
[![Node.js](https://img.shields.io/node/v/@nopeion/shopier?style=flat-square)](https://nodejs.org)
[![License: MIT](https://img.shields.io/badge/license-MIT-yellow?style=flat-square)](https://opensource.org/licenses/MIT)

> Zero-dependency TypeScript/Node.js SDK for Shopier PAT checkout flows, REST API v1, OAuth 2.0, REST webhooks, and OSB notifications.

> **Note:** This package is an independent community SDK. It is not officially affiliated with Shopier.

## Features

- PAT checkout flow that creates Shopier products and can open Shopier hosted checkout.
- PAT REST API client for balance, categories, discounts, orders, payouts, products, refunds, selections, shippings, shop settings, variations, and webhook subscriptions.
- Response pagination metadata (`requestWithMeta`) and async pagination (`client.paginate(...)`) using Shopier's `Shopier-Pagination-*` headers.
- Shopier OAuth 2.0 client (`@nopeion/shopier/oauth`) for App Store apps (authorization URL, code exchange, single-use refresh token rotation, and token revocation).
- Automatic retry with exponential backoff and `Retry-After` support for idempotent requests, plus an opt-in escape hatch for POST.
- Automatic refund creation through `client.refunds.create()` / `client.createRefund()`.
- REST webhook HMAC-SHA256 verification, optional timestamp replay protection (`toleranceSec`), and strongly typed event routing (`ShopierWebhookRouter`).
- OSB `res` + `hash` verification and payload normalization.
- Hardened JSON parsing (Prototype Pollution protection via `safeJsonParse`) across REST API, OSB, and Webhook payloads, plus recursive sensitive-field redaction in `ShopierError#toSafeJSON()`.
- Parallelized batch execution (chunked Promise.all) for mass product cleanup operations.
- Diagnostics (`shopier doctor --live` / `--json`), framework response helpers, and test fixtures for real integrations.
- Named credential support for both `ShopierApiClient` and `ShopierOsbClient`.
- ESM, CommonJS, and TypeScript declaration output.

## Compatibility

| Surface | Status | Notes |
| ------- | ------ | ----- |
| PAT hosted checkout | Supported | `ShopierPaymentFlow#createPaymentLink()` creates a product through PAT; `paymentUrl` is the product page and `checkoutHtml` opens checkout. |
| Existing product checkout | Supported | `buildHostedCheckoutHtml()` opens hosted checkout for a product you already manage in Shopier. |
| OSB | Supported | `verifyOsb`, `handleOsb`, and `ShopierOsbClient`. |
| PAT REST API | Supported | Bearer token client for documented `api.shopier.com/v1` endpoints, pagination headers, and async `paginate()`. |
| OAuth 2.0 | Supported | `ShopierOAuthClient` (`@nopeion/shopier/oauth`) for App Store authorization code, token refresh, and revocation. |
| Refunds | Supported | List, get, and create refund requests. `create()`'s error responses are not fully reliable (see the warning in [PAT REST API](#pat-rest-api)). |
| REST webhooks | Supported | Verify `Shopier-Signature`, enforce optional `toleranceSec` replay window, parse typed events. |
| Sandbox mode | Not assumed | Use real credentials only in server-side local/test environments. |

## Install

```bash
npm install @nopeion/shopier
```

## Environment

Default credentials:

```bash
SHOPIER_PAT=your-personal-access-token
SHOPIER_WEBHOOK_TOKEN=your-webhook-token
SHOPIER_SHOP_SLUG=your-shop-slug
SHOPIER_OSB_USERNAME=your-osb-username
SHOPIER_OSB_PASSWORD=your-osb-password
```

Named sets for multi-key projects:

```bash
SHOPIER_PAT_PRIMARY=...
SHOPIER_PAT_SECONDARY=...

SHOPIER_OSB_PRIMARY_USERNAME=...
SHOPIER_OSB_PRIMARY_PASSWORD=...
SHOPIER_OSB_SECONDARY_USERNAME=...
SHOPIER_OSB_SECONDARY_PASSWORD=...
```

Never commit real keys, PATs, webhook tokens, or OSB passwords.

## PAT Hosted Checkout

Use PAT credentials to create a Shopier product as the payment carrier.

```ts
import { ShopierApiClient, ShopierPaymentFlow } from '@nopeion/shopier';

const client = new ShopierApiClient({ pat: process.env.SHOPIER_PAT });
const payments = new ShopierPaymentFlow({ client });

const payment = await payments.createPaymentLink({
  title: 'Premium Plan',
  amount: '149.90',
  currency: 'TRY',
  imageUrl: 'https://example.com/cover.png',
  orderId: 'local-order-123',
  hostedCheckout: true,
  shopSlug: 'your-shop-slug',
});

res.send(payment.checkoutHtml);
// Store payment.productId with local-order-123 for webhook reconciliation.
```

`payment.paymentUrl` is the Shopier product page. For hosted checkout, send `payment.checkoutHtml` from your server so the browser posts to Shopier checkout. `fastPay` and `fastPayHtml` remain as backward-compatible aliases, but new code should use `hostedCheckout` and `hostedCheckoutHtml`.

For one-off/custom payments, create a product per payment and clean it up after the `order.created` webhook. For fixed catalog items, create the product once and reuse its checkout form.

```ts
import { buildHostedCheckoutHtml } from '@nopeion/shopier';

const checkoutHtml = buildHostedCheckoutHtml({
  productId: '48260043',
  shopSlug: process.env.SHOPIER_SHOP_SLUG!,
});

res.send(checkoutHtml);
```

```ts
const payment = await payments.createEphemeralPayment({
  title: 'Premium Plan',
  amount: 149.9,
  imageUrl: 'https://cdn.example.com/cover.png',
  hostedCheckout: true,
  shopSlug: 'your-shop-slug',
  ttlMs: 60 * 60 * 1000,
});

// Call after a failed/expired attempt, or let your webhook handler clean it up.
await payment.cleanup();
```

If you only need the product page:

```ts
const payment = await payments.createPaymentLink({
  title: 'Premium Plan',
  amount: 149.9,
  imageUrl: 'https://example.com/cover.png',
});

console.log(payment.paymentUrl);
```

## PAT REST API

```ts
import { ShopierApiClient } from '@nopeion/shopier';

const client = new ShopierApiClient({
  pat: process.env.SHOPIER_PAT, // or { credentialName: 'primary' }
});

const orders = await client.orders.list({
  dateStart: '2026-01-01T00:00:00Z', // required - see the note below
  limit: 10,
  fulfillmentStatus: 'unfulfilled',
});

// Read Shopier-Pagination-* response headers directly:
const page = await client.requestWithMeta('/products', { query: { page: 1, limit: 50 } });
console.log(page.pagination.totalPages, page.pagination.totalItems);

// Or iterate across every page automatically:
for await (const product of client.paginate('/products', { productType: 'digital' }, { limit: 50 })) {
  console.log(product.id);
}

const order = await client.orders.get('order-id');
const transaction = await client.orders.getTransaction('order-id');

const refund = await client.createRefund({
  orderId: 'order-id',
  amount: '10.00',
  note: 'Customer requested refund',
});
```

> **Warning:** A `refunds.create()` call can respond with a 500 even when Shopier actually started processing the refund. Observed live: the request returned `500 Internal server error`, a second attempt returned `400` with "there is a pending refund request about the order," and the shop dashboard showed the refund as processing, while both `orders.get()` and `refunds.list({ orderId })` still reported no refund at all. Do not treat a failed `refunds.create()` response as proof nothing happened, and do not retry it automatically for this reason (retry already excludes POST by default; see below). Check the Shopier dashboard, or wait and re-check `refunds.list()`, before assuming a retry is safe.

### Endpoint Map

| Namespace | Methods |
| --------- | ------- |
| `balance` | `get`, `transactions.list`, `transactions.get` |
| `categories` | `list`, `create`, `get`, `update`, `delete` |
| `discounts.codes` | `list`, `create`, `get`, `update`, `delete` |
| `discounts.automatic` | `list`, `create`, `get`, `update`, `delete` |
| `orders` | `list`, `get`, `update`, `fulfill`, `getTransaction` |
| `payouts` | `list`, `get`, `transactions.list` |
| `products` | `list`, `create`, `get`, `update`, `delete` |
| `refunds` | `list`, `create`, `get` |
| `selections` | `list`, `create`, `get`, `update`, `delete` |
| `shippings` | `list`, `create`, `get`, `delete` |
| `shop` | `getOwner`, `getSettings`, `updateSettings` |
| `variations` | `list`, `create`, `get`, `update`, `delete` |
| `webhooks` | `list`, `create`, `delete` |

> **Note:** Shopier's `/orders` endpoint returns an **empty array, not an error**, when neither `dateStart` nor `dateEnd` is given (confirmed against the live API). `orders.list()` guards against this: calling it without at least one of them throws a `ValidationError` immediately instead of silently returning zero results. Pass both as `YYYY-MM-DDTHH:mm:ssZ`.
>
> ```ts
> const orders = await client.orders.list({
>   dateStart: '2026-01-01T00:00:00Z',
>   dateEnd: new Date().toISOString().replace(/\.\d+Z$/, 'Z'),
> });
> ```
>
> Other endpoints accepting `dateStart`/`dateEnd` (`payouts.list`, `refunds.list`, `products.list`, `balance.transactions.list`) are not guarded, since this was only confirmed live for orders and we didn't assume the same behavior elsewhere.

### Retries and rate limits

The client retries transient failures on its own: HTTP 408, 429, 500, 502, 503 and 504, plus timeouts and network errors. Backoff is exponential with jitter, and a `Retry-After` header is honoured when Shopier sends one.

**POST is not retried by default.** A POST that timed out or returned a 500 may still have been applied on Shopier's side, so repeating it could issue a second refund or create a duplicate product. Idempotent methods (`GET`, `PUT`, `DELETE`) are retried normally. HTTP 429 is the one exception that is retried for every method, because a rate limited request was rejected before it was processed.

```ts
const client = new ShopierApiClient({
  pat: process.env.SHOPIER_PAT,
  retry: {
    maxRetries: 2,        // retries after the first attempt; 0 disables
    baseDelayMs: 500,     // doubled each attempt
    maxDelayMs: 8000,     // caps any single wait, including Retry-After
    onRetry: ({ attempt, status, delayMs }) => {
      console.warn(`Shopier retry ${attempt}: status ${status}, waiting ${delayMs}ms`);
    },
  },
});
```

`timeoutMs` applies to each attempt, not to the retried sequence as a whole. Passing your own `AbortSignal` cancels everything, including a pending backoff wait, and a cancellation is never retried.

To retry a POST you know is safe to repeat, opt in per request:

```ts
await client.request('/products', {
  method: 'POST',
  body: input,
  retry: { retryNonIdempotent: true },
});
```

Every `create` call also accepts an `idempotencyKey`, sent as the `Idempotency-Key` header:

```ts
import { createIdempotencyKey } from '@nopeion/shopier';

const idempotencyKey = createIdempotencyKey();

await client.refunds.create(
  { orderId: 'order-1', amount: '10.00' },
  { idempotencyKey }
);
```

> **Warning:** **This does not make the POST retryable, and it is not a safety mechanism.** We tested it live: two identical `products.create()` calls with the same `Idempotency-Key` created two separate products, so Shopier does not deduplicate on it. Supplying a key alone changes nothing about retry behaviour: you still need `retry: { retryNonIdempotent: true }` to retry that POST, and doing so is exactly as risky as without a key. Use `idempotencyKey` only for your own request tracing/correlation (for example, matching a log line back to a specific attempt), not as license to retry.

`shouldRetry` replaces the default decision, and receives the default in `context.retryable` so you can build on it:

```ts
const client = new ShopierApiClient({
  pat: process.env.SHOPIER_PAT,
  retry: {
    shouldRetry: (context) => context.retryable || context.status === 409,
  },
});
```

## OAuth 2.0 (Shopier App Store)

For apps distributed on the Shopier App Store, use `ShopierOAuthClient` (also available from `@nopeion/shopier/oauth`):

```ts
import { ShopierOAuthClient } from '@nopeion/shopier/oauth';

const oauth = new ShopierOAuthClient({
  clientId: process.env.SHOPIER_CLIENT_ID!,
  clientSecret: process.env.SHOPIER_CLIENT_SECRET!,
  redirectUri: 'https://app.example.com/oauth/callback',
});

// 1. Redirect merchant to Shopier authorization page
const { url, state } = oauth.buildAuthorizationUrl({
  scopes: ['orders:read', 'products:read', 'shop:read'],
});

// 2. Exchange authorization code (valid for 10 minutes)
const tokens = await oauth.exchangeCode(code);
const api = oauth.createApiClient(tokens.accessToken);

// 3. Rotate single-use refresh token before the 3-day access token expires
const rotated = await oauth.refreshToken(tokens.refreshToken!);
```

## Webhooks

```ts
import { verifyAndParseWebhook } from '@nopeion/shopier';

const event = verifyAndParseWebhook({
  webhookToken: process.env.SHOPIER_WEBHOOK_TOKEN,
  body: rawBody,
  headers: req.headers,
  toleranceSec: 300, // optional: reject replayed requests outside a 5-minute window
});

switch (event.type) {
  case 'order.created':
    await handleOrderCreated(event.data);
    break;
  case 'refund.updated':
    await handleRefundUpdated(event.data);
    break;
}
```

Webhook signatures are computed with HMAC-SHA256 over the raw request body. Keep the raw body unmodified until verification is complete. Pass `toleranceSec` to also validate `Shopier-Timestamp` against replay attacks.

## OSB

```ts
import { ShopierOsbClient } from '@nopeion/shopier';

const osb = new ShopierOsbClient({ credentialName: 'primary' });
const result = osb.handle({
  res: req.body.res,
  hash: req.body.hash,
});

if (result.verified) {
  await processOsbPayload(result.payload);
}
```

## Diagnostics and helpers

```bash
shopier doctor
shopier doctor --live
shopier doctor --live --json
```

```ts
import {
  ShopierWebhookRouter,
  createPaymentResponse,
  handleWebhookRequest,
  runLiveShopierDiagnostics,
  runShopierDiagnostics,
} from '@nopeion/shopier';

const diagnostics = runShopierDiagnostics({
  require: ['pat', 'webhook', 'shopSlug'],
  imageUrl: 'https://cdn.example.com/cover.png',
});

// Or probe GET /shop/owner and GET /balance with your PAT:
const liveDiagnostics = await runLiveShopierDiagnostics();

const router = new ShopierWebhookRouter({
  webhookToken: process.env.SHOPIER_WEBHOOK_TOKEN,
  toleranceSec: 300,
});
router.on('order.created', async (event) => {
  // event.data is typed as ShopierOrder automatically
  await fulfillOrder(event.data);
});

export async function POST(request: Request) {
  return handleWebhookRequest(request, router);
}

return createPaymentResponse(payment);
```

Test helpers are available from `@nopeion/shopier/testing`:

```ts
import { createMockShopierFetch, createShopierWebhookFixture } from '@nopeion/shopier/testing';
```

## Playground

The companion [`shopier-playground`](https://github.com/nopeion/shopier-playground) repository is a **zero-build** local UI (plain Node.js + vanilla HTML/CSS/JS, only depending on `@nopeion/shopier`) for hosted checkout, orders/fulfillment/refunds, products/categories, shop/balance/payouts, a live webhook receiver & subscription manager, an offline retry/backoff demo, and OSB verification.

```bash
git clone https://github.com/nopeion/shopier-playground.git
cd shopier-playground
npm install
copy .env.example .env
npm start
```

Open `http://localhost:3115` (use `npm run dev` for `node --watch` auto-reload).

See the [v2 migration guide](./docs/migration-v2.md) before upgrading from the classic checkout API.

## Reference Package Notes

`shopier-pat-api` inspired a few ergonomic ideas: simple PAT construction, resource methods, webhook verifier instances, and quick local payment-flow examples. This SDK keeps those ideas while adding broader endpoint coverage, payment-flow helpers, diagnostics, OSB helpers, and testing utilities.

## Verify

```bash
npm run lint
npm test
npm run build
```

## Security

- Run all Shopier operations that require secrets on the server.
- Do not put PATs, webhook tokens, or OSB passwords in frontend bundles.
- Use idempotency in your app before fulfilling webhook or OSB events.
- Log `ShopierError#toSafeJSON()` instead of raw error details when possible.

## Exports

```ts
import {
  ShopierApiClient,
  ShopierOAuthClient,
  ShopierOsbClient,
  ShopierPaymentFlow,
  ShopierWebhookRouter,
  buildHostedCheckoutHtml,
  buildShopierOAuthUrl,
  createIdempotencyKey,
  ShopierWebhookVerifier,
  runLiveShopierDiagnostics,
  runShopierDiagnostics,
  safeJsonParse,
  verifyAndParseWebhook,
} from '@nopeion/shopier';
```

## Contributing and Security

See [CONTRIBUTING.md](CONTRIBUTING.md) and [CHANGELOG.md](CHANGELOG.md).
Report security problems privately as described in [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE)
