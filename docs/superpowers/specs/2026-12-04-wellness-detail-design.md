# Wellness detail view + AI trends — Design

Date: 2026-12-04 · Status: draft for owner review

## Why

The Home tiles show today's value only. The owner wants to tap a tile and see whether that value
is **normal for them and where it is heading**, with a short coach note. This is item 2 of the
handover's "Next up" list. (The purpose sentence is my assumption, accepted implicitly by the
owner; it drives the choice that normal range and trend are computed, not AI-generated.)

## Goals

- **New Home tiles:** resting heart rate, respiration rate (sleep average), SpO2 (sleep average).
  Skin temperature only if the Garmin Personal API returns it (probe first; drop it otherwise).
  *Probe 2026-12-04: the live probe failed (stored dev key expired, HTTP 400); the recorded shapes
  of every endpoint FitCoach fetches (`docs/superpowers/notes/2026-11-02-garmin-shapes.md`) contain
  no skin-temperature field → dropped.*
- **Every Home tile is tappable** (sleep, HRV, Body Battery, stress, resting HR, respiration,
  SpO2, calories) and opens a detail view:
  - phone: bottom sheet; laptop: centered dialog
  - period switch **7 T / 30 T / 90 T / 1 J** (1 year is the maximum window — owner decision)
  - line chart with the **personal normal range** as a shaded band
  - three stats: average over the period, normal range, trend
  - **order: chart first, then the AI note** (owner picked variant A in the mockup)
- **AI note per metric and period** (owner picked approach 2A): generated only when the user
  opens that metric+period, cached, regenerated only when the underlying data changed. Answers in
  the active language; `lang` is **not** part of the cache hash (same rule as the daily recap).
- **Full history import (owner decision):** when Garmin is connected, import everything Garmin
  returns, **activities and wellness, at most 2 years back**. Accounts that are already connected
  get a **one-time backfill** to 2 years. After that, the normal incremental sync is unchanged.
- New tile captions show today's deviation from the normal range ("↑ 3 über deinem
  Normalbereich" / "normal").

## Non-goals

- Early-warning banner (handover item 3) and Garmin profile sync (item 4) — separate projects.
- Windows longer than 1 year in the UI, even though up to 2 years are stored.
- Charts on the Trends page; it stays as is.
- Regenerating AI notes on language switch (cost; same rule as recap/insight).

## Anti-goals

- No Claude call without the user opening a detail view. Opening Home must stay free.
- No extra Garmin calls on the normal 15-minute sync for the new metrics.
- Never send `rawData` or other unneeded fields to Claude.

## Constraints

- Respiration and SpO2 are already in the sleep payload FitCoach fetches today
  (`dailySleepSummariesByDate`: `averageRespirationValue`, `averageSpO2Value`; see
  `docs/superpowers/notes/2026-11-02-garmin-shapes.md`). Resting HR is already stored
  (`daily_wellness.resting_heart_rate`). New columns only, no new endpoints for these three.
- Garmin rate limits (429): the import is already chunked (28 days) and sequential with backoff.
  2 years of wellness ≈ 27 chunks × 5 endpoints ≈ 135 calls once; activities are list calls only
  (FIT files stay lazy, loaded on the activity detail page).
- Migrations only via `schema.ts` + `drizzle-kit generate`.
- Merge gate: green CI and no Sonar regression (CLAUDE.md).

## Approaches considered

**History for the 1-year view**
- *A — extend import, backfill once* ✅ chosen, widened by the owner to "everything up to 2 years,
  activities too".
- B — stay at 90 days, no 1-year tab: drops the owner's wish.
- C — let history grow over time: 1-year tab mostly empty for months.

**AI note**
- *A — on tap, per metric × period, cached by data hash* ✅ chosen: cost only for what is viewed.
- B — one note per metric for all periods: doesn't match the selected tab.
- C — rule-based sentence, no AI: free but less useful.

**Detail layout:** A (chart → note) ✅ vs. B (note → chart).

## Design

### Data

- `daily_wellness`: add `respiration_avg` (real, breaths/min), `spo2_avg` (integer, %), and
  `skin_temp_delta` (real) only if the probe finds it. Mapped in `mapWellnessDay` from the sleep
  payload already passed in.
- `garmin_sync`: add `history_backfilled_at` (timestamp, nullable). `null` on an existing account
  → the next sync runs the 2-year backfill (activities + wellness), then sets it. New connections
  import 2 years directly and set it.
- New table `wellness_notes`: `userId`, `metric`, `period` (`7d|30d|90d|1y`), `inputHash`,
  `content`, `tokensUsed`, `generatedAt` — `UNIQUE(userId, metric, period)`; upsert replaces.

### Metric → charted value *(my call)*

| Tile | Column | Unit |
|---|---|---|
| Schlaf | `sleep_score` (fallback: `sleep_seconds` if no score) | score / h |
| HRV | `hrv_last_night` | ms |
| Body Battery | `body_battery_at_wake` | /100 |
| Stress | `stress_avg` | — |
| Ruhepuls | `resting_heart_rate` | bpm |
| Atmung | `respiration_avg` | /min |
| SpO2 | `spo2_avg` | % |
| Kalorien | `calories_total` | kcal |

The 2-year backfill reuses the existing import status ("Importing from Garmin…" on Home).

### Computation (API service, no AI)

- **Normal range:** mean ± 1 standard deviation of the metric over the **last 60 days** with data
  (needs ≥ 14 values, else "not enough data yet"). Independent of the selected period, so "normal"
  means the same on every tab. *(my call)*
- **Trend:** least-squares slope over the selected period; "steigend"/"fallend" only if the change
  across the period exceeds 0.5 SD, else "stabil". *(my call)*
- **Tile caption:** today's value vs. the normal range.
- 90 T and 1 J charts show daily points; the series sent to Claude is **weekly averages** for
  90 T / 1 J to keep tokens low. *(my call)*

### API

- `GET /wellness/history?metric=&period=&date=` → `{ points: [{date, value}], normal: {low, high}
  | null, average, trend }`. JWT `preHandler`, Zod for all params.
- `GET /ai/wellness-note?metric=&period=&date=` → stored note + `stale` flag (like the recap).
- `POST /ai/wellness-note` `{ metric, period, date, lang }` → generates, stores, returns the note.
  Uses the same small model the codebase already uses for short texts
  (`claude-haiku-4-5-20251001`, see `routes/ai.ts`) — confirm the current ID at implementation.
  Input: metric name, unit, series (weekly averages for 90 T/1 J), normal range, trend,
  today's value. Nothing else.

### Frontend

- Tiles become buttons (keyboard + `aria-label`), open a shared `WellnessDetail` component:
  bottom sheet below the `sm` breakpoint, dialog above (existing shadcn/ui primitives).
- Data via TanStack Query; the note loads with the GET, the "Analysieren"-style generation runs
  automatically on first open of a metric+period without a fresh note (that is the "on tap").
- All strings in `de` and `en`; numbers/dates localized like the rest of the app.

### Privacy (flag per CLAUDE.md)

New outbound flow: a longer series of **one** wellness metric (up to 1 year, aggregated weekly)
goes to the Claude API when a detail view is opened. Same category of data the daily recap already
sends; README "Data privacy" gets one sentence about it.

## Testing

- Unit: normal range / trend math (edge cases: < 14 values, flat series, gaps), mapper for the new
  fields, backfill trigger (`history_backfilled_at`), note cache hash ignores `lang`, history route
  auth + Zod.
- E2E: tap a tile → sheet/dialog opens, period switch changes the request, note appears, German
  sweep for the new strings.

## Left to the builder

- Exact chart library usage (reuse what Trends uses).
- Empty/insufficient-data states' copy (follow existing "—" / "Keine Daten" patterns).
- Order of plan steps; start with the skin-temperature probe.
