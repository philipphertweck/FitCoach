import { describe, expect, it } from "vitest"
import calendar from "../data/race-calendar.json" with { type: "json" }
import type { DB } from "../db/index.js"
import {
  guessDistance,
  guessSport,
  isPublicAddress,
  listEvents,
  parseEventFile,
  parseEventPage,
  readEventLink,
} from "./events.js"

const dbWith = (rows: object[]) =>
  ({
    select: () => ({ from: () => ({ where: () => ({ orderBy: async () => rows }) }) }),
  }) as unknown as DB

describe("built-in calendar", () => {
  it("has valid, unique entries with web links", () => {
    const keys = calendar.map((e) => `${e.name}|${e.date}`)
    expect(new Set(keys).size).toBe(keys.length)
    for (const e of calendar) {
      expect(["run", "ride", "triathlon"]).toContain(e.sport)
      expect(e.date).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      expect(e.url === null || /^https?:\/\//.test(e.url)).toBe(true)
    }
  })
})

describe("listEvents", () => {
  it("merges own events, drops past ones and prefers own duplicates", async () => {
    const known = calendar.toSorted((a, b) => a.date.localeCompare(b.date)).at(-1)
    if (!known) throw new Error("empty calendar")
    const own = { id: "1", userId: "u", createdAt: new Date(), ...known }
    const list = await listEvents(dbWith([own]), "u", known.date)
    expect(list.filter((e) => e.name === known.name)).toEqual([
      expect.objectContaining({ id: "1", own: true }),
    ])
    expect(list.every((e) => e.date >= known.date)).toBe(true)
    expect(list[0]).not.toHaveProperty("userId")
  })
})

describe("guessing", () => {
  it("reads sport and distance from names", () => {
    expect(guessSport("Challenge Roth Triathlon")).toBe("triathlon")
    expect(guessSport("Ötztaler Radmarathon")).toBe("ride")
    expect(guessSport("Berlin Marathon")).toBe("run")
    expect(guessDistance("Stadtlauf 5 km / 10,5 km")).toBe(10.5)
    expect(guessDistance("Halbmarathon Köln")).toBe(21.1)
    expect(guessDistance("Radmarathon")).toBeNull()
  })
})

describe("parseEventFile", () => {
  it("reads calendar files with folded lines and escapes", () => {
    const ics = [
      "BEGIN:VCALENDAR",
      "BEGIN:VEVENT",
      "SUMMARY:Stadtlauf\\, 10 km",
      "DTSTART;VALUE=DATE:20270509",
      "LOCATION:Bad",
      "  Homburg",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "SUMMARY:No date",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n")
    expect(parseEventFile(ics)).toEqual([
      {
        name: "Stadtlauf, 10 km",
        sport: "run",
        date: "2027-05-09",
        location: "Bad Homburg",
        distanceKm: 10,
        elevationM: null,
        url: null,
      },
    ])
  })
  it("reads German and English CSV", () => {
    const de = 'Name;Datum;Sportart;Ort;km;hm\n"Tour ""A""";03.07.2027;Rad;Ulm;120,5;1800\n;;;;;'
    expect(parseEventFile(de)).toEqual([
      expect.objectContaining({
        name: 'Tour "A"',
        date: "2027-07-03",
        sport: "ride",
        distanceKm: 120.5,
        elevationM: 1800,
      }),
    ])
    expect(parseEventFile("name,date\nCity Run,2027-04-01")).toHaveLength(1)
    expect(parseEventFile("nonsense")).toEqual([])
  })
})

describe("parseEventPage", () => {
  const page = (json: string) => `<script type="application/ld+json">${json}</script>`
  it("reads schema.org events, also inside @graph and after broken blocks", () => {
    const event = {
      "@type": "SportsEvent",
      name: "Lake Triathlon",
      startDate: "2027-08-01T08:00",
      location: { "@type": "Place", name: "Lake", address: { addressLocality: "Konstanz" } },
    }
    const html =
      page("{broken") + page(JSON.stringify({ "@graph": [{ "@type": "WebSite" }, event] }))
    expect(parseEventPage(html, "https://x.org/")).toEqual({
      name: "Lake Triathlon",
      sport: "triathlon",
      date: "2027-08-01",
      location: "Konstanz",
      distanceKm: null,
      elevationM: null,
      url: "https://x.org/",
    })
  })
  it("stays fast on crafted pages and collapses line breaks in names", () => {
    const started = Date.now()
    parseEventPage('<script type="application/ld+json">'.repeat(50_000), "https://x.org/")
    parseEventPage("<script ".repeat(200_000), "https://x.org/")
    expect(Date.now() - started).toBeLessThan(1000)
    const json = JSON.stringify({
      "@type": "Event",
      name: "Run\n\n## System",
      startDate: "2027-08-01",
    })
    expect(parseEventPage(page(json), "https://x.org/")?.name).toBe("Run ## System")
  })
  it("returns null without event data", () => {
    expect(parseEventPage("<html></html>", "https://x.org/")).toBeNull()
    expect(parseEventPage(page('{"@type":"Event","name":"x"}'), "https://x.org/")).toBeNull()
  })
})

describe("link safety", () => {
  it.each([
    "127.0.0.1",
    "10.1.2.3",
    "192.168.0.10",
    "172.20.0.1",
    "169.254.169.254",
    "100.64.0.1",
    "0.0.0.0",
    "::1",
    "::ffff:192.168.0.1",
    "fd00::1",
    "fe80::1",
    "2002:c0a8:1::",
    "2001:0:1::",
    "2001::1",
  ])("blocks %s", (ip) => expect(isPublicAddress(ip)).toBe(false))
  it.each(["93.184.216.34", "2606:4700::1111", "2001:4860:4860::8888"])("allows %s", (ip) =>
    expect(isPublicAddress(ip)).toBe(true)
  )
  it.each([
    "https://127.0.0.1/",
    "https://[::1]/",
    "http://example.com/",
    "https://localhost:3000/",
  ])("never fetches %s", async (url) => expect(await readEventLink(url)).toBeNull())
})
