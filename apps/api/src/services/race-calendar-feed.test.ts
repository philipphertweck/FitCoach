import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("../env.js", () => ({ env: { RACE_CALENDAR_URL: "https://example.org/list.json" } }))

const entry = {
  name: "Fresh Race",
  sport: "ride",
  date: "2028-01-01",
  location: null,
  country: null,
  distanceKm: 100,
  elevationM: null,
  url: null,
  confirmed: true,
  source: "curated",
}
const respond = (body: unknown, status = 200) => {
  const fetch = vi.fn(async () => new Response(JSON.stringify(body), { status }))
  vi.stubGlobal("fetch", fetch)
  return fetch
}
const names = (list: { name: string }[]) => list.map((r) => r.name)

describe("loadCalendar", () => {
  beforeEach(() => {
    vi.resetModules()
    vi.spyOn(console, "warn").mockImplementation(() => {})
  })

  it("answers from the bundled list, then uses the published one, asking once a day", async () => {
    const fetch = respond([entry])
    const { loadCalendar } = await import("./race-calendar-feed.js")
    expect(loadCalendar("2027-01-01").length).toBeGreaterThan(100)
    await vi.waitFor(() => expect(names(loadCalendar("2027-01-01"))).toEqual(["Fresh Race"]))
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it.each([
    ["not found", {}, 404],
    ["broken list", [{ name: "x" }], 200],
  ])("keeps the bundled list: %s", async (_n, body, status) => {
    respond(body, status)
    const { loadCalendar } = await import("./race-calendar-feed.js")
    loadCalendar("2027-01-01")
    await vi.waitFor(() => expect(console.warn).toHaveBeenCalled())
    expect(loadCalendar("2027-01-01").length).toBeGreaterThan(100)
  })
})
