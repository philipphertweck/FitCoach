"use client"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Segmented } from "@/components/ui/segmented"
import { api } from "@/lib/api"
import { useI18n } from "@/lib/i18n/client"
import { addDays, formatDay, formatHours } from "@/lib/training"
import { localDate } from "@/lib/utils"
import {
  type EventInput,
  type EventSport,
  MAX_PLAN_EVENTS,
  PLAN_SPORTS,
  type PlanEvent,
  type PlanSport,
  type RaceEvent,
  type RaceOption,
} from "@fitcoach/shared"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { ChevronDown, Trash2, X } from "lucide-react"
import { useState } from "react"

const SHOWN = 6
export const fitsPlan = (event: PlanEvent, sport: PlanSport) =>
  PLAN_SPORTS[sport].includes(event.sport)

/** The goals of a plan, one after the other by date. One event per day: a second one replaces it. */
export function EventPicker({
  sport,
  value,
  onChange,
}: Readonly<{
  sport: PlanSport
  value: PlanEvent[]
  onChange: (e: PlanEvent[]) => void
}>) {
  const { t, locale } = useI18n()
  const s = t.plan.setup
  const qc = useQueryClient()
  const date = localDate()
  const [query, setQuery] = useState("")
  const { data, isError } = useQuery<{ events: RaceEvent[] }>({
    queryKey: ["events", date],
    queryFn: () => api.get(`/events?date=${date}`),
  })
  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/events/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["events"] }),
  })
  const pick = (
    { name, sport: sp, date: d }: PlanEvent,
    { distanceKm, elevationM, durationHours }: RaceOption
  ) => {
    const event = { name, sport: sp, date: d, distanceKm, elevationM, durationHours }
    const others = value.filter((e) => e.date !== d)
    onChange([...others, event].sort((a, b) => a.date.localeCompare(b.date)))
    setQuery("")
  }

  const route = (o: RaceOption) =>
    [
      o.durationHours && formatHours(o.durationHours * 60),
      o.distanceKm && `${o.distanceKm.toLocaleString(locale)} km`,
      o.elevationM && `${o.elevationM.toLocaleString(locale)} m ↑`,
    ]
      .filter(Boolean)
      .join(" · ")
  const details = (e: PlanEvent & Partial<RaceEvent>) =>
    [
      formatDay(e.date, locale, { day: "numeric", month: "short", year: "numeric" }),
      route(e),
      [e.location, e.country].filter(Boolean).join(", "),
      e.confirmed === false && s.unconfirmed,
    ]
      .filter(Boolean)
      .join(" · ")

  const needle = query.trim().toLowerCase()
  const matches = (data?.events ?? []).filter(
    (e) =>
      e.date > date &&
      !value.some((v) => v.date === e.date && v.name === e.name) &&
      e.date <= addDays(date, 730) &&
      [e.name, e.location, e.country].some((x) => x?.toLowerCase().includes(needle))
  )
  const found = matches.filter((e) => fitsPlan(e, sport))
  const elsewhere = needle ? matches.find((e) => !fitsPlan(e, sport)) : undefined
  const none = elsewhere ? s.otherSport(elsewhere.name, t.plan.sport[elsewhere.sport]) : s.noneFound
  const picked = value.length > 0 && (
    <ol className="space-y-2">
      {value.map((e, i) => (
        <li
          key={e.date}
          data-testid="picked-event"
          className="flex items-center gap-3 rounded-2xl bg-primary/10 p-3"
        >
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-bold tabular-nums text-primary-foreground">
            {i + 1}
          </span>
          <div className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row sm:items-center">
            <span className="min-w-0 flex-1">
              <span className="block font-semibold">{e.name}</span>
              <span className="block text-xs text-muted-foreground">
                {t.plan.sport[e.sport]} · {details(e)}
              </span>
            </span>
            {!e.durationHours && (
              <span className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
                <Input
                  type="number"
                  min="0"
                  max="2000"
                  step="any"
                  aria-label={`${s.distance}: ${e.name}`}
                  defaultValue={e.distanceKm ?? ""}
                  // The climbing of the listed route does not fit another distance.
                  onChange={(x) => {
                    const distanceKm = Number(x.target.value) || null
                    onChange(
                      value.map((v) => (v === e ? { ...v, distanceKm, elevationM: null } : v))
                    )
                  }}
                  className="h-9 w-20 bg-card text-right tabular-nums"
                />
                km
              </span>
            )}
          </div>
          <button
            type="button"
            aria-label={`${s.unpick}: ${e.name}`}
            onClick={() => onChange(value.filter((x) => x !== e))}
            className="-mr-1 rounded-full p-3 text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="h-4 w-4" />
          </button>
        </li>
      ))}
    </ol>
  )
  if (value.length >= MAX_PLAN_EVENTS) return picked
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">{s.eventsHint}</p>
      {picked}
      <div className="space-y-1">
        <Label htmlFor="event-search">{value.length ? s.searchMore : s.search}</Label>
        <Input
          id="event-search"
          type="search"
          placeholder={s.searchPlaceholder}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      {(isError || (data && found.length === 0)) && (
        <p className="text-sm text-muted-foreground">{isError ? t.plan.loadFailed : none}</p>
      )}
      <ul className="divide-y divide-border">
        {found.slice(0, SHOWN).map((e) => (
          <li key={e.id} className="flex items-center gap-2">
            {e.options ? (
              <div className="min-w-0 flex-1 px-1 py-2.5">
                <span className="block truncate font-semibold">{e.name}</span>
                <span className="block text-xs text-muted-foreground">{details(e)}</span>
                <span className="mt-2 flex flex-wrap gap-1.5">
                  {e.options.map((o) => (
                    <button
                      key={route(o)}
                      type="button"
                      aria-label={`${e.name}: ${route(o)}`}
                      onClick={() => pick(e, o)}
                      className="rounded-full bg-muted px-3 py-1.5 text-xs font-medium hover:bg-primary/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {route(o)}
                    </button>
                  ))}
                </span>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => pick(e, e)}
                className="min-w-0 flex-1 rounded-xl px-1 py-2.5 text-left hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="block truncate font-semibold">{e.name}</span>
                <span className="block text-xs text-muted-foreground">{details(e)}</span>
              </button>
            )}
            {e.own && (
              <button
                type="button"
                aria-label={`${s.remove}: ${e.name}`}
                onClick={() => remove.mutate(e.id)}
                className="-mr-1 rounded-full p-3 text-muted-foreground hover:text-destructive"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            )}
          </li>
        ))}
      </ul>
      {found.length > SHOWN && (
        <p className="text-xs text-muted-foreground">{s.more(found.length - SHOWN)}</p>
      )}
      <OwnEvent key={sport} sports={PLAN_SPORTS[sport]} onSaved={(e) => pick(e, e)} />
      <p className="text-xs text-muted-foreground">
        {s.attribution}{" "}
        <a
          href="https://amble.coach/races/"
          target="_blank"
          rel="noopener noreferrer"
          className="underline"
        >
          Amble race calendar 2027 (amble.coach)
        </a>
        , CC BY 4.0. {s.checkDates}
      </p>
    </div>
  )
}

const EMPTY = { name: "", date: "", distance: "", elevation: "", url: "" }

function OwnEvent({
  sports,
  onSaved,
}: Readonly<{ sports: EventSport[]; onSaved: (e: EventInput) => void }>) {
  const { t } = useI18n()
  const s = t.plan.setup
  const qc = useQueryClient()
  const [form, setForm] = useState(EMPTY)
  const [sport, setSport] = useState(sports[0])
  const set = (key: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [key]: e.target.value }))
  const refresh = () => qc.invalidateQueries({ queryKey: ["events"] })
  const save = useMutation({
    mutationFn: async () => {
      const event: EventInput = {
        name: form.name,
        sport,
        date: form.date,
        location: null,
        distanceKm: Number(form.distance) || null,
        elevationM: Number(form.elevation) || null,
        url: /^https?:\/\//.test(form.url) ? form.url : null,
      }
      await api.post("/events", event)
      return event
    },
    onSuccess: (event) => {
      void refresh()
      setForm(EMPTY)
      onSaved(event)
    },
  })
  const read = useMutation({
    mutationFn: () =>
      api.post<{ event: EventInput | null }>("/events/read-link", { url: form.url }),
    onSuccess: ({ event: e }) => {
      if (e)
        setForm((f) => ({
          name: e.name,
          date: e.date,
          distance: e.distanceKm?.toString() ?? f.distance,
          elevation: e.elevationM?.toString() ?? f.elevation,
          url: f.url,
        }))
    },
  })
  const upload = useMutation({
    mutationFn: async (file: File) =>
      api.post<{ saved: number }>("/events/import", { content: await file.text() }),
    onSuccess: refresh,
  })
  const readFailed = read.isError || (read.data && !read.data.event)
  const ready = form.name.trim() && form.date > localDate() && !save.isPending
  return (
    <details className="group rounded-2xl bg-muted/50 p-4">
      <summary className="flex cursor-pointer list-none items-center justify-between text-sm font-semibold">
        {s.addOwn}
        <ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" />
      </summary>
      <div className="mt-3 grid grid-cols-2 gap-3">
        {sports.length > 1 && (
          <Segmented
            aria-label={s.sport}
            className="col-span-2 justify-self-start"
            value={sport}
            onChange={setSport}
            options={sports.map((v) => ({ value: v, label: t.plan.sport[v] }))}
          />
        )}
        <div className="col-span-2 space-y-1">
          <Label htmlFor="event-url">{s.link}</Label>
          <div className="flex gap-2">
            <Input
              id="event-url"
              type="url"
              placeholder="https://"
              value={form.url}
              onChange={set("url")}
              className="bg-card"
            />
            <Button
              type="button"
              variant="secondary"
              className="bg-card"
              disabled={!/^https:\/\/.+\../.test(form.url) || read.isPending}
              onClick={() => read.mutate()}
            >
              {s.readLink}
            </Button>
          </div>
          {readFailed && <p className="text-xs text-destructive">{s.linkFailed}</p>}
        </div>
        <div className="col-span-2 space-y-1">
          <Label htmlFor="event-name">{s.name}</Label>
          <Input
            id="event-name"
            maxLength={200}
            value={form.name}
            onChange={set("name")}
            className="bg-card"
          />
        </div>
        <div className="col-span-2 space-y-1 sm:col-span-1">
          <Label htmlFor="event-date">{s.date}</Label>
          <Input
            id="event-date"
            type="date"
            min={addDays(localDate(), 1)}
            max={addDays(localDate(), 730)}
            value={form.date}
            onChange={set("date")}
            className="bg-card"
          />
        </div>
        <div className="space-y-1 sm:col-span-1">
          <Label htmlFor="event-distance">{s.distance}</Label>
          <Input
            id="event-distance"
            type="number"
            min="0"
            max="2000"
            step="any"
            value={form.distance}
            onChange={set("distance")}
            className="bg-card"
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="event-elevation">{s.elevation}</Label>
          <Input
            id="event-elevation"
            type="number"
            min="0"
            max="50000"
            value={form.elevation}
            onChange={set("elevation")}
            className="bg-card"
          />
        </div>
        <div className="col-span-2 space-y-2">
          <Button type="button" disabled={!ready} onClick={() => save.mutate()}>
            {s.save}
          </Button>
          {save.isError && <p className="text-sm text-destructive">{t.plan.saveFailed}</p>}
        </div>
        <div className="col-span-2 space-y-1 border-t border-border pt-3">
          <Label htmlFor="event-file">{s.import}</Label>
          <input
            id="event-file"
            type="file"
            accept=".ics,.csv,text/calendar,text/csv"
            className="block w-full text-sm file:mr-3 file:rounded-full file:border-0 file:bg-card file:px-4 file:py-2 file:text-sm file:font-medium file:text-foreground"
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (file) upload.mutate(file)
              e.target.value = ""
            }}
          />
          {upload.data && (
            <output className="block text-sm">
              {upload.data.saved > 0 ? s.imported(upload.data.saved) : s.importNone}
            </output>
          )}
          {upload.isError && <p className="text-sm text-destructive">{t.plan.saveFailed}</p>}
        </div>
      </div>
    </details>
  )
}
