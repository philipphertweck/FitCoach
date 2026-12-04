# Wellness Detail View + AI Trends Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every Home wellness tile opens a detail view (chart with personal normal range, average, trend, cached AI note per period); three new tiles (resting HR, respiration, SpO2); Garmin history import widened to 2 years with a one-time backfill.

**Architecture:** API computes all numbers (normal range, trend, weekly averages) in a new service `services/wellness-stats.ts`; routes stay thin. AI notes follow the daily-recap pattern (input hash without `lang`, GET with `stale`, upsert on POST), non-streaming. Frontend adds one `WellnessDetail` component (Radix Dialog styled as bottom sheet below `sm`, centered dialog above, like the coach page's sheet) driven by TanStack Query.

**Tech Stack:** Fastify 5 + fastify-type-provider-zod 7, Zod 4, Drizzle (Postgres), Vitest; Next.js 15, React 19, TanStack Query 5, Recharts 2, Radix Dialog, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-04-wellness-detail-design.md`

## Global Constraints

- Periods `7d | 30d | 90d | 1y` = 7 / 30 / 90 / 365 days; 1 year is the maximum window in the UI.
- History import: activities **and** wellness, **730 days** back, on connect and as a one-time backfill (`garmin_sync.history_backfilled_at IS NULL`).
- Normal range: mean ± 1 SD (population) over the 60 calendar days ending at `date`, needs **≥ 14** values, else `null`.
- Trend: least-squares slope × span of the period; `rising`/`falling` only if |change| > **0.5 SD**, else `stable`.
- Claude input for 90d / 1y is **weekly averages**; 7d / 30d send daily values. Never send `rawData` or any field besides: metric name, unit, series, normal range, trend, today's value.
- Note cache: `UNIQUE(userId, metric, period)`, hash excludes `lang`; no Claude call unless a detail view is opened.
- Model for notes: `claude-haiku-4-5-20251001` (the small model already used in `routes/ai.ts`).
- No extra Garmin calls on the normal incremental sync.
- Migrations only via `schema.ts` + `pnpm --filter api db:generate`.
- Every new route: JWT `preHandler` (`authMiddleware`) and Zod for every query/body param.
- All UI strings in `de` and `en`; numbers via `toLocaleString(locale)`.
- Merge gate: green CI and no Sonar regression (CLAUDE.md).

## Review Focus

1. **Metric without any data** (SpO2 disabled on the watch, fresh account): history returns `points: []`, `normal/average/trend: null`; UI shows the empty state and never POSTs a note. → Task 4 test "empty series", Task 6 test "POST with no data → 422", Task 8 E2E "no data, no POST".
2. **Gaps in the series** (watch not worn for days): trend uses real day offsets, not array indexes. → Task 3 test "gaps".
3. **No Claude key**: GET note returns `hasKey: false`; UI shows a hint, no POST. → Task 8 E2E "no key".
4. **Backfill fails midway (429)**: `historyBackfilledAt` stays `null`, run retried later, `importedAt` untouched. → Task 2 test.
5. **Today's value missing** for a new tile: tile shows "—", no deviation caption. → Task 7 E2E.

---

## File Structure

| File | Responsibility |
|---|---|
| `packages/shared/src/index.ts` | `WellnessMetricSchema`, `WellnessPeriodSchema`, `PERIOD_DAYS` (shared by API + frontend) |
| `apps/api/src/db/schema.ts` | new columns + `wellnessNotes` table |
| `apps/api/src/services/garmin/mappers.ts` | map `averageRespirationValue`, `averageSpO2Value` |
| `apps/api/src/services/garmin/sync.ts` | 730-day windows, backfill trigger |
| `apps/api/src/services/wellness-stats.ts` (new) | metric→column, normal range, trend, weekly averages, `loadHistory` |
| `apps/api/src/routes/wellness.ts` | `GET /wellness/history`, `normals` on `GET /wellness` |
| `apps/api/src/services/wellness-note.ts` (new) | note input, hash, load/upsert, generate |
| `apps/api/src/prompts/wellness-note.ts` (new) | prompt text |
| `apps/api/src/routes/ai.ts` | `GET/POST /ai/wellness-note` |
| `apps/frontend/src/components/summary/recovery-tiles.tsx` | 8 tiles as buttons, deviation captions |
| `apps/frontend/src/components/summary/wellness-detail.tsx` (new) | sheet/dialog, period switch, chart, stats, note |
| `apps/frontend/src/lib/i18n/{en,de}.ts` | `detail` strings + new tile labels |
| `apps/frontend/src/app/globals.css`, `tailwind.config.ts`, `components/ui/card.tsx` | colors `rhr`, `respiration`, `spo2` |
| `README.md` | features, Garmin import window, privacy sentence, API ref, data model |

---

### Task 1: Skin-temperature probe (decision gate)

**Files:** Modify `apps/api/scripts/garmin-probe.ts` only if a new endpoint is tried; otherwise none.

- [ ] **Step 1: Run the probe (prints shapes only, never values)**

Run: `pnpm --filter api garmin:probe 2>&1 | grep -i -n "skin\|temp"`
Expected: either no output, or key names such as `avgSkinTempDeviationC`.

- [ ] **Step 2: Decide and record**

No match → append to the spec's Goals bullet: "Probe 2026-12-04: no skin-temperature field in the Personal API responses FitCoach fetches → dropped." Skin temperature appears nowhere else in this plan.
Match inside the sleep payload → add `skinTempDelta: real("skin_temp_delta")` in Task 2 next to `respirationAvg`, mapped the same way, and metric `skinTemp` (unit `°C`, one decimal) everywhere `respiration` appears in Tasks 3–8. Match only in a different endpoint → do **not** add a call (anti-goal: no extra Garmin calls); record it in the spec as dropped.

- [ ] **Step 3: Commit**

```bash
git add docs/superpowers/specs/2026-12-04-wellness-detail-design.md
git commit -m "docs: record skin temperature probe result"
```

---

### Task 2: Data model, mapper, 2-year import + backfill

**Files:**
- Modify: `packages/shared/src/index.ts`, `apps/api/src/db/schema.ts`, `apps/api/src/services/garmin/mappers.ts`, `apps/api/src/services/garmin/sync.ts`, `apps/api/src/services/garmin/__fixtures__/sleep.json`
- Generated: `apps/api/drizzle/*.sql` via `pnpm --filter api db:generate`
- Test: `apps/api/src/services/garmin/mappers.test.ts`, `apps/api/src/services/garmin/sync.test.ts`, `packages/shared` existing test file

**Interfaces:**
- Produces (shared):
  - `WellnessMetricSchema = z.enum(["sleep","hrv","battery","stress","rhr","respiration","spo2","calories"])`, `type WellnessMetric`
  - `WellnessPeriodSchema = z.enum(["7d","30d","90d","1y"])`, `type WellnessPeriod`
  - `PERIOD_DAYS: Record<WellnessPeriod, number> = { "7d": 7, "30d": 30, "90d": 90, "1y": 365 }`
- Produces (schema):
  - `dailyWellness.respirationAvg: real("respiration_avg")`, `dailyWellness.spo2Avg: integer("spo2_avg")`
  - `garminSync.historyBackfilledAt: timestamp("history_backfilled_at")`
  - `wellnessNotes` table: `id uuid pk`, `userId` (fk users, cascade), `metric text`, `period text`, `inputHash text`, `content text`, `tokensUsed integer`, `generatedAt timestamp default now` — `unique().on(userId, metric, period)`; type `WellnessNote`
- Produces (sync): `HISTORY_DAYS = 730` (exported from `sync.ts`)

- [ ] **Step 1: Write the failing tests**

`mappers.test.ts` — add `averageRespirationValue: 14.2, averageSpO2Value: 95` to the sleep fixture element first, then:
```ts
it("maps sleep respiration and SpO2 averages", () => {
  const row = mapWellnessDay(DATE, { sleep: sleepFixture })
  expect(row.respirationAvg).toBe(14.2)
  expect(row.spo2Avg).toBe(95)
})
it("respiration/SpO2 are null when the sleep payload lacks them", () => {
  const row = mapWellnessDay(DATE, { sleep: { sleepTimeSeconds: 100 } })
  expect(row.respirationAvg).toBeNull()
  expect(row.spo2Avg).toBeNull()
})
```
`sync.test.ts` — replace the test "initial: 365 days activities, 90 days wellness" with:
```ts
it("initial: 730 days of activities and wellness", () => {
  const w = syncWindows(now, null)
  expect(w.activitiesFrom.getTime()).toBe(now.getTime() - 730 * DAY)
  expect(w.wellnessFrom).toBe(ymd(now.getTime() - 730 * DAY))
})
```
and add (using the file's existing db/client mocks):
- "initial import sets importedAt and historyBackfilledAt" — the final `setSync` call contains both keys with `now`.
- "existing account without historyBackfilledAt: syncIfDue returns importing and runs the 2-year import in the background" — row `{ importedAt: <date>, historyBackfilledAt: null, lastSyncedAt: 20 min ago }`; expect status `importing` and the activity search called with `startDate` = 730 days ago.
- "429 during backfill leaves historyBackfilledAt null and importedAt unchanged" — client throws `GarminError("rate_limited")` on the wellness call; no `setSync` call contains `historyBackfilledAt` or `importedAt`.
- "connectGarmin: renewal before the backfill ran starts the full import" — prev `{ importedAt: <date>, historyBackfilledAt: null }` → background run with `initial: true`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm --filter api test -- mappers sync`
Expected: FAIL (`respirationAvg` undefined, window 365 ≠ 730, missing `historyBackfilledAt`).

- [ ] **Step 3: Implement**

- Shared schemas as in Interfaces; schema columns/table as in Interfaces; then `pnpm --filter api db:generate` (never hand-write SQL).
- `SleepIn`: add `averageRespirationValue: num, averageSpO2Value: num`; output `respirationAvg: sleep?.averageRespirationValue ?? null` (no rounding), `spo2Avg: int(sleep?.averageSpO2Value)`.
- `syncWindows(now, null)`: both windows `now - HISTORY_DAYS`.
- `runGarminSync` with `initial`: success sets `importedAt: now, historyBackfilledAt: now`.
- `connectGarmin`: `initial = !prev?.importedAt || !prev?.historyBackfilledAt` (select both columns).
- `syncIfDue`: the existing `row.importedAt === null` branch becomes `row.importedAt === null || row.historyBackfilledAt === null` (status `importing`, background `initial: true`); update its comment to mention the one-time 2-year backfill.

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm --filter api test && pnpm --filter shared test && pnpm --filter api tsc --noEmit`
Expected: PASS, no type errors.

- [ ] **Step 5: Commit**

```bash
git add packages/shared apps/api/src apps/api/drizzle
git commit -m "feat(api): respiration/SpO2 columns, wellness notes table, 2-year Garmin import with backfill"
```

---

### Task 3: Stats math

**Files:**
- Create: `apps/api/src/services/wellness-stats.ts`
- Test: `apps/api/src/services/wellness-stats.test.ts`

**Interfaces:**
- Produces:
  - `type Point = { date: string; value: number }`
  - `type Normal = { low: number; high: number; mean: number; sd: number }`
  - `type Trend = "rising" | "falling" | "stable"`
  - `normalRange(values: number[]): Normal | null`
  - `trend(points: Point[], sd: number | null): Trend | null`
  - `weeklyAverages(points: Point[]): Point[]` — one point per ISO week (Monday `date`), mean value
  - `metricValue(metric: WellnessMetric, row: DailyWellness, sleepUnit: "score" | "h"): number | null`

- [ ] **Step 1: Write the failing tests**

```ts
describe("normalRange", () => {
  it("null below 14 values", () => expect(normalRange(Array(13).fill(50))).toBeNull())
  it("mean ± population SD", () => {
    const n = normalRange([...Array(7).fill(40), ...Array(7).fill(50)])
    expect(n).toEqual({ mean: 45, sd: 5, low: 40, high: 50 })
  })
})
describe("trend", () => {
  const pts = (vals: number[], step = 1) =>
    vals.map((value, i) => ({ date: addDays("2026-01-01", i * step), value }))
  it("flat series is stable", () => expect(trend(pts([50, 50, 50, 50]), 2)).toBe("stable"))
  it("change > 0.5 SD is rising", () => expect(trend(pts([44, 45, 46, 47]), 2)).toBe("rising"))
  it("change ≤ 0.5 SD is stable", () => expect(trend(pts([50, 50.2, 50.4, 50.6]), 2)).toBe("stable"))
  it("falling", () => expect(trend(pts([60, 55, 50]), 2)).toBe("falling"))
  it("gaps: uses day offsets, not indexes", () =>
    // days 0/10/20: slope 0.3/day × 20 days = 6 > 0.5 × 5 (an index-based slope would also say rising, so assert the slope helper too if one is exported)
    expect(trend(pts([50, 53, 56], 10), 5)).toBe("rising"))
  it("fewer than 3 points → null", () => expect(trend(pts([1, 2]), 1)).toBeNull())
  it("sd 0 or null with a non-flat series uses the series SD", () =>
    expect(trend(pts([40, 50, 60]), null)).toBe("rising"))
})
describe("weeklyAverages", () => {
  it("averages per Monday-week", () =>
    expect(weeklyAverages([
      { date: "2026-11-30", value: 10 }, { date: "2026-12-02", value: 20 }, // Mon, Wed
      { date: "2026-12-07", value: 30 },                                     // next Mon
    ])).toEqual([{ date: "2026-11-30", value: 15 }, { date: "2026-12-07", value: 30 }]))
})
describe("metricValue", () => {
  it("sleep: score, or hours when sleepUnit is h", () => { /* sleepScore 80 → 80; sleepSeconds 27000 with "h" → 7.5 */ })
  it("maps every metric to its column", () => { /* hrv→hrvLastNight, battery→bodyBatteryAtWake, stress→stressAvg, rhr→restingHeartRate, respiration→respirationAvg, spo2→spo2Avg, calories→caloriesTotal */ })
})
```
(`addDays` is a 2-line test helper.)

- [ ] **Step 2: Run to verify failure**

Run: `pnpm --filter api test -- wellness-stats` → FAIL (module not found).

- [ ] **Step 3: Implement** the four pure functions. Trend: x = days since first point (`Date.parse` diff / 86_400_000), least-squares slope, `change = slope × (lastX − firstX)`; reference SD = `sd` if > 0 else population SD of the series values; `stable` when reference SD is 0.

- [ ] **Step 4: Run to verify pass** — `pnpm --filter api test -- wellness-stats` → PASS.

- [ ] **Step 5: Commit** — `git commit -m "feat(api): wellness normal range, trend and weekly averages"`

---

### Task 4: History route + normals on /wellness

**Files:**
- Modify: `apps/api/src/services/wellness-stats.ts`, `apps/api/src/routes/wellness.ts`
- Test: `apps/api/src/routes/wellness.test.ts`, `apps/api/src/services/wellness-stats.test.ts`

**Interfaces:**
- Consumes: Task 3 functions; `loadWellness(db, userId, date, days)` from `services/wellness.ts`.
- Produces:
  - `type History = { metric: WellnessMetric; period: WellnessPeriod; unit: string; points: Point[]; today: number | null; normal: { low: number; high: number } | null; average: number | null; trend: Trend | null }`
  - `loadHistory(db: DB, userId: string, metric: WellnessMetric, period: WellnessPeriod, date: string): Promise<History & { sd: number | null }>` — one `loadWellness` call for `max(PERIOD_DAYS[period], 60)` days; normal from the last 60 days; `unit` per metric: sleep `"score"` or `"h"` (h only when no row in the window has a `sleepScore`), hrv `ms`, battery `/100`, stress `""`, rhr `bpm`, respiration `/min`, spo2 `%`, calories `kcal`.
  - `computeNormals(rows: DailyWellness[]): Record<WellnessMetric, { low: number; high: number } | null>`
  - `GET /wellness/history?metric=&period=&date=` → `History` (no `sd`)
  - `GET /wellness?date=` response gains `normals` (from one extra 60-day `loadWellness`).

- [ ] **Step 1: Write the failing tests** (route tests use the existing db mock in `wellness.test.ts`)

- "history: 400 on unknown metric / period / bad date" (three `inject` calls → 400).
- "history: empty series → points [], today/normal/average/trend null".
- "history: returns points only inside the period, normal from 60 days" — mock 60 rows with `restingHeartRate` 40/50 alternating; `period=7d` → `points.length === 7`, `normal` `{ low: 40, high: 50 }`.
- "history: runs the auth preHandler" — make the existing `authMiddleware` mock a `vi.fn` and assert it was called for `/wellness/history`.
- "GET /wellness includes normals for every metric".

- [ ] **Step 2:** `pnpm --filter api test -- wellness` → FAIL.
- [ ] **Step 3:** Implement `loadHistory`, `computeNormals` in the service; the route only parses with `z.object({ metric: WellnessMetricSchema, period: WellnessPeriodSchema, date: z.iso.date() })` and calls the service.
- [ ] **Step 4:** `pnpm --filter api test && pnpm --filter api tsc --noEmit` → PASS.
- [ ] **Step 5:** `git commit -m "feat(api): wellness history endpoint and normal ranges"`

---

### Task 5: Wellness note service + prompt

**Files:**
- Create: `apps/api/src/services/wellness-note.ts`, `apps/api/src/prompts/wellness-note.ts`
- Test: `apps/api/src/services/wellness-note.test.ts`

**Interfaces:**
- Consumes: `History` + `loadHistory` (Task 4), `weeklyAverages` (Task 3), `SYSTEM_PROMPT`, `withLanguage`.
- Produces:
  - `type NoteInput = { metric: WellnessMetric; period: WellnessPeriod; unit: string; series: Point[]; normal: {low,high} | null; trend: Trend | null; today: number | null }`
  - `noteInput(h: History): NoteInput` — `series` = `weeklyAverages(h.points)` for `90d`/`1y`, else `h.points`
  - `computeNoteHash(input: NoteInput): string` — sha256 of `JSON.stringify(input)`; `lang` is not a parameter
  - `getStoredNote(db, userId, metric, period): Promise<WellnessNote | undefined>`
  - `upsertNote(db, { userId, metric, period, inputHash, content, tokensUsed }): Promise<WellnessNote>`
  - `generateWellnessNote(anthropic: Anthropic, input: NoteInput, lang: Lang, userId: string): Promise<{ content: string; tokensUsed: number }>` — model `claude-haiku-4-5-20251001`, `max_tokens: 300`, `system: withLanguage(SYSTEM_PROMPT, lang)`, `posthogDistinctId: userId`
  - `buildWellnessNotePrompt(input: NoteInput): string` — asks for 2–3 sentences: where today sits vs. the normal range, where the period is heading, one practical hint; plain text, no headings.

- [ ] **Step 1: Write the failing tests**
```ts
it("hash changes when a series value changes", () => { /* bump one value → different hash */ })
it("90d and 1y send weekly averages, 7d/30d daily points", () => { /* noteInput(...).series.length */ })
it("prompt contains only the NoteInput fields", () => {
  const p = buildWellnessNotePrompt(input)
  expect(p).toContain("bpm"); expect(p).not.toContain("rawData"); expect(p).not.toContain("userId")
})
it("generateWellnessNote uses haiku, the language system prompt and returns text + tokens", async () => {
  // fake anthropic.messages.create records args, returns { content: [{type:"text",text:"Ok."}], usage:{input_tokens:10,output_tokens:5} }
  expect(args.model).toBe("claude-haiku-4-5-20251001")
  expect(args.system).toBe(withLanguage(SYSTEM_PROMPT, "de"))
  expect(res).toEqual({ content: "Ok.", tokensUsed: 15 })
})
```
- [ ] **Step 2:** `pnpm --filter api test -- wellness-note` → FAIL.
- [ ] **Step 3:** Implement as in Interfaces.
- [ ] **Step 4:** → PASS.
- [ ] **Step 5:** `git commit -m "feat(api): wellness note service with language-independent cache hash"`

---

### Task 6: Wellness note routes

**Files:**
- Modify: `apps/api/src/routes/ai.ts`
- Test: `apps/api/src/routes/ai.test.ts`

**Interfaces:**
- Consumes: Task 4 `loadHistory`, Task 5 service functions, `hasAnthropicKey`, `requireAnthropicClient`.
- Produces:
  - `GET /ai/wellness-note?metric=&period=&date=` → `{ hasKey: boolean; note: { content: string; generatedAt: string; stale: boolean } | null }`
  - `POST /ai/wellness-note` body `{ metric, period, date, lang = "en" }` → `{ note: { content, generatedAt, stale: false } }`; `422 { error: "No data" }` when the history has no points. Both under the file's existing `preHandler` hook.

- [ ] **Step 1: Write the failing tests** (extend the existing mocks in `ai.test.ts`)
- "GET wellness-note: no stored note → note null, hasKey from the key check"
- "GET wellness-note: stored note with a different hash → stale true"
- "POST wellness-note: empty history → 422 and no Claude call" (`h.create` not called)
- "POST wellness-note: generates, upserts with the computed hash, returns stale false"
- "POST wellness-note: 400 on unknown metric"
- "note generated with lang de is not stale on a GET (hash ignores lang)" — POST with `lang: "de"`, then GET → `stale: false`

- [ ] **Step 2:** `pnpm --filter api test -- ai` → FAIL.
- [ ] **Step 3:** Implement both handlers as orchestration only (load history → input → hash → stored/generate → upsert), mirroring the `/ai/recommendation` GET/POST pair. Log `{ userId, metric, period }` only.
- [ ] **Step 4:** `pnpm --filter api test && pnpm --filter api tsc --noEmit` → PASS.
- [ ] **Step 5:** `git commit -m "feat(api): wellness note endpoints"`

---

### Task 7: Home tiles (8 tiles, buttons, deviation captions)

**Files:**
- Modify: `apps/frontend/src/components/summary/recovery-tiles.tsx`, `apps/frontend/src/lib/i18n/en.ts`, `de.ts`, `apps/frontend/src/app/globals.css`, `apps/frontend/tailwind.config.ts`, `apps/frontend/src/components/ui/card.tsx`
- Test: `apps/frontend/e2e/summary.spec.ts`, `apps/frontend/e2e/layout-widths.spec.ts`

**Interfaces:**
- Consumes: `GET /wellness` now returns `normals` (Task 4); `WellnessDay` gains `restingHeartRate`, `respirationAvg`, `spo2Avg`, `bodyBatteryAtWake`.
- Produces: `RecoveryTiles` prop `onOpen: (metric: WellnessMetric) => void`; each tile renders as `<button data-testid="tile-<id>" aria-label="<label>: <value>">` with ids `sleep, hrv, battery, stress, rhr, respiration, spo2, calories`.
- Colors (light / dark HSL): `rhr` `350 89% 60%` / `350 89% 66%`, `respiration` `211 100% 52%` / `211 100% 62%`, `spo2` `199 92% 66%` / `199 92% 70%`.
- Strings: `home.restingHr` "Resting HR"/"Ruhepuls", `home.respiration` "Respiration"/"Atmung", `home.spo2` "SpO2", `home.duringSleep` "During sleep"/"Im Schlaf", `home.inNormal` "normal", `home.aboveNormal(n)` "↑ {n} above your normal"/"↑ {n} über deinem Normalbereich", `home.belowNormal(n)` "↓ {n} below your normal"/"↓ {n} unter deinem Normalbereich".

- [ ] **Step 1: Update/write the E2E tests**
- Extend `WELLNESS_DAY` with `restingHeartRate: 51, respirationAvg: 14.2, spo2Avg: 95, bodyBatteryAtWake: 74` and the mock with `normals: { rhr: { low: 45, high: 48 }, respiration: { low: 13, high: 15 }, spo2: null, ... }`.
- Rename "desktop: five recovery tiles" → "desktop: eight recovery tiles in two rows of four": tops of sleep/hrv/battery/stress equal; rhr/respiration/spo2/calories equal and lower.
- New: "new tiles show deviation from normal" — `tile-rhr` contains "51" and "↑ 3 above your normal"; `tile-respiration` contains "14.2" and "During sleep · normal"; `tile-spo2` contains "95" and "During sleep" (normal null → no deviation text).
- New: "missing today's value shows a dash, no deviation" — `restingHeartRate: null` → `tile-rhr` contains "—", not "above".
- New: "tiles are keyboard-reachable buttons" — `getByRole("button", { name: /Resting HR/ })` visible.
- Adjust `layout-widths.spec.ts` only if the calorie-tile check breaks because calories no longer spans two columns.

- [ ] **Step 2:** `pnpm --filter frontend test:e2e -- summary layout-widths` → FAIL.
- [ ] **Step 3:** Implement: grid `grid-cols-2 lg:grid-cols-4` (skeleton: 8 cards), calories without `col-span-2`, `Tile` renders a `<button type="button">` wrapping the card content calling `onOpen(id)`; caption helper `deviation(value, normal)` returns `aboveNormal(round(value − high))`, `belowNormal(round(low − value))` or `inNormal`; respiration shown with one decimal via `toLocaleString(locale, { maximumFractionDigits: 1 })`. The Home page passes a state setter as `onOpen` (detail itself comes in Task 8; until then the setter is unused state).
- [ ] **Step 4:** `pnpm --filter frontend test:e2e -- summary layout-widths && pnpm lint` → PASS.
- [ ] **Step 5:** `git commit -m "feat(frontend): resting HR, respiration and SpO2 tiles with normal-range captions"`

---

### Task 8: Detail view

**Files:**
- Create: `apps/frontend/src/components/summary/wellness-detail.tsx`
- Modify: `apps/frontend/src/app/(app)/page.tsx`, `apps/frontend/src/lib/i18n/en.ts`, `de.ts`
- Test: `apps/frontend/e2e/summary.spec.ts`, `apps/frontend/e2e/language.spec.ts`

**Interfaces:**
- Consumes: `GET /wellness/history` (Task 4), `GET/POST /ai/wellness-note` (Task 6), `Segmented` (`components/ui/segmented.tsx`), Radix `Dialog` (pattern from `app/(app)/coach/page.tsx`), Recharts.
- Produces: `WellnessDetail({ metric, date, onClose }: { metric: WellnessMetric | null; date: string; onClose: () => void })`. Open when `metric !== null`; `data-testid="wellness-detail"`.
- Queries: `["wellness-history", metric, period, date]`; `["wellness-note", metric, period, date]` (GET); generation = a third `useQuery` `["wellness-note-gen", metric, period, date]` with `queryFn` POST, `enabled` only when `hasKey && points.length > 0 && (note == null || note.stale)`, `staleTime: Infinity`, `retry: false`; on success it writes the result into the GET query's cache. No `useEffect` fetch.
- Layout (variant A): header (label, today's value + unit), period switch (`7 T/30 T/90 T/1 J` · `7 D/30 D/90 D/1 Y`), `LineChart` with `ReferenceArea y1=low y2=high` (metric color, 10 % opacity) and dots off, three stats (`detail.average(n)` "Ø {n} days"/"Ø {n} Tage", `detail.normal` "your normal"/"dein Normal", trend `detail.rising/falling/stable` "↑ rising"/"↑ steigend", "↓ falling"/"↓ fallend", "→ stable"/"→ stabil"), then the note card labeled `detail.coach(period)` "Coach · {period}".
- Sheet vs dialog: `Dialog.Content` classes `fixed inset-x-0 bottom-0 rounded-t-2xl … sm:inset-auto sm:left-1/2 sm:top-1/2 sm:w-[560px] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl`; `Dialog.Title` = metric label; close button with `aria-label` `detail.close`.
- States: no points → `detail.noData` "No data for this period yet"/"Noch keine Daten für diesen Zeitraum" and no note card; normal null → "—" in the normal stat; no key → reuse the existing no-Claude-key hint string used by the recap tile; generating → skeleton lines.

- [ ] **Step 1: Write the E2E tests** (`summary.spec.ts`, new `describe("Wellness detail")`; mock history/note with `mockGet`/`mockPost`)
- "desktop: tile opens a centered dialog with chart, stats and note" — viewport 1280; click `tile-rhr`; `wellness-detail` visible; its box is horizontally centered (|center − 640| < 2); contains "Ø 30 days", "45–48", "↑ rising", note text from the GET mock.
- "phone: tile opens a bottom sheet" — viewport 390; sheet bottom edge = viewport height (±1).
- "period switch requests the new period" — `waitForRequest(/wellness\/history\?.*period=90d/)` after clicking "90 D".
- "stale note triggers one generation" — GET note `{hasKey:true, note:{…, stale:true}}`; expect exactly one POST `/ai/wellness-note` with body `period: "30d"` and the POST's content shown.
- "no data, no POST" — history `points: []`; text "No data for this period yet"; zero POST requests to `/ai/wellness-note`.
- "no key: hint, no POST" — GET note `{hasKey:false, note:null}`.
- "Escape closes the detail".
- `language.spec.ts`: "German detail view" — lang cookie `de`, open `tile-respiration`; expect "dein Normal", "30 T", "→ stabil", value "14,2"; expect no "your normal".

- [ ] **Step 2:** `pnpm --filter frontend test:e2e -- summary language` → FAIL.
- [ ] **Step 3:** Implement `WellnessDetail` and wire it into the Home page (`metric` state from Task 7's `onOpen`, `date` = the page's existing local date).
- [ ] **Step 4:** `pnpm test:e2e && pnpm lint` → PASS (full suite: Home changed).
- [ ] **Step 5:** `git commit -m "feat(frontend): wellness detail sheet with normal range, trend and AI note"`

---

### Task 9: README + final verification

**Files:** Modify `README.md`.

- [ ] **Step 1: Update README**
- Features: add "**Wellness details** — tap any recovery tile for a 7-day to 1-year chart with your personal normal range, trend and a short AI note".
- Garmin import line → "The first import pulls **up to 2 years of activities and recovery data**. Accounts connected before this version get the same 2-year backfill once."
- Data privacy, Claude bullet, append: "Opening a wellness detail view sends that one metric's series (up to a year, as weekly averages) with its normal range and trend."
- API reference rows: `GET /wellness/history` "Series, normal range, average and trend — `metric`, `period`, `date`"; `GET /ai/wellness-note` "Stored wellness note — `{ hasKey, note }`"; `POST /ai/wellness-note` "Generate wellness note — body `{ metric, period, date, lang }`". `GET /wellness` description adds `normals`.
- Data model: `dailyWellness` add "respiration, SpO2"; `garminSync` add `historyBackfilledAt`; new row `wellnessNotes userId, metric, period, inputHash, content, tokensUsed, generatedAt UNIQUE(userId, metric, period)`.

- [ ] **Step 2: Full verification**

Run: `pnpm lint && pnpm test && pnpm --filter api tsc --noEmit && pnpm test:e2e`
Expected: all green.

- [ ] **Step 3: Commit**

```bash
git add README.md
git commit -m "docs: wellness detail view, 2-year import, new privacy flow"
```
