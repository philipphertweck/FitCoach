# FitCoach

[![Tests](https://github.com/ockiphertweck/FitCoach/actions/workflows/test.yml/badge.svg?branch=main)](https://github.com/ockiphertweck/FitCoach/actions/workflows/test.yml)
[![E2E Tests](https://github.com/ockiphertweck/FitCoach/actions/workflows/e2e.yml/badge.svg?branch=main)](https://github.com/ockiphertweck/FitCoach/actions/workflows/e2e.yml)
[![Quality Gate Status](https://sonarcloud.io/api/project_badges/measure?project=ockiphertweck_FitCoach&metric=alert_status)](https://sonarcloud.io/summary/new_code?id=ockiphertweck_FitCoach)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Node ≥ 22](https://img.shields.io/badge/node-%E2%89%A522-brightgreen)

**A self-hosted AI training coach for your Garmin data, powered by Claude.**

FitCoach pulls your activities and recovery data from Garmin, computes training load (ATL / CTL / TSB) and uses the Anthropic Claude API to give you a daily "train or rest?" recap, an interactive coaching chat and weekly reports. It runs on your own hardware, stores everything in your own Postgres, and you bring your own Claude API key — no subscription, no vendor lock-in.

| Home | Coach |
|---|---|
| ![Home](screenshots/home.png) | ![Coach](screenshots/coach.png) |

| Trends | Settings |
|---|---|
| ![Trends](screenshots/trends.png) | ![Settings](screenshots/settings.png) |

## Contents

- [Features](#features)
- [Quick start](#quick-start)
- [Configuration](#configuration)
- [Connecting Garmin](#connecting-garmin)
- [Data privacy](#data-privacy)
- [How it works](#how-it-works)
- [Development](#development)
- [Contributing](#contributing)
- [Security](#security)
- [Disclaimer](#disclaimer)
- [License](#license)

---

## Features

- **Daily recap** — a streamed "train or rest today?" recommendation on the Home screen; regenerated only when your data changes (new activity, profile edit)
- **Coach chat** — persistent multi-turn conversation aware of your activity history and athlete profile
- **Weekly reports** — distance, duration, heart rate, ATL/CTL and coaching notes
- **Wellness details** — tap any recovery tile for a 7-day to 1-year chart with your personal normal range, trend and a short AI note; resting HR, respiration, SpO2, sleep and HRV also show a general guideline with linked peer-reviewed sources (resting HR includes the athlete range)
- **Trends** — weekly charts for distance, duration and heart rate
- **Training load** — ATL / CTL / TSB from a TRIMP-style session load
- **Garmin import** — activities, sleep, HRV, Body Battery, stress, resting heart rate, respiration, SpO2 and calories via a Garmin personal API key, synced automatically
- **Athlete profile** — weight, height, max HR, FTP and sex for personalised advice
- **Bring your own key** — Claude API key stored AES-256-GCM encrypted, set in the UI
- **German & English**, light / dark / system theme
- **Single-user by design** — the first account locks the instance

## Quick start

**Requirements:** Git, Docker with Compose v2, a [Garmin personal API key](#connecting-garmin) and an [Anthropic API key](https://console.anthropic.com/).

```bash
git clone https://github.com/ockiphertweck/FitCoach.git
cd FitCoach
cp .env.example .env
```

Fill in three values in `.env` (everything else can stay as it is):

```bash
openssl rand -base64 32   # → JWT_SECRET
openssl rand -base64 32   # → API_KEY_ENCRYPTION_KEY
openssl rand -hex 16      # → DB_PASSWORD, and replace "changeme" in DATABASE_URL with the same value
```

Then start the stack:

```bash
docker compose up -d --build     # or ./setup.sh, which checks Docker and .env first
```

Migrations run automatically on every API start (`docker compose logs api` shows "Migrations applied").

**First run:**

1. Open **http://localhost:3001** — you are sent to **/setup** to create your account. This locks the instance; further sign-ups are refused.
2. **Settings → Claude API Key** — paste your Anthropic key.
3. **Settings → Garmin** — connect your account.
4. **Settings → Athlete Profile** — fill in weight, height, max HR, FTP and sex.
5. Open **Home** — once the Garmin import is done, the daily recap appears.

### Running on a server

The browser calls the API at `NEXT_PUBLIC_API_URL`, which is **baked into the frontend at build time** (default `http://localhost:3000`). To reach FitCoach from another machine or a domain, set `NEXT_PUBLIC_API_URL` and `FRONTEND_URL` (used for CORS) in `.env` and rebuild with `docker compose up -d --build`.

Anything other than `localhost` should be served over HTTPS (e.g. behind a reverse proxy): the session cookie is marked `Secure` exactly when `FRONTEND_URL` starts with `https://`. Postgres is published on `127.0.0.1` only.

## Configuration

| Variable | Required | Description |
|---|---|---|
| `JWT_SECRET` | ✅ | JWT signing secret (≥ 32 chars) |
| `API_KEY_ENCRYPTION_KEY` | ✅ | AES-256-GCM key for stored API keys (≥ 32 chars) |
| `DB_PASSWORD` | ✅ | Postgres password — letters and digits only (it is embedded in a URL). Applied only when the volume is first created; changing it later needs `docker compose down -v`, which wipes the data. |
| `DATABASE_URL` | ✅ | Connection string used on the host (`pnpm dev`, `db:migrate`). The Docker API container overrides it. |
| `CLAUDE_API_KEY` | – | Instance-wide fallback Claude key; usually set in Settings instead |
| `FRONTEND_URL` | – | Frontend origin allowed by CORS (default `http://localhost:3001`) |
| `NEXT_PUBLIC_API_URL` | – | API URL the browser calls, read at **build** time (default `http://localhost:3000`) |
| `POSTHOG_API_KEY` | – | Optional usage analytics; disabled if unset |
| `POSTHOG_HOST` | – | Default `https://eu.i.posthog.com` |

The Garmin key is not an environment variable — you paste it in Settings. `GARMIN_API_KEY` in `.env.example` is only used by the dev script `pnpm --filter api garmin:probe`.

## Connecting Garmin

1. Create a personal API key at [connect.garmin.com/app/settings/personalApiToken](https://connect.garmin.com/app/settings/personalApiToken).
2. In FitCoach open **Settings → Garmin**, paste the key and click **Connect**. It is stored encrypted.
3. The first import pulls **up to 2 years of activities and recovery data**. Accounts connected before this version get the same 2-year backfill once. It runs in the background; Home shows "Importing from Garmin…" until it is done.

Afterwards FitCoach syncs whenever you open Home, **at most every 15 minutes**; **Sync now** forces a sync. When the key expires, Settings asks for a new one — your data is kept and the reconnect only syncs what is new.

## Data privacy

All activity data, wellness data, chat history and credentials live in your own Postgres database. FitCoach makes only these external calls:

- **Anthropic Claude API** — recent activities, sleep, HRV, Body Battery, stress, resting heart rate, your profile and chat messages are sent to generate coaching answers. Opening a wellness detail view sends that one metric's series (up to a year, as weekly averages) with its normal range and trend. Raw Garmin payloads are never sent. See [Anthropic's privacy policy](https://www.anthropic.com/privacy).
- **Garmin** — the data source; data is fetched and stored locally.
- **PostHog** (optional, off unless `POSTHOG_API_KEY` is set) — usage analytics and LLM metrics. Privacy mode is forced on every Claude call, so no prompt or response content is sent. EU instance by default.

To delete everything: `docker compose down -v`.

## How it works

```
Browser ──HTTP/SSE──▶ API (Fastify) ──▶ PostgreSQL (pg16 + pgvector)
 Next.js 15            Zod + Drizzle  ──▶ Garmin API   (personal API key)
 port 3001             port 3000      ──▶ Claude API   (your key, streaming)
```

| Layer | Stack |
|---|---|
| Frontend | Next.js 15 (App Router), React 19, TanStack Query, shadcn/ui |
| API | Fastify v5, `fastify-type-provider-zod`, Drizzle ORM, `jose` JWT in an HTTP-only cookie |
| Database | PostgreSQL 16 with pgvector |
| Shared | Zod schemas in `packages/shared`, used by API and frontend |
| Tooling | pnpm workspaces, Biome, Vitest, Playwright |

**Daily recap lifecycle:** the browser posts `{ date }` → the API verifies the session and decrypts your Claude key → loads 42 days of activities and computes ATL/CTL/TSB → streams Claude's answer back as Server-Sent Events → stores the recap keyed by date and an input hash, so it is only regenerated when your data changes.

### Training load

Session load is `durationHours × intensity`, where intensity is RPE (1–10), else average heart rate ÷ 10, else 5. ATL and CTL are exponentially weighted moving averages walked day by day, so rest days decay both:

| Metric | Window | Meaning |
|---|---|---|
| ATL — Acute Training Load | 7 days (α = 0.25) | Short-term fatigue |
| CTL — Chronic Training Load | 42 days (α ≈ 0.046) | Long-term fitness |
| TSB — Training Stress Balance | CTL − ATL | Form: > +5 fresh, < −10 accumulating fatigue |

<details>
<summary><strong>API reference</strong></summary>

All routes except `/auth/*` require a valid `fitcoach_token` cookie.

| Method | Path | Description |
|---|---|---|
| `GET` | `/auth/status` | First-run check — `{ setup: boolean }` |
| `POST` | `/auth/setup` | Create account + set session cookie |
| `POST` | `/auth/login` | Validate credentials + set session cookie |
| `POST` | `/auth/logout` | Clear session cookie |
| `GET` | `/auth/me` | Current user |
| `GET` | `/activities` | Paginated list — `limit`, `offset`, `sport`, `from`, `to` |
| `GET` | `/activities/stats` | Current `{ atl, ctl, tsb }` |
| `GET` | `/activities/:id` | Single activity |
| `GET` | `/wellness?date=` | Garmin recovery data — `{ today, days, normals }` (last 7 days, normal ranges from 60 days) |
| `GET` | `/wellness/history` | Series, normal range, average and trend — `metric`, `period`, `date` |
| `GET` | `/ai/recommendation?date=` | Stored daily recap — `{ hasKey, recap }` |
| `POST` | `/ai/recommendation` | Stream daily recap (SSE) — body `{ date }` |
| `POST` | `/ai/chat` | Stream chat reply (SSE) |
| `GET` | `/ai/chat/history` | Chat history |
| `DELETE` | `/ai/chat/history` | Clear chat history |
| `GET` | `/ai/wellness-note` | Stored wellness note — `{ hasKey, note }`; `metric`, `period`, `date` |
| `POST` | `/ai/wellness-note` | Generate a wellness note — body `{ metric, period, date, lang }` |
| `POST` | `/ai/weekly-report` | Generate / return this week's report |
| `POST` | `/garmin/connect` | Validate + store Garmin key, start initial import |
| `GET` | `/garmin/status` | `{ connected, status, lastSyncedAt, lastError, keyExpiresAt }` |
| `POST` | `/garmin/sync` | Incremental sync (15 min gate; body `{ force }`) |
| `DELETE` | `/garmin/key` | Remove Garmin key + sync state (data kept) |
| `GET` | `/settings/apikey` | Configured providers |
| `POST` | `/settings/apikey` | Save encrypted API key |
| `DELETE` | `/settings/apikey/:provider` | Remove API key |
| `GET` | `/settings/profile` | Athlete profile |
| `PUT` | `/settings/profile` | Update athlete profile |

</details>

<details>
<summary><strong>Data model</strong></summary>

```
users                id, email, passwordHash, createdAt
apiKeys              userId, provider ("anthropic" | "garmin"), encryptedKey*      UNIQUE(userId, provider)
garminSync           userId (PK), status, lastSyncedAt, lastError, keyExpiresAt, importedAt,
                     historyBackfilledAt
dailyWellness        userId, date, sleep, HRV, Body Battery, stress, resting HR, respiration,
                     SpO2, calories                                              UNIQUE(userId, date)
userProfiles         userId (PK), sex, weightKg, heightCm, maxHeartRate, ftpWatts
activities           userId, externalId, source, sportType, startDate, duration, distance,
                     elevation, HR, pace, RPE, calories, rawData (jsonb), streamData (jsonb)
                     UNIQUE(userId, externalId, source)
chatHistory          userId, role, content, tokensUsed, createdAt
dailyRecommendations userId, date, inputHash, content, tokensUsed, generatedAt    UNIQUE(userId, date)
weeklyReports        userId, weekStart, summary, metrics (jsonb)                  UNIQUE(userId, weekStart)
wellnessNotes        userId, metric, period, inputHash, content, tokensUsed, generatedAt
                     UNIQUE(userId, metric, period)
```

`*` encrypted at rest with AES-256-GCM. The schema in `apps/api/src/db/schema.ts` is the single source of truth.

</details>

## Development

**Requirements:** Node.js ≥ 22 and pnpm ≥ 10 (`corepack enable` gives you the pinned version), plus Docker for Postgres.

```bash
cp .env.example .env              # fill in as described in Quick start
docker compose up postgres -d     # Postgres on 127.0.0.1:5432
pnpm install
pnpm --filter api db:migrate
pnpm dev                          # API on :3000, frontend on :3001, both with hot reload
```

If port 5432 is taken by another Postgres, stop it or change the published port in `docker-compose.yml` and `DATABASE_URL`.

| Command | What it does |
|---|---|
| `pnpm test` | Unit tests (shared + API, Vitest) |
| `pnpm --filter api test:coverage` | API tests with coverage → `apps/api/coverage/index.html` |
| `pnpm test:e2e` | Playwright end-to-end tests |
| `pnpm lint` / `pnpm lint:fix` | Biome lint + format check / autofix |
| `pnpm --filter api tsc --noEmit` | Type check the API |
| `pnpm --filter api db:generate` | Generate a migration after changing `schema.ts` |
| `pnpm --filter api db:studio` | Drizzle Studio at localhost:4983 |

### Project layout

```
apps/
  api/                 Fastify REST + SSE API
    src/routes/        HTTP layer only — validation and orchestration
    src/services/      business logic (training load, recap, encryption, garmin/ sync)
    src/db/            Drizzle client + schema.ts
    drizzle/           generated SQL migrations
  frontend/            Next.js App Router app
    src/app/           pages: home, activities, trends, coach, settings
    src/components/    shadcn/ui primitives + app components
    src/lib/           typed API client, SSE helper, i18n
    e2e/               Playwright tests
packages/shared/       Zod schemas shared by API and frontend
db/init.sql            pgvector / pgcrypto bootstrap
```

## Contributing

Issues and pull requests are welcome. For anything bigger than a small fix, please open an issue first so we can agree on the approach.

1. Fork the repo and create a branch from `main` (e.g. `feat/strava-import`, `fix/recap-timezone`).
2. Keep business logic in `apps/api/src/services/`, route handlers thin, and reuse schemas from `packages/shared`.
3. Add tests: a unit test for every new service function, a regression test for every bug fix, an E2E test for new user flows.
4. Database changes: edit `schema.ts` and run `pnpm --filter api db:generate` — never write migrations by hand.
5. Make sure `pnpm lint`, `pnpm test` and `pnpm test:e2e` pass.
6. Use [Conventional Commits](https://www.conventionalcommits.org/) (`feat(api): …`, `fix(frontend): …`, `docs: …`) and open a PR against `main`.

Please never log personal data (emails, activity content, chat messages) or secrets, and never send raw Garmin payloads to the Claude API.

## Security

Please **do not open a public issue** for security problems. Report them privately via [GitHub Security Advisories](https://github.com/ockiphertweck/FitCoach/security/advisories/new) instead.

## Disclaimer

FitCoach is an independent project and is not affiliated with, endorsed by or sponsored by Garmin or Anthropic. Its output is generated by an AI model and is not medical advice — talk to a doctor or qualified coach before making decisions about your health or training.

## License

[MIT](LICENSE) © 2026 Philipp Hertweck
