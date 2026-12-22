import type { Page } from "@playwright/test"
import { API_BASE, expect, mockDelete, mockGet, mockPost, mockPut, test } from "./fixtures"
import { ANALYSIS, EVENTS, NO_PLAN, day, overview } from "./training-data"

const jsonBody = async (page: Page, path: string, method: string, act: () => Promise<void>) => {
  const request = page.waitForRequest(
    (r) => r.url() === `${API_BASE}${path}` && r.method() === method
  )
  await act()
  return (await request).postDataJSON()
}

test.describe("Plan setup", () => {
  test.beforeEach(async ({ authedPage }) => {
    await mockGet(authedPage, /\/events\?/, EVENTS)
    await mockPost(authedPage, "/training/plan", overview())
    await authedPage.goto("/plan")
  })

  test("event from the list becomes a plan", async ({ authedPage: page }) => {
    await expect(page.getByRole("button", { name: "Create plan" })).toBeDisabled()
    await expect(page.getByText("Alpen Radtour")).toHaveCount(0)
    await page.getByLabel("Search events").fill("berlin")
    await page.getByRole("button", { name: /Berlin Marathon/ }).click()
    await page.getByLabel("Monday").selectOption("45")
    const body = await jsonBody(page, "/training/plan", "POST", () =>
      page.getByRole("button", { name: "Create plan" }).click()
    )
    expect(body).toMatchObject({
      sport: "run",
      goal: "event",
      availability: [45, 60, 0, 60, 0, 90, 60],
      event: { name: "Berlin Marathon", date: day(80), distanceKm: 42.2 },
      date: day(0),
    })
    await expect(page.getByTestId("plan-timeline")).toBeVisible()
  })

  test("changing the sport drops an event that no longer fits", async ({ authedPage: page }) => {
    await page.getByRole("button", { name: /Berlin Marathon/ }).click()
    await expect(page.getByTestId("picked-event")).toBeVisible()
    await page.getByText("Cycling", { exact: true }).click()
    await expect(page.getByTestId("picked-event")).toHaveCount(0)
    await expect(page.getByText("Alpen Radtour")).toBeVisible()
    await expect(page.getByText(/date not confirmed/)).toBeVisible()
  })

  test("an event with several routes asks for the route", async ({ authedPage: page }) => {
    await page.getByLabel("Search events").fill("alpen")
    await expect(page.getByText(/Alpen Radtour is listed under “Cycling”/)).toBeVisible()
    await page.getByText("Cycling", { exact: true }).click()
    await expect(page.getByRole("button", { name: "Alpen Radtour: 24 h" })).toBeVisible()
    await page.getByRole("button", { name: "Alpen Radtour: 240 km · 2,960 m ↑" }).click()
    await expect(page.getByTestId("picked-event")).toContainText("240 km · 2,960 m ↑")
    await page.getByRole("button", { name: "Choose another" }).click()
    await page.getByRole("button", { name: "Alpen Radtour: 24 h" }).click()
    const body = await jsonBody(page, "/training/plan", "POST", () =>
      page.getByRole("button", { name: "Create plan" }).click()
    )
    expect(body.event).toMatchObject({ name: "Alpen Radtour", distanceKm: null, durationHours: 24 })
  })

  test("a goal without event needs no event", async ({ authedPage: page }) => {
    await page.getByText("Build a base").click()
    const body = await jsonBody(page, "/training/plan", "POST", () =>
      page.getByRole("button", { name: "Create plan" }).click()
    )
    expect(body).toMatchObject({ goal: "base", event: null })
  })

  test("needs two training days", async ({ authedPage: page }) => {
    await page.getByText("Build a base").click()
    for (const d of ["Tuesday", "Thursday", "Saturday"]) await page.getByLabel(d).selectOption("0")
    await expect(page.getByText("Choose at least two training days.")).toBeVisible()
    await expect(page.getByRole("button", { name: "Create plan" })).toBeDisabled()
  })

  test("own event: read from a link, then saved and picked", async ({ authedPage: page }) => {
    const event = { ...EVENTS.events[0], name: "Village Run", distanceKm: 10, date: day(40) }
    await mockPost(page, "/events/read-link", { event })
    await mockPost(page, "/events", { saved: 1 })
    await page.getByText("Add your own event").click()
    await page.getByLabel("Event link (optional)").fill("https://example.org/run")
    await page.getByRole("button", { name: "Read details" }).click()
    await expect(page.getByLabel("Name", { exact: true })).toHaveValue("Village Run")
    const body = await jsonBody(page, "/events", "POST", () =>
      page.getByRole("button", { name: "Add event", exact: true }).click()
    )
    expect(body).toMatchObject({ name: "Village Run", date: day(40), distanceKm: 10, sport: "run" })
    await expect(page.getByTestId("picked-event")).toContainText("Village Run")
  })

  test("link without event data and file import report the result", async ({
    authedPage: page,
  }) => {
    await mockPost(page, "/events/read-link", { event: null })
    await mockPost(page, "/events/import", { saved: 2 })
    await page.getByText("Add your own event").click()
    await page.getByLabel("Event link (optional)").fill("https://example.org/run")
    await page.getByRole("button", { name: "Read details" }).click()
    await expect(page.getByText(/No event data found there/)).toBeVisible()
    await page.getByLabel(/Import calendar/).setInputFiles({
      name: "races.csv",
      mimeType: "text/csv",
      buffer: Buffer.from("name,date\nA,2027-05-01\nB,2027-06-01"),
    })
    await expect(page.getByText("2 events imported")).toBeVisible()
  })

  test("credits the race calendar", async ({ authedPage: page }) => {
    await expect(page.getByRole("link", { name: /Amble race calendar/ })).toHaveAttribute(
      "href",
      "https://amble.coach/races/"
    )
  })
})

test.describe("Active plan", () => {
  test("home shows readiness, today's workout, week and countdown", async ({
    authedPage: page,
  }) => {
    await mockGet(page, /\/training\/overview\?/, overview())
    await mockGet(page, /\/training\/analysis\?/, ANALYSIS)
    await page.goto("/")
    await expect(page.getByTestId("readiness")).toContainText("Ready")
    await expect(page.getByTestId("today-workout")).toContainText("Threshold")
    await expect(page.getByTestId("today-workout")).toContainText("4:40–4:50 /km")
    await expect(page.getByTestId("week-strip").getByRole("button")).toHaveCount(7)
    await expect(page.getByTestId("event-line")).toContainText("70 days to go")
    await expect(page.getByTestId("home-fitness")).toBeVisible()
  })

  test("home without a plan links to the setup", async ({ authedPage: page }) => {
    await mockGet(page, /\/events\?/, EVENTS)
    await page.goto("/")
    await page.getByRole("link", { name: "Create training plan" }).click()
    await expect(page.getByTestId("plan-setup")).toBeVisible()
  })

  test("workout shows structure, reason and sources", async ({ authedPage: page }) => {
    await mockGet(page, /\/training\/overview\?/, overview({ reason: "taper" }))
    await page.goto("/plan")
    await page.getByTestId(`day-${day(0)}`).click()
    const dialog = page.getByTestId("day-dialog")
    await expect(dialog).toContainText("3 × 8 min")
    await expect(dialog).toContainText("less volume")
    await dialog.getByText("Sources").click()
    await expect(dialog.getByRole("link", { name: /Wang et al. 2023/ })).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(dialog).toBeHidden()
  })

  test("less time on a day is sent and the new plan shown", async ({ authedPage: page }) => {
    await mockGet(page, /\/training\/overview\?/, overview())
    await mockPut(
      page,
      "/training/plan/day",
      overview({ type: "endurance", minutes: 30, reason: "day_changed" })
    )
    await page.goto("/plan")
    await page.getByTestId(`day-${day(0)}`).click()
    const dialog = page.getByTestId("day-dialog")
    const body = await jsonBody(page, "/training/plan/day", "PUT", () =>
      dialog.getByRole("button", { name: "30 min" }).click()
    )
    expect(body).toEqual({ day: day(0), date: day(0), minutes: 30, easy: false })
    await expect(dialog).toContainText("Easy endurance")
    await expect(dialog).toContainText("Adjusted to your change")
  })

  test("shows seven days from today and re-plans a day off", async ({ authedPage: page }) => {
    await mockGet(page, /\/training\/overview\?/, overview())
    const moved = overview()
    if (moved.plan) moved.plan.workouts[0].date = day(1)
    await mockPut(page, "/training/plan/day", moved)
    await page.goto("/plan")
    const week = page.getByTestId("plan-week")
    await expect(week.getByRole("button")).toHaveCount(7)
    await expect(page.getByTestId(`day-${day(6)}`)).toBeVisible()
    await page.getByTestId(`day-${day(0)}`).click()
    const body = await jsonBody(page, "/training/plan/day", "PUT", () =>
      page.getByRole("button", { name: "Can't train" }).click()
    )
    expect(body).toEqual({ day: day(0), date: day(0), minutes: 0, easy: false })
    await page.keyboard.press("Escape")
    await expect(page.getByTestId(`day-${day(0)}`)).toContainText("Rest day")
    await expect(page.getByTestId(`day-${day(1)}`)).toContainText("Threshold")
  })

  test("another workout can be chosen on a rest day", async ({ authedPage: page }) => {
    await mockGet(page, /\/training\/overview\?/, overview())
    const replanned = overview()
    if (replanned.plan) {
      const own = {
        ...replanned.plan.workouts[0],
        id: "c",
        date: day(2),
        reason: "picked" as const,
      }
      replanned.plan.workouts.push(own)
      replanned.plan.dayChanges = {
        [day(2)]: { minutes: 60, easy: false, pick: { sport: "ride", type: "threshold" } },
      }
    }
    await mockPut(page, "/training/plan/day", replanned)
    await page.goto("/plan")
    await page.getByTestId(`day-${day(2)}`).click()
    const options = page.getByTestId("pick-workout")
    await options.getByRole("radio", { name: "Cycling" }).click()
    const body = await jsonBody(page, "/training/plan/day", "PUT", () =>
      options.getByRole("button", { name: "Threshold" }).click()
    )
    expect(body).toEqual({
      day: day(2),
      date: day(0),
      minutes: 60,
      easy: false,
      pick: { sport: "ride", type: "threshold" },
    })
    await expect(options.getByRole("button", { name: "Threshold" })).toHaveAttribute(
      "aria-pressed",
      "true"
    )
    await expect(page.getByTestId("day-dialog")).toContainText("Your choice")
    const reset = await jsonBody(page, "/training/plan/day", "PUT", () =>
      page.getByRole("button", { name: "Back to default" }).click()
    )
    expect(reset).toMatchObject({ day: day(2), minutes: null })
  })

  test("a holiday is added, shown in the week and removed", async ({ authedPage: page }) => {
    await mockGet(page, /\/training\/overview\?/, overview())
    const off = { from: day(1), to: day(4), kind: "sick" as const }
    const away = overview()
    if (away.plan) {
      away.plan.timeOff = [off]
      const tempo = { sport: "run", type: "tempo", minutes: 50 } as const
      away.plan.changes = [{ date: day(1), before: tempo, after: null }]
    }
    await mockPut(page, "/training/plan/time-off", away)
    await page.goto("/plan")
    const card = page.getByTestId("time-off")
    await card.getByRole("button", { name: "Add dates" }).click()
    await card.getByRole("radio", { name: "Sick" }).click()
    await card.getByLabel("From").fill(day(1))
    await card.getByLabel("To", { exact: true }).fill(day(0))
    await expect(card.getByRole("button", { name: "Add", exact: true })).toBeDisabled()
    await card.getByLabel("To", { exact: true }).fill(day(4))
    const added = await jsonBody(page, "/training/plan/time-off", "PUT", () =>
      card.getByRole("button", { name: "Add", exact: true }).click()
    )
    expect(added).toEqual({ timeOff: [off], date: day(0) })
    await expect(page.getByTestId(`day-${day(2)}`)).toContainText("Sick")
    await expect(page.getByTestId("plan-changes")).toContainText("Tempo, 50 min")
    const removed = await jsonBody(page, "/training/plan/time-off", "PUT", () =>
      card.getByRole("button", { name: /^Remove: Sick/ }).click()
    )
    expect(removed.timeOff).toEqual([])
  })

  test("the own feeling is sent and changes the day", async ({ authedPage: page }) => {
    await mockGet(page, /\/training\/overview\?/, overview())
    const tired = overview({ type: "recovery", reason: "low_readiness" })
    tired.readiness = { level: "low", signals: [{ key: "feeling", ok: false, value: 3 }] }
    await mockPut(page, "/training/feeling", tired)
    await page.goto("/")
    const body = await jsonBody(page, "/training/feeling", "PUT", () =>
      page.getByTestId("readiness").getByRole("button", { name: "Worn out" }).click()
    )
    expect(body).toEqual({ feeling: 3, date: day(0) })
    await expect(page.getByTestId("readiness")).toContainText("Recover today")
    await expect(page.getByTestId("today-workout")).toContainText("you feel worn out")
    // A second tap takes it back.
    const undo = await jsonBody(page, "/training/feeling", "PUT", () =>
      page.getByTestId("readiness").getByRole("button", { name: "Worn out" }).click()
    )
    expect(undo.feeling).toBeNull()
  })

  test("a finished workout can be rated", async ({ authedPage: page }) => {
    const done = overview({ status: "done" })
    await mockGet(page, /\/training\/overview\?/, done)
    const path = `/training/workouts/${done.plan?.workouts[0].id}/rating`
    await mockPut(page, path, { ok: true })
    await page.goto("/plan")
    await page.getByTestId(`day-${day(0)}`).click()
    const body = await jsonBody(page, path, "PUT", () =>
      page.getByRole("button", { name: "Too hard" }).click()
    )
    expect(body).toEqual({ rating: 3 })
  })

  test("ending the plan asks first", async ({ authedPage: page }) => {
    await mockGet(page, /\/events\?/, EVENTS)
    await mockGet(page, /\/training\/overview\?/, overview())
    await mockDelete(page, "/training/plan", { ok: true })
    await page.goto("/plan")
    await page.getByRole("button", { name: "Change plan" }).click()
    await expect(page.getByTestId("picked-event")).toContainText("Test Marathon")
    await page.getByRole("button", { name: "End plan" }).click()
    await mockGet(page, /\/training\/overview\?/, NO_PLAN)
    await page.getByRole("button", { name: "Really end plan?" }).click()
    await expect(page.getByRole("button", { name: "Create plan" })).toBeVisible()
  })

  test("failed load shows an error", async ({ authedPage: page }) => {
    await mockGet(page, /\/training\/overview\?/, { error: "x" }, 400)
    await page.goto("/plan")
    await expect(page.getByText("Couldn't load your training")).toBeVisible()
  })
})

test.describe("Analysis", () => {
  test("shows thresholds, intensity advice and predictions", async ({ authedPage: page }) => {
    await mockGet(page, /\/training\/analysis\?/, ANALYSIS)
    await page.goto("/trends")
    await expect(page.getByText("250 W · 3.6 W/kg")).toBeVisible()
    await expect(page.getByText("4:45 /km")).toBeVisible()
    await expect(page.getByText(/Quite intense/)).toBeVisible()
    await expect(page.getByText("1:42:45")).toBeVisible()
    await expect(page.getByText("Power curve")).toBeVisible()
    await expect(page.getByText("+1.4 per week over 4 weeks")).toBeVisible()
  })

  test("without data every panel says so", async ({ authedPage: page }) => {
    await page.goto("/trends")
    await expect(page.getByText("Not enough data yet")).toHaveCount(5)
    await expect(page.getByText("Power curve")).toHaveCount(0)
  })
})

test("settings save threshold pace as seconds and mark bad input", async ({ authedPage: page }) => {
  await mockGet(page, "/settings/apikey", { providers: [] })
  await mockGet(page, "/settings/profile", { thresholdPaceSecondsPerKm: 300 })
  await mockPut(page, "/settings/profile", {})
  await page.goto("/settings")
  const pace = page.getByLabel(/Threshold pace, run/)
  await expect(pace).toHaveValue("5:00")
  await pace.fill("4:5")
  await expect(pace).toHaveAttribute("aria-invalid", "true")
  await pace.fill("4:45")
  const body = await jsonBody(page, "/settings/profile", "PUT", () =>
    page.getByRole("button", { name: "Save profile" }).click()
  )
  expect(body.thresholdPaceSecondsPerKm).toBe(285)
})
