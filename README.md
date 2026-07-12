# CarryAI

CarryAI is a sports and esports match analysis service. It combines current fixtures, recent form, head-to-head history and market odds with an AI analysis pipeline.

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

## Deployment

The production application is deployed at [carryai.vercel.app](https://carryai.vercel.app). Changes merged into `main` are deployed through the connected Vercel project.
