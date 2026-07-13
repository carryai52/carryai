# aicarry

aicarry is a sports and esports match analysis service. It combines current fixtures, recent form, head-to-head history and market odds with an AI analysis pipeline.

## Stack

- Next.js 16 and React 19
- AI SDK with Gemini, Groq and OpenRouter fallback
- PostgreSQL (Neon) with Drizzle ORM
- Better Auth with phone verification through Telegram
- Vercel deployment and analytics

## Local development

Requirements: Node.js 22 and pnpm 10.14.0.

```bash
corepack enable
pnpm install --frozen-lockfile
cp .env.example .env.local
pnpm db:migrate
pnpm dev
```

Open `http://localhost:3000`.

To download configured environment variables from the linked Vercel project:

```bash
vercel link --team <team> --project <project>
vercel env pull .env.local --environment=production
```

Never commit `.env.local` or API credentials.

## Quality checks

```bash
pnpm typecheck
pnpm test
pnpm build
```

## Database

The application uses `DATABASE_URL` at runtime. Migration commands use `DATABASE_URL_UNPOOLED` when available to avoid running schema changes through a pooler.

```bash
pnpm db:generate
pnpm db:migrate
pnpm db:studio
```

## AI model configuration

Model IDs can be changed in Vercel without editing application code:

- `GEMINI_ANALYSIS_MODEL` — primary model for user-facing analysis with sports tools.
- `GROQ_STRUCTURED_MODEL` — fast classifier that must support structured JSON output.
- `GROQ_TOOLS_MODEL` — Groq fallback that must support reliable multi-step tool calling.
- `OPENROUTER_MODEL` — final fallback when Gemini and Groq candidates fail.

The fallback order is Gemini → Groq → OpenRouter for analysis and Groq → Gemini → OpenRouter for classification. Only replace these values with provider-compatible model IDs; an incompatible structured-output or tool-calling model will be skipped by the fallback chain.

API keys can be rotated by adding suffixes `_2` through `_10`, for example `GEMINI_API_KEY_2`.

## Payments

Payments use Whop hosted checkout. The server owns the SKU, regional currency,
price and fulfillment; clients send only a canonical `productId`, an
idempotency `requestId`, and the optional `checkoutMode` (`local` by default or
`crypto`).

- Paid plans are one-time 30-day purchases: Pro grants 50 tokens and High
  grants 100 tokens. Token packs grant 10, 50 or 100 tokens.
- Currency is selected from `x-vercel-ip-country`, then `Accept-Language`,
  across the 12-currency catalog. The major-unit catalog amount is floored with
  `Math.floor`; that exact value is sent as Whop's `initial_price` and displayed
  by the app.
- Local checkout includes Whop's platform-default payment methods and adds
  crypto only when the selected currency is USD. The explicit crypto checkout
  mode always uses the floored USD catalog price and enables only crypto (Whop
  does not offer crypto checkout in non-USD currencies). Actual method
  availability still depends on Whop and the merchant account.
- Before exposing crypto in a live merchant account, connect Coinbase from
  Whop Dashboard → Balance → Additional payment methods → Coinbase. The code
  cannot complete that account-owner authorization step on the merchant's
  behalf.
- `payment.succeeded` is fulfilled transactionally through durable orders,
  webhook events and a token ledger. Duplicate requests, events and payments do
  not grant tokens twice.
- Every checkout creates a unique Whop plan with `stock: 1`, making its hosted
  URL single-use. Unpaid matching URLs are reused, and each user is limited to
  10 simultaneous creating/ready orders to cap provider resource creation.
- An active High term cannot be downgraded through a new Pro checkout. If paid
  Pro and High webhooks race, fulfillment preserves High deterministically and
  extends the existing deadline rather than shortening it.

Configure these values from `.env.example`: `WHOP_API_KEY`,
`WHOP_WEBHOOK_SECRET`, `WHOP_COMPANY_ID`, `WHOP_CRYPTO_ENABLED`, and optionally `WHOP_APP_ID`. Keep
`WHOP_CRYPTO_ENABLED=false` until Coinbase setup is complete, then set it to
`true` and redeploy. The API
credential used to create checkout configurations needs:

- `company:basic:read`
- `checkout_configuration:create`
- `checkout_configuration:basic:read`
- `plan:create`
- `access_pass:create`
- `access_pass:update`

Provisioning the webhook through the Whop API additionally needs
`developer:manage_webhook`. Subscribe it to `payment.succeeded` and point it to:

```text
https://aicarry.online/api/billing/webhooks/whop
```

Use the signing secret returned by Whop as `WHOP_WEBHOOK_SECRET`, then apply the
database migration with `pnpm db:migrate` before enabling checkout in production.

## Deployment

The production application is deployed at [aicarry.online](https://aicarry.online). Changes merged into `main` are deployed through the connected Vercel project.
