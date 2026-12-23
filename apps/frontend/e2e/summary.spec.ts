import { type Page, expect as pwExpect } from "@playwright/test"
import { API_BASE, MOCK_ACTIVITY, expect, mockGet, mockStream, test } from "./fixtures"

const STATS_FRESH = { atl: 38, ctl: 52, tsb: 14 }
const STATS_FATIGUED = { atl: 83, ctl: 55, tsb: -28 }
const STATS_MODERATE = { atl: 50, ctl: 55, tsb: -5 }

// Same computation as localDate() in lib/utils.ts
const localDate = () => {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

const recap = (content: string, stale = false) => ({
  hasKey: true,
  recap: { content, stale, generatedAt: new Date().toISOString() },
})

function trackPosts(page: Page) {
  const posts: string[] = []
  page.on("request", (r) => {
    if (r.method() === "POST" && r.url().includes("/ai/recommendation"))
      posts.push(r.postData() ?? "")
  })
  return posts
}

const STATUS_OK: Record<string, unknown> = {
  connected: true,
  status: "idle",
  lastSyncedAt: new Date().toISOString(),
  lastError: null,
  keyExpiresAt: null,
}
const WELLNESS_DAY = {
  date: localDate(),
  sleepScore: 82,
  sleepSeconds: 26640,
  deepSleepSeconds: 5400,
  remSleepSeconds: 6000,
  lightSleepSeconds: 13200,
  awakeSeconds: 2040,
  hrvLastNight: 58,
  hrvWeeklyAvg: 54,
  hrvStatus: "BALANCED",
  bodyBatteryCharged: 62,
  bodyBatteryCurrent: 78,
  stressAvg: 24,
  caloriesTotal: 2430,
  caloriesActive: 680,
  caloriesResting: 1750,
  restingHeartRate: 51,
  respirationAvg: 14.2,
  spo2Avg: 95,
  bodyBatteryAtWake: 74,
}
const NORMALS = {
  sleep: null,
  hrv: null,
  battery: null,
  stress: null,
  rhr: { low: 45, high: 48 },
  respiration: { low: 13, high: 15 },
  spo2: null,
  calories: null,
}

async function mockGarmin(
  page: Page,
  { status = STATUS_OK, wellness = { today: null, days: [] } as unknown, syncStatus = 200 } = {}
) {
  await mockGet(page, /\/garmin\/status/, status)
  await mockGet(page, /\/wellness\?/, wellness)
  await page.route(`${API_BASE}/garmin/sync`, (route) =>
    route.fulfill({ status: syncStatus, json: status })
  )
}

test.describe("Summary", () => {
  test.beforeEach(async ({ authedPage }) => {
    await mockGarmin(authedPage)
    await mockGet(authedPage, "/activities/stats", STATS_MODERATE)
    await mockGet(authedPage, "/activities?limit=5", { items: [], total: 0 })
    await mockGet(authedPage, /\/ai\/recommendation\?date=/, recap("Cached."))
  })

  test("shows ATL, CTL and TSB values with labels", async ({ authedPage }) => {
    await mockGet(authedPage, "/activities/stats", STATS_FRESH)
    await authedPage.goto("/")
    await expect(authedPage.getByText("Fatigue")).toBeVisible()
    await expect(authedPage.getByText("Fitness")).toBeVisible()
    await expect(authedPage.getByText("Form")).toBeVisible()
    await expect(authedPage.getByText("38", { exact: true })).toBeVisible()
    await expect(authedPage.getByText("52", { exact: true })).toBeVisible()
    await expect(authedPage.getByText("14", { exact: true })).toBeVisible()
  })

  test.describe("German", () => {
    test.use({ locale: "de-DE" })

    test("formats ATL, CTL and TSB with a decimal comma", async ({ authedPage }) => {
      await mockGet(authedPage, "/activities/stats", { atl: 45.3, ctl: 52.1, tsb: 6.8 })
      await authedPage.goto("/")
      await expect(authedPage.getByText("45,3", { exact: true })).toBeVisible()
      await expect(authedPage.getByText("52,1", { exact: true })).toBeVisible()
      await expect(authedPage.getByText("6,8", { exact: true })).toBeVisible()
    })
  })

  for (const [stats, label] of [
    [STATS_FRESH, "Fresh"],
    [STATS_FATIGUED, "Fatigued"],
    [STATS_MODERATE, "Balanced"],
  ] as const) {
    test(`TSB ${stats.tsb} shows ${label}`, async ({ authedPage }) => {
      await mockGet(authedPage, "/activities/stats", stats)
      await authedPage.goto("/")
      await expect(
        authedPage.getByTestId("load-col").getByText(label, { exact: true })
      ).toBeVisible()
    })
  }

  test.describe("Coach recap", () => {
    test("fresh recap renders without POST", async ({ authedPage }) => {
      const posts = trackPosts(authedPage)
      await mockGet(authedPage, /\/ai\/recommendation\?date=/, recap("Rest day today."))
      await authedPage.goto("/")
      await expect(authedPage.getByText("Rest day today.")).toBeVisible()
      await authedPage.waitForTimeout(300)
      pwExpect(posts).toHaveLength(0)
    })

    test("missing recap streams once even after the post-DONE refetch", async ({ authedPage }) => {
      const posts = trackPosts(authedPage)
      let gets = 0
      await authedPage.route(/\/ai\/recommendation\?date=/, (route) => {
        gets++
        route.fulfill({ json: { hasKey: true, recap: null } })
      })
      await mockStream(authedPage, "/ai/recommendation", ["Easy ", "ride"])
      await authedPage.goto("/")
      await expect(authedPage.getByText("Easy ride")).toBeVisible()
      await pwExpect.poll(() => gets).toBeGreaterThanOrEqual(2)
      await authedPage.waitForTimeout(300)
      pwExpect(posts).toHaveLength(1)
      pwExpect(JSON.parse(posts[0])).toEqual({ date: localDate(), lang: "en" })
    })

    test("switching to Deutsch with a stored recap sends no recap POST", async ({
      authedPage: page,
    }) => {
      const posts = trackPosts(page)
      await mockGet(page, "/settings/apikey", { providers: [] })
      await mockGet(page, "/settings/profile", {
        sex: null,
        weightKg: null,
        heightCm: null,
        maxHeartRate: null,
        ftpWatts: null,
      })
      await page.goto("/settings")
      await page
        .getByRole("radiogroup", { name: "Language" })
        .getByRole("radio", { name: "Deutsch" })
        .click()
      await expect(page.getByRole("heading", { name: "Einstellungen" })).toBeVisible()
      await page.getByRole("link", { name: "Übersicht" }).first().click()
      await expect(page.getByRole("heading", { name: "Übersicht" })).toBeVisible()
      await expect(page.getByText("Cached.")).toBeVisible()
      await page.waitForLoadState("networkidle")
      pwExpect(posts).toHaveLength(0)
    })

    test("refresh button sends exactly one POST", async ({ authedPage }) => {
      const posts = trackPosts(authedPage)
      await mockStream(authedPage, "/ai/recommendation", ["Fresh take"])
      await authedPage.goto("/")
      await expect(authedPage.getByText("Cached.")).toBeVisible()
      await authedPage.getByRole("button", { name: "Refresh recap" }).click()
      await expect(authedPage.getByText("Fresh take")).toBeVisible()
      pwExpect(posts).toHaveLength(1)
    })

    test("always-stale recap stops after 2 automatic streams", async ({ authedPage }) => {
      const posts = trackPosts(authedPage)
      let gets = 0
      await authedPage.route(/\/ai\/recommendation\?date=/, (route) => {
        gets++
        route.fulfill({
          json: {
            hasKey: true,
            recap: {
              content: "Stored text",
              stale: true,
              generatedAt: `2026-02-01T00:00:${gets}Z`,
            },
          },
        })
      })
      await mockStream(authedPage, "/ai/recommendation", ["Streamed"])
      await authedPage.goto("/")
      await pwExpect.poll(() => gets).toBeGreaterThanOrEqual(3)
      await authedPage.waitForTimeout(1000)
      pwExpect(posts).toHaveLength(2)
      await expect(authedPage.getByText("Stored text")).toBeVisible()
      await expect(authedPage.getByText("Updating…")).toHaveCount(0)
    })

    test("navigating away and back mid-stream still sends one POST", async ({ authedPage }) => {
      const posts = trackPosts(authedPage)
      await mockGet(authedPage, /\/ai\/recommendation\?date=/, { hasKey: true, recap: null })
      await authedPage.route(`${API_BASE}/ai/recommendation`, async (route) => {
        await new Promise((r) => setTimeout(r, 1200))
        route.fulfill({
          status: 200,
          contentType: "text/event-stream",
          body: 'data: {"text":"Done text"}\n\ndata: [DONE]\n\n',
        })
      })
      await authedPage.goto("/")
      await pwExpect.poll(() => posts.length).toBe(1)
      await authedPage
        .getByRole("link", { name: /Activities/i })
        .first()
        .click()
      await authedPage.goBack()
      await authedPage.waitForTimeout(1800)
      pwExpect(posts).toHaveLength(1)
    })

    test("leaving mid-stream and returning after it settled sends no second POST", async ({
      authedPage,
    }) => {
      const posts = trackPosts(authedPage)
      let saved = false // like the real server: GET returns the saved recap once the stream ends
      let gets = 0
      await authedPage.route(/\/ai\/recommendation\?date=/, (route) => {
        gets++
        route.fulfill({
          json: saved ? recap("Saved recap.") : { hasKey: true, recap: null },
        })
      })
      await authedPage.route(`${API_BASE}/ai/recommendation`, async (route) => {
        await new Promise((r) => setTimeout(r, 1000))
        await route.fulfill({
          status: 200,
          contentType: "text/event-stream",
          body: 'data: {"text":"Saved recap."}\n\ndata: [DONE]\n\n',
        })
        saved = true
      })
      await authedPage.goto("/")
      await pwExpect.poll(() => posts.length).toBe(1)
      await authedPage
        .getByRole("link", { name: /Activities/i })
        .first()
        .click()
      await expect(authedPage).toHaveURL(/\/activities$/)
      await pwExpect.poll(() => saved, { timeout: 5000 }).toBe(true)
      await authedPage.waitForTimeout(300) // let the stream promise settle in the page
      const getsBefore = gets
      await authedPage.goBack()
      await expect(authedPage).toHaveURL(/\/$/)
      await pwExpect.poll(() => gets).toBeGreaterThan(getsBefore)
      await expect(authedPage.getByText("Saved recap.")).toBeVisible()
      await authedPage.waitForTimeout(500)
      pwExpect(posts).toHaveLength(1)
    })

    test("stale recap shows old text with Updating then new text", async ({ authedPage }) => {
      await mockGet(authedPage, /\/ai\/recommendation\?date=/, recap("Old advice.", true))
      await authedPage.route(`${API_BASE}/ai/recommendation`, async (route) => {
        await new Promise((r) => setTimeout(r, 800))
        route.fulfill({
          status: 200,
          contentType: "text/event-stream",
          body: 'data: {"text":"New advice."}\n\ndata: [DONE]\n\n',
        })
      })
      await authedPage.goto("/")
      await expect(authedPage.getByText("Old advice.")).toBeVisible()
      await expect(authedPage.getByText("Updating…")).toBeVisible()
      await expect(authedPage.getByText("New advice.")).toBeVisible()
      await expect(authedPage.getByText("Old advice.")).toHaveCount(0)
    })

    test("no API key shows prompt and does not POST", async ({ authedPage }) => {
      const posts = trackPosts(authedPage)
      await mockGet(authedPage, /\/ai\/recommendation\?date=/, { hasKey: false, recap: null })
      await authedPage.goto("/")
      await expect(authedPage.getByText("Add your Claude API key in Settings")).toBeVisible()
      await authedPage.waitForTimeout(300)
      pwExpect(posts).toHaveLength(0)
    })

    test("failed GET shows error with retry and does not POST", async ({ authedPage }) => {
      const posts = trackPosts(authedPage)
      await mockGet(authedPage, /\/ai\/recommendation\?date=/, { error: "boom" }, 500)
      await authedPage.goto("/")
      await expect(authedPage.getByText(/Couldn't load your recap/)).toBeVisible()
      await expect(authedPage.getByRole("button", { name: "Retry" })).toBeVisible()
      pwExpect(posts).toHaveLength(0)
    })

    test("whitespace-only stream shows failure instead of spinner text", async ({ authedPage }) => {
      await mockGet(authedPage, /\/ai\/recommendation\?date=/, { hasKey: true, recap: null })
      await mockStream(authedPage, "/ai/recommendation", ["  \n"])
      await authedPage.goto("/")
      await expect(authedPage.getByText(/Recap generation failed/)).toBeVisible()
      await expect(authedPage.getByText("Writing your recap…")).toHaveCount(0)
    })

    for (const [name, body] of [
      ["error event", 'data: {"text":"Partial"}\n\ndata: {"error":"Recap generation failed"}\n\n'],
      ["end without [DONE]", 'data: {"text":"Partial"}\n\n'],
    ] as const) {
      test(`${name} shows error, hides partial text, offers retry`, async ({ authedPage }) => {
        await mockGet(authedPage, /\/ai\/recommendation\?date=/, { hasKey: true, recap: null })
        await authedPage.route(`${API_BASE}/ai/recommendation`, (route) =>
          route.fulfill({ status: 200, contentType: "text/event-stream", body })
        )
        await authedPage.goto("/")
        await expect(authedPage.getByText(/Recap generation failed/)).toBeVisible()
        await expect(authedPage.getByText("Partial")).toHaveCount(0)
        await expect(authedPage.getByRole("button", { name: "Refresh recap" })).toBeVisible()
      })
    }
  })

  test.describe("Recent activities", () => {
    test("shows empty state when no activities", async ({ authedPage }) => {
      await authedPage.goto("/")
      await expect(authedPage.getByText("No activities yet")).toBeVisible()
    })

    test("row shows name and links to the detail page", async ({ authedPage }) => {
      await mockGet(authedPage, "/activities?limit=5", { items: [MOCK_ACTIVITY], total: 1 })
      await mockGet(authedPage, `/activities/${MOCK_ACTIVITY.id}`, MOCK_ACTIVITY)
      await authedPage.goto("/")
      const row = authedPage.getByRole("link", { name: /Morning Run/ })
      await expect(row).toHaveAttribute("href", `/activities/${MOCK_ACTIVITY.id}`)
      await expect(row.getByText("1h", { exact: true })).toBeVisible()
      await row.click()
      await expect(authedPage).toHaveURL(new RegExp(`/activities/${MOCK_ACTIVITY.id}`))
    })
  })

  test.describe("Recovery & Garmin sync", () => {
    const wellness = { today: WELLNESS_DAY, days: [WELLNESS_DAY], normals: NORMALS }

    test("desktop: eight recovery tiles in two rows of four", async ({ authedPage }) => {
      await authedPage.setViewportSize({ width: 1280, height: 900 })
      await mockGarmin(authedPage, { wellness })
      await authedPage.goto("/")
      const sleep = authedPage.getByTestId("tile-sleep")
      await expect(sleep).toContainText("82")
      await expect(sleep).toContainText("7h24min")
      await expect(authedPage.getByTestId("tile-hrv")).toContainText("58")
      await expect(authedPage.getByTestId("tile-hrv")).toContainText("Balanced")
      await expect(authedPage.getByTestId("tile-battery")).toContainText("+62 charged overnight")
      await expect(authedPage.getByTestId("tile-stress")).toContainText("24")
      await expect(authedPage.getByTestId("tile-calories")).toContainText("2,430")
      await expect(authedPage.getByTestId("tile-calories")).toContainText("Active 680")
      const tops = (ids: string[]) =>
        Promise.all(
          ids.map(async (k) => {
            const b = await authedPage.getByTestId(`tile-${k}`).boundingBox()
            return Math.round(b?.y ?? -1)
          })
        )
      const row1 = await tops(["sleep", "hrv", "battery", "stress"])
      const row2 = await tops(["rhr", "respiration", "spo2", "calories"])
      pwExpect(new Set(row1).size).toBe(1)
      pwExpect(new Set(row2).size).toBe(1)
      pwExpect(row2[0]).toBeGreaterThan(row1[0])
      const main = await authedPage.getByTestId("main-col").boundingBox()
      const load = await authedPage.getByTestId("load-col").boundingBox()
      pwExpect(main && load && main.x + main.width <= load.x + 1).toBe(true)
    })

    test("new tiles show the deviation from the normal range", async ({ authedPage }) => {
      await mockGarmin(authedPage, { wellness })
      await authedPage.goto("/")
      const rhr = authedPage.getByTestId("tile-rhr")
      await expect(rhr).toContainText("51")
      await expect(rhr).toContainText("↑ 3 above your normal")
      const resp = authedPage.getByTestId("tile-respiration")
      await expect(resp).toContainText("14.2")
      await expect(resp).toContainText("During sleep · normal")
      const spo2 = authedPage.getByTestId("tile-spo2")
      await expect(spo2).toContainText("95")
      await expect(spo2).toContainText("During sleep")
      await expect(spo2).not.toContainText("normal")
    })

    test("missing today's value shows a dash and no deviation", async ({ authedPage }) => {
      const today = { ...WELLNESS_DAY, restingHeartRate: null }
      await mockGarmin(authedPage, { wellness: { today, days: [today], normals: NORMALS } })
      await authedPage.goto("/")
      const rhr = authedPage.getByTestId("tile-rhr")
      await expect(rhr).toContainText("—")
      await expect(rhr).not.toContainText("above")
    })

    test("tiles are keyboard-reachable buttons", async ({ authedPage }) => {
      await mockGarmin(authedPage, { wellness })
      await authedPage.goto("/")
      await expect(
        authedPage.getByRole("button", { name: "Resting HR: 51 bpm, ↑ 3 above your normal" })
      ).toBeVisible()
      await expect(authedPage.getByRole("button", { name: /Sleep/ })).toBeVisible()
    })

    test("phone: single column", async ({ authedPage }) => {
      await authedPage.setViewportSize({ width: 390, height: 900 })
      await mockGarmin(authedPage, { wellness })
      await authedPage.goto("/")
      await expect(authedPage.getByTestId("tile-sleep")).toBeVisible()
      const main = await authedPage.getByTestId("main-col").boundingBox()
      const load = await authedPage.getByTestId("load-col").boundingBox()
      pwExpect(main && load && load.y >= main.y + main.height - 1).toBe(true)
    })

    test("no sleep score falls back to duration and stages", async ({ authedPage }) => {
      const today = { ...WELLNESS_DAY, sleepScore: null }
      await mockGarmin(authedPage, { wellness: { today, days: [today] } })
      await authedPage.goto("/")
      const sleep = authedPage.getByTestId("tile-sleep")
      await expect(sleep).toContainText("7h24min")
      await expect(sleep).not.toContainText("No data")
      await expect(sleep.locator(".bg-stage-deep")).toHaveCount(1)
    })

    test("no wellness shows No data on Sleep and HRV", async ({ authedPage }) => {
      await authedPage.goto("/")
      await expect(authedPage.getByTestId("tile-sleep")).toContainText("No data")
      await expect(authedPage.getByTestId("tile-hrv")).toContainText("No data")
    })

    test("importing waits: message and no recap POST", async ({ authedPage }) => {
      const posts = trackPosts(authedPage)
      await mockGarmin(authedPage, { status: { ...STATUS_OK, status: "importing" } })
      await mockGet(authedPage, /\/ai\/recommendation\?date=/, { hasKey: true, recap: null })
      await authedPage.goto("/")
      let recapGets = 0
      authedPage.on("request", (r) => {
        if (r.url().includes("/ai/recommendation?date=")) recapGets++
      })
      await expect(authedPage.getByText("Waiting for Garmin import…")).toBeVisible()
      await expect(authedPage.getByText("Importing from Garmin…")).toBeVisible()
      await expect(authedPage.getByTestId("recovery-skeleton")).toBeVisible()
      await expect(authedPage.getByText("No data")).toHaveCount(0)
      await authedPage.waitForTimeout(500)
      pwExpect(posts).toHaveLength(0)
      pwExpect(recapGets).toBe(0)
    })

    test("sync completes before recap GET; one sync POST and one recap POST", async ({
      authedPage,
    }) => {
      const events: string[] = []
      authedPage.on("requestfinished", (r) => {
        if (r.url().endsWith("/garmin/sync") && r.method() === "POST") events.push("sync")
      })
      authedPage.on("request", (r) => {
        if (r.url().includes("/ai/recommendation?date=")) events.push("recap-get")
      })
      const syncs: string[] = []
      authedPage.on("request", (r) => {
        if (r.url().endsWith("/garmin/sync") && r.method() === "POST")
          syncs.push(r.postData() ?? "")
      })
      const posts = trackPosts(authedPage)
      await mockGet(authedPage, /\/ai\/recommendation\?date=/, { hasKey: true, recap: null })
      await mockStream(authedPage, "/ai/recommendation", ["### Easy day\n\nSleep ok.\n\n→ Rest"])
      await authedPage.goto("/")
      await expect(authedPage.getByRole("heading", { name: "Easy day" })).toBeVisible()
      await authedPage.waitForTimeout(300)
      pwExpect(events.indexOf("sync")).toBeGreaterThanOrEqual(0)
      pwExpect(events.indexOf("sync")).toBeLessThan(events.indexOf("recap-get"))
      pwExpect(syncs).toHaveLength(1)
      pwExpect(JSON.parse(syncs[0])).toEqual({ force: false })
      pwExpect(posts).toHaveLength(1)
    })

    test("tab refocused next day: syncs again before the recap for the new date", async ({
      authedPage,
    }) => {
      const events: string[] = []
      authedPage.on("request", (r) => {
        if (r.url().endsWith("/garmin/sync") && r.method() === "POST") events.push("sync-start")
        const m = r.url().match(/\/ai\/recommendation\?date=(.+)$/)
        if (m) events.push(`recap-get:${m[1]}`)
      })
      authedPage.on("requestfinished", (r) => {
        if (r.url().endsWith("/garmin/sync") && r.method() === "POST") events.push("sync-done")
      })
      await authedPage.clock.install({ time: new Date("2026-11-02T22:00:00") })
      await authedPage.goto("/")
      await pwExpect.poll(() => events.includes("recap-get:2026-11-02")).toBe(true)
      pwExpect(events.filter((e) => e === "sync-start")).toHaveLength(1)

      // Overnight: the tab stays open, then becomes visible again the next morning.
      await authedPage.clock.setSystemTime(new Date("2026-11-03T07:00:00"))
      await authedPage.evaluate(() => document.dispatchEvent(new Event("visibilitychange")))
      await authedPage.evaluate(() => window.dispatchEvent(new Event("focus")))
      await pwExpect.poll(() => events.includes("recap-get:2026-11-03")).toBe(true)
      const second = events.lastIndexOf("sync-done")
      pwExpect(events.filter((e) => e === "sync-start")).toHaveLength(2)
      pwExpect(second).toBeGreaterThan(-1)
      pwExpect(second).toBeLessThan(events.indexOf("recap-get:2026-11-03"))
    })

    test("refocus within 15 minutes on the same day does not sync again", async ({
      authedPage,
    }) => {
      let syncs = 0
      authedPage.on("request", (r) => {
        if (r.url().endsWith("/garmin/sync") && r.method() === "POST") syncs++
      })
      await authedPage.clock.install({ time: new Date("2026-11-02T10:00:00") })
      await authedPage.goto("/")
      await pwExpect.poll(() => syncs).toBe(1)
      await authedPage.clock.setSystemTime(new Date("2026-11-02T10:10:00"))
      await authedPage.evaluate(() => document.dispatchEvent(new Event("visibilitychange")))
      await authedPage.waitForTimeout(300)
      pwExpect(syncs).toBe(1)
      await authedPage.clock.setSystemTime(new Date("2026-11-02T10:16:00"))
      await authedPage.evaluate(() => document.dispatchEvent(new Event("visibilitychange")))
      await authedPage.evaluate(() => window.dispatchEvent(new Event("focus")))
      await pwExpect.poll(() => syncs).toBe(2)
      await authedPage.waitForTimeout(300)
      pwExpect(syncs).toBe(2)
    })

    test("key_invalid shows notice with Settings link", async ({ authedPage }) => {
      await mockGarmin(authedPage, { status: { ...STATUS_OK, lastError: "key_invalid" } })
      await authedPage.goto("/")
      await expect(authedPage.getByText(/Garmin key invalid or expired/)).toBeVisible()
      await expect(
        authedPage.getByRole("link", { name: "Settings", exact: true }).first()
      ).toHaveAttribute("href", "/settings")
    })

    test("not connected shows connect prompt", async ({ authedPage }) => {
      await mockGarmin(authedPage, {
        status: { ...STATUS_OK, connected: false, lastSyncedAt: null },
        syncStatus: 400,
      })
      await authedPage.goto("/")
      await expect(
        authedPage.getByRole("link", { name: /Connect Garmin in Settings/ })
      ).toHaveAttribute("href", "/settings")
    })

    test("sync icon in the header (top right) forces a sync", async ({ authedPage }) => {
      const syncs: string[] = []
      authedPage.on("request", (r) => {
        if (r.url().endsWith("/garmin/sync") && r.method() === "POST")
          syncs.push(r.postData() ?? "")
      })
      await authedPage.goto("/")
      await expect(authedPage.getByRole("heading", { name: "Home" })).toBeVisible()
      await expect(authedPage.getByText("Sync now")).toHaveCount(0)
      const sync = authedPage.getByRole("button", { name: "Sync with Garmin" })
      const title = await authedPage.getByRole("heading", { name: "Home" }).boundingBox()
      const btn = await sync.boundingBox()
      pwExpect(btn && title && btn.x > title.x + title.width).toBe(true)
      pwExpect(btn && title && Math.abs(btn.y - title.y) < 40).toBe(true)
      await pwExpect.poll(() => syncs.length).toBe(1)
      await sync.click()
      await pwExpect.poll(() => syncs.length).toBe(2)
      pwExpect(JSON.parse(syncs[1])).toEqual({ force: true })
    })
  })
})

const HISTORY = {
  metric: "rhr",
  period: "30d",
  unit: "bpm",
  points: [
    { date: "2026-11-05", value: 46 },
    { date: "2026-11-20", value: 47 },
    { date: localDate(), value: 51 },
  ],
  today: 51,
  normal: { low: 45.2, high: 48.4 },
  average: 47.3,
  trend: "rising",
}
const NOTE = (content: string, stale = false) => ({
  hasKey: true,
  note: { content, stale, generatedAt: new Date().toISOString() },
})

async function mockDetail(
  page: Page,
  { history = HISTORY as unknown, note = NOTE("Resting HR is creeping up.") as unknown } = {}
) {
  await mockGarmin(page, {
    wellness: { today: WELLNESS_DAY, days: [WELLNESS_DAY], normals: NORMALS },
  })
  await mockGet(page, /\/wellness\/history\?/, history)
  await mockGet(page, /\/ai\/wellness-note\?/, note)
  const posts: string[] = []
  await page.route(`${API_BASE}/ai/wellness-note`, (route) => {
    posts.push(route.request().postData() ?? "")
    route.fulfill({ json: { note: { content: "Fresh note.", stale: false, generatedAt: "x" } } })
  })
  return posts
}

test.describe("Wellness detail", () => {
  test.beforeEach(async ({ authedPage }) => {
    await mockGet(authedPage, "/activities/stats", STATS_MODERATE)
    await mockGet(authedPage, "/activities?limit=5", { items: [], total: 0 })
    await mockGet(authedPage, /\/ai\/recommendation\?date=/, recap("Cached."))
  })

  test("desktop: tile opens a centered dialog with chart, stats and note", async ({
    authedPage,
  }) => {
    await authedPage.setViewportSize({ width: 1280, height: 900 })
    await mockDetail(authedPage)
    await authedPage.goto("/")
    await authedPage.getByTestId("tile-rhr").click()
    const detail = authedPage.getByTestId("wellness-detail")
    await expect(detail).toBeVisible()
    await expect(detail).toContainText("Resting HR")
    await expect(detail).toContainText("Ø 30 days")
    await expect(detail).toContainText("45–48")
    await expect(detail).toContainText("↑ rising")
    await expect(detail).toContainText("Resting HR is creeping up.")
    await expect(detail.locator(".recharts-surface")).toBeVisible()
    const box = await detail.boundingBox()
    pwExpect(Math.abs((box?.x ?? 0) + (box?.width ?? 0) / 2 - 640)).toBeLessThan(2)
  })

  test("phone: tile opens a bottom sheet", async ({ authedPage }) => {
    await authedPage.setViewportSize({ width: 390, height: 844 })
    await mockDetail(authedPage)
    await authedPage.goto("/")
    await authedPage.getByTestId("tile-rhr").click()
    const box = await authedPage.getByTestId("wellness-detail").boundingBox()
    pwExpect(Math.abs((box?.y ?? 0) + (box?.height ?? 0) - 844)).toBeLessThan(2)
  })

  test("period switch requests the new period", async ({ authedPage }) => {
    await mockDetail(authedPage)
    await authedPage.goto("/")
    await authedPage.getByTestId("tile-rhr").click()
    await expect(authedPage.getByTestId("wellness-detail")).toContainText("Ø 30 days")
    const req = authedPage.waitForRequest(/\/wellness\/history\?.*period=90d/)
    await authedPage.getByRole("radio", { name: "90 D" }).click()
    await req
  })

  test("stale note triggers exactly one generation", async ({ authedPage }) => {
    const posts = await mockDetail(authedPage, { note: NOTE("Old note.", true) })
    await authedPage.goto("/")
    await authedPage.getByTestId("tile-rhr").click()
    await expect(authedPage.getByTestId("wellness-detail")).toContainText("Fresh note.")
    await authedPage.waitForTimeout(300)
    pwExpect(posts).toHaveLength(1)
    pwExpect(JSON.parse(posts[0])).toMatchObject({ metric: "rhr", period: "30d", lang: "en" })
  })

  test("no data: empty state and no generation", async ({ authedPage }) => {
    const posts = await mockDetail(authedPage, {
      history: { ...HISTORY, points: [], today: null, normal: null, average: null, trend: null },
      note: { hasKey: true, note: null },
    })
    await authedPage.goto("/")
    await authedPage.getByTestId("tile-rhr").click()
    await expect(authedPage.getByTestId("wellness-detail")).toContainText(
      "No data for this period yet"
    )
    await authedPage.waitForTimeout(500)
    pwExpect(posts).toHaveLength(0)
  })

  test("no Claude key: hint and no generation", async ({ authedPage }) => {
    const posts = await mockDetail(authedPage, { note: { hasKey: false, note: null } })
    await authedPage.goto("/")
    await authedPage.getByTestId("tile-rhr").click()
    await expect(authedPage.getByTestId("wellness-detail")).toContainText(
      "Add your Claude API key in"
    )
    await authedPage.waitForTimeout(500)
    pwExpect(posts).toHaveLength(0)
  })

  test("resting HR: guideline text with several linked sources, no chart lines", async ({
    authedPage,
  }) => {
    await mockDetail(authedPage)
    await authedPage.goto("/")
    await authedPage.getByTestId("tile-rhr").click()
    const guide = authedPage.getByTestId("guideline")
    await expect(guide).toContainText("General guideline")
    await expect(guide).toContainText("50–90 bpm")
    await expect(guide).toContainText("30 bpm")
    await guide.getByText("Sources (6)").click()
    const sharma = guide.getByRole("link", { name: /Sharma et al\. 2017/ })
    await expect(sharma).toHaveAttribute("href", "https://doi.org/10.1016/j.jacc.2017.01.015")
    await expect(sharma).toHaveAttribute("target", "_blank")
    await expect(sharma).toHaveAttribute("rel", /noopener/)
    await expect(authedPage.locator(".recharts-reference-line")).toHaveCount(0)
  })

  test("respiration: guideline drawn as two dashed lines", async ({ authedPage }) => {
    await mockDetail(authedPage, {
      history: { ...HISTORY, metric: "respiration", unit: "/min", normal: { low: 13, high: 15 } },
    })
    await authedPage.goto("/")
    await authedPage.getByTestId("tile-respiration").click()
    await expect(authedPage.getByTestId("guideline")).toContainText("11.8–19.2")
    await expect(authedPage.locator(".recharts-reference-line")).toHaveCount(2)
  })

  test("stress: no guideline block", async ({ authedPage }) => {
    await mockDetail(authedPage, { history: { ...HISTORY, metric: "stress", unit: "" } })
    await authedPage.goto("/")
    await authedPage.getByTestId("tile-stress").click()
    await expect(authedPage.getByTestId("wellness-detail")).toContainText("Ø 30 days")
    await expect(authedPage.getByTestId("guideline")).toHaveCount(0)
  })

  test("Escape closes the detail", async ({ authedPage }) => {
    await mockDetail(authedPage)
    await authedPage.goto("/")
    await authedPage.getByTestId("tile-rhr").click()
    await expect(authedPage.getByTestId("wellness-detail")).toBeVisible()
    await authedPage.keyboard.press("Escape")
    await expect(authedPage.getByTestId("wellness-detail")).toHaveCount(0)
  })
})
