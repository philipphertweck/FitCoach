/**
 * Looks up the next edition of every race on the organiser's page and writes the new list.
 * Usage: tsx scripts/update-race-calendar.ts <out.json> [previous.json]
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import bundled from "../src/data/race-calendar.json" with { type: "json" }
import { CalendarSchema, type Race, findDates, nextEdition } from "../src/services/race-calendar.js"

const [out, previous] = process.argv.slice(2)
if (!out) throw new Error("usage: update-race-calendar <out.json> [previous.json]")
const today = new Date().toISOString().slice(0, 10)

const found = new Map<string, Race>()
if (previous && existsSync(previous))
  for (const r of CalendarSchema.parse(JSON.parse(readFileSync(previous, "utf8"))))
    found.set(r.name, r)

// Routes always come from the repository; only a later date found in an earlier run is kept.
const races = CalendarSchema.parse(bundled).map((r) => {
  const known = found.get(r.name)
  return known && known.date > r.date ? { ...r, date: known.date, confirmed: known.confirmed } : r
})

/** Sites that asked us to slow down are left alone for the rest of the run. */
const busy = new Set<string>()

async function check(race: Race): Promise<Race> {
  if (!race.url) return race
  const { host } = new URL(race.url)
  if (busy.has(host)) return race
  try {
    const res = await fetch(race.url, {
      headers: { "User-Agent": "Mozilla/5.0 (compatible; race-calendar)", Accept: "text/html" },
      signal: AbortSignal.timeout(20_000),
    })
    if (res.status === 429) busy.add(host)
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const next = nextEdition(race, findDates((await res.text()).slice(0, 3_000_000)), today)
    return next.confirmed ? next : race
  } catch (err) {
    console.warn(`not reachable: ${race.name} (${err instanceof Error ? err.message : "unknown"})`)
    return race
  }
}

const result: Race[] = []
for (let i = 0; i < races.length; i += 8)
  result.push(...(await Promise.all(races.slice(i, i + 8).map(check))))

for (const [i, r] of result.entries()) {
  const old = races[i]
  if (r.date !== old.date || r.confirmed !== old.confirmed)
    console.log(`confirmed: ${r.name} ${r.date}`)
}
writeFileSync(out, `${JSON.stringify(result, null, 2)}\n`)
