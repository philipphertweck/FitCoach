import { RaceOptionSchema } from "@fitcoach/shared"
import { z } from "zod"
import { shiftDate } from "./athlete.js"

const RaceSchema = z.object({
  name: z.string().min(1).max(200),
  sport: z.enum(["run", "ride", "triathlon"]),
  date: z.iso.date(),
  location: z.string().max(200).nullable(),
  country: z.string().max(3).nullable(),
  distanceKm: z.number().positive().nullable(),
  elevationM: z.number().min(0).nullable(),
  url: z
    .url({ protocol: /^https?$/ })
    .max(1000)
    .nullable(),
  /** false = expected, not yet published by the organiser */
  confirmed: z.boolean(),
  /** Routes to choose from. */
  options: z.array(RaceOptionSchema).max(20).optional(),
  /** Default 1; Paris–Brest–Paris runs every 4 years. */
  everyYears: z.number().int().min(1).max(10).optional(),
  source: z.enum(["amble", "curated"]),
})
export type Race = z.infer<typeof RaceSchema>
export const CalendarSchema = z.array(RaceSchema).min(1).max(5000)

// ─── Next edition ────────────────────────────────────────────────────────────

/** Past races move to the same weekday of the next edition until its date is known. */
export function rollForward(race: Race, today: string): Race {
  const step = 364 * (race.everyYears ?? 1)
  let date = race.date
  while (date < today) date = shiftDate(date, step)
  return date === race.date ? race : { ...race, date, confirmed: false }
}

// First three letters are enough to tell the months apart in all languages on the list.
const MONTHS: Record<string, number> = {}
for (const [i, names] of [
  "jan gen ene",
  "feb fév feb",
  "mar mär maa mrt",
  "apr avr abr",
  "may mai mei mag maj",
  "jun giu juin",
  "jul lug juil",
  "aug aoû ago",
  "sep set",
  "oct okt ott",
  "nov",
  "dec dez déc dic",
].entries())
  for (const n of names.split(" ")) MONTHS[n] = i + 1

const month = (word: string) => {
  const w = word.toLowerCase()
  return MONTHS[w.slice(0, 4)] ?? MONTHS[w.slice(0, 3)]
}
const iso = (y: number, m: number, d: number): string | null => {
  const s = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`
  const t = Date.parse(s)
  return !Number.isNaN(t) && new Date(t).toISOString().startsWith(s) ? s : null
}

const DAY = String.raw`(\d{1,2})(?:st|nd|rd|th|er|º)?\.?`
const TO = String.raw`\s?(?:-|–|—|/|&|bis|und|to|and|au|et|al|a|tot|en)\s?`
const WORD = String.raw`(\p{L}{3,10})`
const YEAR = String.raw`(20\d{2})`
const PATTERNS: { re: RegExp; read: (m: RegExpMatchArray) => (string | null)[] }[] = [
  { re: /(20\d{2})-(\d{2})-(\d{2})/g, read: (m) => [iso(+m[1], +m[2], +m[3])] },
  {
    // 24.–25.07.2027, 24/07/2027
    re: new RegExp(String.raw`(?:${DAY}${TO})?(\d{1,2})[./](\d{1,2})[./]${YEAR}`, "gu"),
    read: (m) => range(+m[4], +m[3], +(m[1] ?? m[2]), +m[2]),
  },
  {
    // 24. bis 25. Juli 2027, 17 april 2027, 6 de junio de 2027
    re: new RegExp(
      String.raw`(?:${DAY}${TO})?${DAY}\s?(?:de\s|of\s)?${WORD}\.?,?\s(?:de\s)?${YEAR}`,
      "gu"
    ),
    read: (m) => range(+m[4], month(m[3]) ?? 0, +(m[1] ?? m[2]), +m[2]),
  },
  {
    // July 24-25, 2027
    re: new RegExp(String.raw`${WORD}\s${DAY}(?:${TO}${DAY})?,?\s${YEAR}`, "gu"),
    read: (m) => range(+m[4], month(m[1]) ?? 0, +m[2], +(m[3] ?? m[2])),
  },
]
function range(y: number, m: number, from: number, to: number): (string | null)[] {
  if (to < from || to - from > 10) return [iso(y, m, to)]
  return Array.from({ length: to - from + 1 }, (_, i) => iso(y, m, from + i))
}

/** Every full date (with year) mentioned in a page. */
export function findDates(html: string): string[] {
  const text = html
    .replace(/<[^>]{0,2000}>/g, " ")
    .replace(/&nbsp;|&#160;/g, " ")
    .replace(/&ndash;|&#8211;/g, "–")
    .replace(/\s+/g, " ")
  const found = PATTERNS.flatMap(({ re, read }) => [...text.matchAll(re)].flatMap(read))
  return [...new Set(found.filter((d) => d !== null))].sort((a, b) => a.localeCompare(b))
}

const WINDOW_DAYS = 21
const days = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000

/**
 * Next edition according to the organiser's page. Races keep their weekday or their calendar day
 * (1 May), so other dates on the page, such as entry deadlines, rarely match.
 */
export function nextEdition(race: Race, pageDates: string[], today: string): Race {
  const next = rollForward(race, today)
  if (pageDates.includes(next.date)) return { ...next, confirmed: true }
  if (next.confirmed) return next
  const found = pageDates.filter(
    (d) =>
      d >= today &&
      days(d, next.date) <= WINDOW_DAYS &&
      (days(d, next.date) % 7 === 0 || d.slice(5) === race.date.slice(5))
  )
  // Several matches: probably a list of races, so better no date than a wrong one.
  return found.length === 1 ? { ...next, date: found[0], confirmed: true } : next
}
