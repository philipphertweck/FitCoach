import { describe, expect, it } from "vitest"
import bundled from "../data/race-calendar.json" with { type: "json" }
import { CalendarSchema, type Race, findDates, nextEdition, rollForward } from "./race-calendar.js"

const race = (over: Partial<Race> = {}): Race => ({
  name: "Classic",
  sport: "ride",
  date: "2027-04-17",
  location: null,
  country: "NL",
  distanceKm: 100,
  elevationM: null,
  url: "https://example.org",
  confirmed: true,
  source: "curated",
  ...over,
})

describe("bundled calendar", () => {
  it("is valid and has unique names", () => {
    const list = CalendarSchema.parse(bundled)
    expect(new Set(list.map((r) => r.name)).size).toBe(list.length)
  })
  it("offers the routes of the big classics and 24-hour races", () => {
    const list = CalendarSchema.parse(bundled)
    const km = (name: string) =>
      list.find((r) => r.name.startsWith(name))?.options?.map((o) => o.distanceKm)
    expect(km("Amstel Gold Race")).toEqual([240, 200, 150, 125, 100, 65])
    expect(km("Liège–Bastogne–Liège")).toEqual([250, 163, 80])
    expect(list.some((r) => r.options?.some((o) => o.durationHours === 24))).toBe(true)
  })
})

describe("rollForward", () => {
  it("keeps upcoming races and moves past ones to the same weekday, unconfirmed", () => {
    expect(rollForward(race(), "2027-04-17")).toEqual(race())
    expect(rollForward(race(), "2027-04-18")).toMatchObject({
      date: "2028-04-15",
      confirmed: false,
    })
  })
  it("respects events that do not run every year", () => {
    const pbp = race({ date: "2027-08-22", everyYears: 4 })
    expect(rollForward(pbp, "2027-09-01").date).toBe("2031-08-17")
  })
})

describe("findDates", () => {
  it.each([
    ["Zaterdag 17 april 2027", ["2027-04-17"]],
    ["<b>April 10th, 2027</b>", ["2027-04-10"]],
    ["23.–25. Juli 2027", ["2027-07-23", "2027-07-24", "2027-07-25"]],
    ["July 24-25, 2027", ["2027-07-24", "2027-07-25"]],
    ["du 22 au 23 août 2027", ["2027-08-22", "2027-08-23"]],
    ["19 de junio de 2027", ["2027-06-19"]],
    ["15/08/2027 und 03.10.2027", ["2027-08-15", "2027-10-03"]],
    ['<time datetime="2027-05-09">x</time> 2027-05-10T08:00', ["2027-05-10"]],
    ["31.02.2027, 12 riders 2027", []],
  ])("reads %s", (html, dates) => {
    expect(findDates(html)).toEqual(dates)
  })
  it("stays fast on hostile input", () => {
    const start = performance.now()
    findDates("<".repeat(200_000))
    findDates("1 ".repeat(200_000))
    expect(performance.now() - start).toBeLessThan(3000)
  })
})

describe("nextEdition", () => {
  const today = "2027-10-01"
  it("takes the new date near the expected one", () => {
    expect(nextEdition(race(), ["2027-04-17", "2028-04-22"], today)).toMatchObject({
      date: "2028-04-22",
      confirmed: true,
    })
  })
  it("ignores deadlines on other weekdays and lists of races", () => {
    const open = { date: "2028-04-15", confirmed: false }
    expect(nextEdition(race(), ["2028-04-12"], today)).toMatchObject(open)
    expect(nextEdition(race(), ["2028-04-08", "2028-04-22"], today)).toMatchObject(open)
  })
  it("follows races on a fixed calendar day", () => {
    expect(nextEdition(race({ date: "2027-05-01" }), ["2028-05-01"], today).date).toBe("2028-05-01")
  })
  it("confirms an expected date", () => {
    const expected = race({ date: "2027-10-03", confirmed: false })
    expect(nextEdition(expected, ["2027-10-03"], today).confirmed).toBe(true)
  })
})
