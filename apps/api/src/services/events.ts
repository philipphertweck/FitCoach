import type { LookupAddress } from "node:dns"
import { lookup } from "node:dns/promises"
import { request } from "node:https"
import { BlockList, isIP } from "node:net"
import {
  type EventInput,
  EventInputSchema,
  type EventSport,
  type RaceEvent,
} from "@fitcoach/shared"
import { and, asc, eq, gte } from "drizzle-orm"
import calendar from "../data/race-calendar.json" with { type: "json" }
import type { DB } from "../db/index.js"
import { raceEvents } from "../db/schema.js"

const key = (e: { name: string; date: string }) => `${e.name.toLowerCase()}|${e.date}`

/** Built-in calendar plus the user's own events from `date` on, by date. */
export async function listEvents(db: DB, userId: string, date: string): Promise<RaceEvent[]> {
  const rows = await db
    .select()
    .from(raceEvents)
    .where(and(eq(raceEvents.userId, userId), gte(raceEvents.date, date)))
    .orderBy(asc(raceEvents.date))
  const own = rows.map(
    ({ userId: _u, createdAt: _c, ...e }): RaceEvent => ({
      ...e,
      country: null,
      confirmed: true,
      own: true,
    })
  )
  const mine = new Set(own.map(key))
  const builtIn = calendar
    .filter((e) => e.date >= date && !mine.has(key(e)))
    .map(
      ({ source: _s, sport, ...e }): RaceEvent => ({
        ...e,
        id: key(e),
        sport: sport as EventSport,
        own: false,
      })
    )
  return [...own, ...builtIn].sort((a, b) => a.date.localeCompare(b.date))
}

/** Saves events; the same name and date again updates the entry. */
export async function saveEvents(db: DB, userId: string, events: EventInput[]): Promise<number> {
  await db.transaction(async (tx) => {
    for (const e of events) {
      await tx // NOSONAR: at most 500 small rows, atomic
        .insert(raceEvents)
        .values({ ...e, userId })
        .onConflictDoUpdate({
          target: [raceEvents.userId, raceEvents.name, raceEvents.date],
          set: e,
        })
    }
  })
  return events.length
}

export async function deleteEvent(db: DB, userId: string, id: string): Promise<void> {
  await db.delete(raceEvents).where(and(eq(raceEvents.id, id), eq(raceEvents.userId, userId)))
}

// ─── Reading files ───────────────────────────────────────────────────────────

const TRI = /triath|ironman|\b70\.3\b|duathl/i
const RIDE =
  /\brad|\bbike|cycl|ride|rtf\b|gran ?fondo|gravel|velo|vélo|\bmtb\b|jedermann|cyclo|rennrad/i

export function guessSport(text: string): EventSport {
  if (TRI.test(text)) return "triathlon"
  return RIDE.test(text) ? "ride" : "run"
}

/** Longest distance mentioned, in km. */
export function guessDistance(text: string): number | null {
  const found = [...text.matchAll(/(\d{1,4}(?:[.,]\d{1,2})?)\s*(?:km|k)\b/gi)].map((m) =>
    Number(m[1].replace(",", "."))
  )
  if (found.length) return Math.max(...found) || null
  if (/half[ -]?marathon|halbmarathon/i.test(text)) return 21.1
  if (/70\.3/.test(text)) return 113
  if (/ironman/i.test(text)) return 226
  return /marathon/i.test(text) && !/rad|mtb|bike/i.test(text) ? 42.2 : null
}

const isoDate = (v: string): string | null => {
  const s = v.trim()
  const ymd = /^(\d{4})-?(\d{2})-?(\d{2})/.exec(s)
  if (ymd) return `${ymd[1]}-${ymd[2]}-${ymd[3]}`
  const dmy = /^(\d{1,2})\.(\d{1,2})\.(\d{4})/.exec(s)
  return dmy ? `${dmy[3]}-${dmy[2].padStart(2, "0")}-${dmy[1].padStart(2, "0")}` : null
}

const text = (v: unknown, max = 200) =>
  typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null

const valid = (e: Record<string, unknown>): EventInput[] => {
  const r = EventInputSchema.safeParse(e)
  return r.success ? [r.data] : []
}

export function parseIcs(content: string): EventInput[] {
  const lines = content.replace(/\r?\n[ \t]/g, "").split(/\r?\n/)
  const events: EventInput[] = []
  let cur: Record<string, string> | null = null
  const plain = (s = "") => s.replace(/\\n/gi, " ").replace(/\\([,;\\])/g, "$1")
  for (const line of lines) {
    if (line === "BEGIN:VEVENT") cur = {}
    else if (line === "END:VEVENT" && cur) {
      const name = plain(cur.SUMMARY)
      const all = `${name} ${plain(cur.DESCRIPTION)} ${cur.CATEGORIES ?? ""}`
      events.push(
        ...valid({
          name: text(name),
          sport: guessSport(all),
          date: isoDate(cur.DTSTART ?? ""),
          location: text(plain(cur.LOCATION)),
          distanceKm: guessDistance(all),
          elevationM: null,
          url: text(cur.URL, 1000),
        })
      )
      cur = null
    } else if (cur) {
      const at = line.indexOf(":")
      if (at > 0) cur[line.slice(0, at).split(";")[0].toUpperCase()] = line.slice(at + 1)
    }
  }
  return events
}

const COLUMNS: Record<string, string> = {
  name: "name",
  event: "name",
  titel: "name",
  date: "date",
  datum: "date",
  start_date: "date",
  sport: "sport",
  sportart: "sport",
  location: "location",
  ort: "location",
  city: "location",
  distance: "distanceKm",
  distanz: "distanceKm",
  distance_km: "distanceKm",
  km: "distanceKm",
  elevation: "elevationM",
  elevation_m: "elevationM",
  hoehenmeter: "elevationM",
  höhenmeter: "elevationM",
  hm: "elevationM",
  url: "url",
  link: "url",
}

function csvRow(line: string, sep: string): string[] {
  const cells: string[] = []
  let cell = ""
  let quoted = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (ch === '"' && quoted && line[i + 1] === '"') {
      cell += '"'
      i++
    } else if (ch === '"') quoted = !quoted
    else if (ch === sep && !quoted) {
      cells.push(cell)
      cell = ""
    } else cell += ch
  }
  return [...cells, cell].map((c) => c.trim())
}

/** CSV with a header row; column names in German or English, comma or semicolon. */
export function parseCsv(content: string): EventInput[] {
  const [head, ...rows] = content
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .filter((l) => l.trim())
  if (!head) return []
  const sep = head.includes(";") ? ";" : ","
  const columns = csvRow(head, sep).map((c) => COLUMNS[c.toLowerCase()])
  const num = (v?: string) => {
    const n = Number.parseFloat((v ?? "").replace(",", "."))
    return Number.isFinite(n) && n > 0 ? n : null
  }
  return rows.flatMap((line) => {
    const cells = csvRow(line, sep)
    const r: Record<string, string> = {}
    columns.forEach((c, i) => {
      if (c) r[c] = cells[i] ?? ""
    })
    return valid({
      name: text(r.name),
      sport: guessSport(`${r.sport ?? ""} ${r.name ?? ""}`),
      date: isoDate(r.date ?? ""),
      location: text(r.location),
      distanceKm: num(r.distanceKm) ?? guessDistance(r.name ?? ""),
      elevationM: num(r.elevationM),
      url: text(r.url, 1000),
    })
  })
}

const MAX_EVENTS = 500
export const parseEventFile = (content: string): EventInput[] =>
  (content.includes("BEGIN:VCALENDAR") ? parseIcs(content) : parseCsv(content)).slice(0, MAX_EVENTS)

// ─── Reading an organiser's page ─────────────────────────────────────────────

const nodes = (v: unknown): Record<string, unknown>[] => {
  if (Array.isArray(v)) return v.flatMap(nodes)
  if (typeof v !== "object" || v === null) return []
  const o = v as Record<string, unknown>
  return [o, ...nodes(o["@graph"])]
}

const MAX_BLOCKS = 50
/** Contents of the page's JSON-LD blocks. Plain index search: a regex could take minutes on a crafted page. */
function* jsonLdBlocks(html: string): Generator<string> {
  const lower = html.toLowerCase()
  let at = 0
  for (let n = 0; n < MAX_BLOCKS; ) {
    const open = lower.indexOf("<script", at)
    const start = open < 0 ? -1 : lower.indexOf(">", open)
    const end = start < 0 ? -1 : lower.indexOf("</script>", start)
    if (end < 0) return
    if (lower.slice(open, start).includes("application/ld+json")) {
      n++
      yield html.slice(start + 1, end)
    }
    at = end + 9
  }
}

/** First schema.org Event in the page's JSON-LD; null when the organiser provides none. */
export function parseEventPage(html: string, url: string): EventInput | null {
  for (const block of jsonLdBlocks(html)) {
    let data: unknown
    try {
      data = JSON.parse(block)
    } catch {
      continue // broken markup on the page: try the next block
    }
    for (const o of nodes(data)) {
      const type = [o["@type"]].flat().join(" ")
      if (!/Event\b/.test(type) || typeof o.startDate !== "string") continue
      const place = nodes(o.location)[0]
      const address = nodes(place?.address)[0]
      const description = typeof o.description === "string" ? o.description : ""
      const all = `${o.name} ${description} ${type}`
      const [event] = valid({
        name: text(o.name),
        sport: guessSport(all),
        date: isoDate(o.startDate),
        location: text(address?.addressLocality) ?? text(place?.name),
        distanceKm: guessDistance(all),
        elevationM: null,
        url,
      })
      if (event) return event
    }
  }
  return null
}

// Private, loopback, link-local, test, multicast and reserved ranges: leading octets, prefix length.
const RESERVED_V4: [number[], number][] = [
  [[0], 8],
  [[10], 8],
  [[100, 64], 10],
  [[127], 8],
  [[169, 254], 16],
  [[172, 16], 12],
  [[192, 0, 0], 24],
  [[192, 168], 16],
  [[198, 18], 15],
  [[224], 3],
]
const blocked = new BlockList()
for (const [octets, bits] of RESERVED_V4)
  blocked.addSubnet([...octets, 0, 0, 0].slice(0, 4).join("."), bits, "ipv4")

/** Only global unicast addresses: the server must never be used to reach the home network. */
export function isPublicAddress(ip: string): boolean {
  if (isIP(ip) === 4) return !blocked.check(ip, "ipv4")
  // 2000::/3 is global unicast; 2002 (6to4) and 2001:0 (Teredo) can embed private IPv4 addresses.
  return /^[23][0-9a-f]{3}:/i.test(ip) && !/^(2002:|2001:0{0,4}:)/i.test(ip)
}

const MAX_BYTES = 2_000_000

/** Fetches a public https page. The checked address is the one connected to, so DNS can't be swapped. */
async function fetchPage(link: string, redirects = 3): Promise<string> {
  const url = new URL(link)
  if (url.protocol !== "https:" || (url.port && url.port !== "443")) throw new Error("not_allowed")
  const host = url.hostname.replace(/^\[|\]$/g, "")
  const address: LookupAddress = await lookup(host)
  if (!isPublicAddress(address.address)) throw new Error("not_allowed")
  const page = await new Promise<{ location?: string; body: string }>((resolve, reject) => {
    const req = request(
      url,
      {
        signal: AbortSignal.timeout(10_000),
        headers: { "User-Agent": "FitCoach", Accept: "text/html", "Accept-Encoding": "identity" },
        lookup: (_host, options, done) =>
          options.all ? done(null, [address]) : done(null, address.address, address.family),
      },
      (res) => {
        const status = res.statusCode ?? 0
        if (status >= 300 && status < 400 && res.headers.location) {
          res.destroy()
          resolve({ location: new URL(res.headers.location, url).href, body: "" })
          return
        }
        if (status !== 200) {
          res.destroy()
          reject(new Error("unavailable"))
          return
        }
        const chunks: Buffer[] = []
        let size = 0
        res.on("data", (c: Buffer) => {
          size += c.length
          if (size > MAX_BYTES) res.destroy(new Error("too_large"))
          else chunks.push(c)
        })
        res.on("end", () => resolve({ body: Buffer.concat(chunks).toString("utf8") }))
        res.on("error", reject)
      }
    )
    req.on("error", reject)
    req.end()
  })
  if (!page.location) return page.body
  if (redirects === 0) throw new Error("unavailable")
  return fetchPage(page.location, redirects - 1)
}

/** Reads event details from a link; null when the page can't be read or has no event data. */
export async function readEventLink(link: string): Promise<EventInput | null> {
  let html: string
  try {
    html = await fetchPage(link)
  } catch {
    return null // unreachable, blocked or too large: the user enters the event by hand
  }
  return parseEventPage(html, link)
}
