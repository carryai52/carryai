# aicarry

aicarry is a sports and esports match analysis service. It combines current fixtures, sport-specific historical models and verified context with an AI explanation pipeline. Market prices are isolated to an optional post-forecast comparison and never calculate Carry probabilities.

## Stack

- Next.js 16 and React 19
- AI SDK with direct DeepSeek, plus Gemini, Groq and OpenRouter fallbacks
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

Carry uses direct DeepSeek first when `DEEPSEEK_API_KEY` is configured. Set
`DEEPSEEK_MODEL=deepseek-v4-flash` unless a later model is deliberately chosen.
Gemini, Groq and OpenRouter remain outage fallbacks only.

Live web research uses `BRAVE_SEARCH_API_KEY`. For each sports match, Carry runs
three bounded Brave searches (fixture/availability, form/matchup and recent
news). By default, excerpts are used only for the current request: concurrent
identical requests are still deduplicated in memory, but no Brave response is
persisted. Set `BRAVE_SEARCH_ALLOW_STORAGE=true` only after confirming that the
Brave plan explicitly grants storage rights; then the existing match cache is
enabled. Brave is called server-side only; never expose this key to the browser.

Model IDs can be changed in Vercel without editing application code:

- `DEEPSEEK_MODEL` — primary model for user-facing analysis, classification and sports tools.
- `GEMINI_ANALYSIS_MODEL` — Gemini fallback model.
- `GROQ_STRUCTURED_MODEL` — fast classifier that must support structured JSON output.
- `GROQ_TOOLS_MODEL` — Groq fallback that must support reliable multi-step tool calling.
- `OPENROUTER_MODEL` — final fallback when the direct providers fail.

The fallback order is DeepSeek → Gemini → Groq → OpenRouter for analysis and DeepSeek → Groq → Gemini → OpenRouter for classification. Only replace these values with provider-compatible model IDs; an incompatible structured-output or tool-calling model will be skipped by the fallback chain.

API keys can be rotated by adding suffixes `_2` through `_10`, for example `GEMINI_API_KEY_2`.

## Statistical forecast models

Carry's sport registry separates language generation from probability calculation:

- the server resolves the fixture and reads completed results from API-Football
  plus the durable PostgreSQL history cache;
- football v3 calculates recency-weighted strength, opponent-adjusted form,
  attack/defence rates and expected goals, then derives 1X2 from a goal matrix;
- every other visible sport is routed to an explicit sport-specific model or
  hidden when no approved data-backed model is available; generic team Elo is
  not a production fallback;
- DeepSeek receives the frozen result only to explain verified facts in
  Carry's voice. It cannot submit factor scores, probabilities or odds;
- every issued forecast stores its pre-kickoff feature snapshot. A daily Vercel
  cron records football results through API-Football and other supported sport
  results through TheSportsDB, chronologically replays imported football and
  visible team-sport fixtures using only older matches, rebuilds log
  loss/Brier/calibration metrics, and enables temperature calibration only
  after 100 settled examples;
- production requires an explicitly configured paid `THESPORTSDB_API_KEY`;
  the public development key is never selected there;
- candidate models remain candidates until their holdout Brier or log loss
  beats the registered baseline without material calibration regression;
- the frozen cache is keyed by event, profile, model and provider snapshot
  revision (with bounded TTL windows when no explicit revision exists), stored
  durably in PostgreSQL and serialized with an advisory lock across Vercel
  instances. A new verified server revision creates a new immutable snapshot.

See [the supported sport matrix](docs/SUPPORTED_SPORTS.md) and
[the data-source/licensing gate](docs/SPORT_DATA_SOURCES.md) for the exact
production, baseline and unavailable status of every registered family.

Run the migration before deploying this model:

```bash
pnpm db:migrate
```

Set `CRON_SECRET` in Vercel. The included `vercel.json` invokes
`/api/cron/model-settlement` once per day and Vercel sends that secret as a
Bearer token. To build the initial three-to-five-season corpus without making a
chat request expensive, set the exact API-Football league IDs and seasons in
`CARRY_MODEL_HISTORY_LEAGUES` and `CARRY_MODEL_HISTORY_SEASONS` (for example
`39,140` and `2023,2024,2025`). The same daily job imports one incomplete
league-season in durable pages at a time (default: three pages per run) and
uses the stored matches in subsequent forecasts. Set
`CARRY_MODEL_HISTORY_PAGES_PER_RUN` only if the API-Football plan can handle a
larger daily import.

## Payments

Payments use Whop hosted checkout. The server owns the SKU, regional currency,
price and fulfillment; clients send only a canonical `productId`, an
idempotency `requestId`, the plan-only `autoRenew` choice, and the optional
`checkoutMode` (`local` by default or `crypto`).

- Paid plans default to a recurring 30-day subscription when `autoRenew=true`:
  Pro grants 50 tokens and High grants 150 tokens after every successful
  payment. A buyer can clear the checkout checkbox to make the plan a one-time
  30-day purchase. Token packs are always one-time and grant 10, 50 or 100
  tokens.
- Currency is selected from `x-vercel-ip-country`, then `Accept-Language`,
  across the 12-currency catalog. The major-unit catalog amount is floored with
  `Math.floor` and displayed by the app. One-time checkout sends that exact
  value as Whop's `initial_price`; recurring checkout sends it as
  `renewal_price` with no additional one-time initial fee. Whop charges the
  renewal price at checkout and again every 30 days.
- Local checkout includes every compatible Whop platform-default payment
  method for the selected currency. Crypto is USD-only and one-time-only at
  Whop, so it is explicitly disabled for recurring plans. The backend retains
  an explicit one-time USD crypto mode, but the current single-button UI does
  not expose a second crypto-only path. Actual method availability still
  depends on Whop and the merchant account.
- Before exposing crypto in a live merchant account, connect Coinbase from
  Whop Dashboard → Balance → Additional payment methods → Coinbase. The code
  cannot complete that account-owner authorization step on the merchant's
  behalf.
- `payment.succeeded` is fulfilled transactionally through durable orders,
  webhook events and a token ledger. Each distinct successful subscription
  payment extends access and grants the plan tokens once; duplicate requests,
  events and payment IDs do not grant tokens twice.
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

## Social Agent

The admin social agent publishes directly to Meta Threads API. Postiz is not used.

Required production environment variables:

```text
SOCIAL_AGENT_ENABLED=true
SOCIAL_PUBLISH_ENABLED=true
THREADS_APP_ID=<meta-threads-app-id>
THREADS_APP_SECRET=<meta-threads-app-secret>
THREADS_REDIRECT_URI=https://aicarry.online/api/social/threads/oauth/callback
```

Optional environment variables:

```text
THREADS_API_BASE_URL=https://graph.threads.net
THREADS_AUTHORIZE_URL=https://threads.net/oauth/authorize
THREADS_TOKEN_ENCRYPTION_KEY=<32+ character secret>
```

If `THREADS_TOKEN_ENCRYPTION_KEY` is not set, the app encrypts stored Threads tokens with `BETTER_AUTH_SECRET`. The Meta app must include this OAuth redirect URI exactly:

```text
https://aicarry.online/api/social/threads/oauth/callback
```

The app requests `threads_basic`, `threads_content_publish`, `threads_read_replies`, `threads_manage_replies`, and `threads_keyword_search`. In Meta Threads settings use these URLs:

```text
Redirect Callback URL: https://aicarry.online/api/social/threads/oauth/callback
Deauthorize Callback URL: https://aicarry.online/api/social/threads/deauthorize
Data Deletion Request URL: https://aicarry.online/api/social/threads/data-deletion
```

When adding the Redirect Callback URL in Meta, select the dropdown/chip that appears under the input before saving. The admin page can search Threads posts through `GET /keyword_search`, generate a reply from the selected post text, and publish only after an admin clicks the send button. Sending a reply uses the selected Threads media ID as `reply_to_id`.

## Deployment

The production application is deployed at [aicarry.online](https://aicarry.online). Changes merged into `main` are deployed through the connected Vercel project.
