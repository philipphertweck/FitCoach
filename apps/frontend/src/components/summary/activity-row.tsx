"use client"

import { useI18n } from "@/lib/i18n/client"
import { formatClock } from "@/lib/training"
import { Activity, Bike, Dumbbell, Footprints, Medal, MonitorPlay, Waves } from "lucide-react"
import Link from "next/link"

export interface ActivityItem {
  id: string
  name: string | null
  sportType: string
  startDate: string
  durationSeconds: number | null
  distanceMeters: number | null
  averageHeartRate: number | null
  elevationMeters?: number | null
  averagePaceSecondsPerKm?: number | null
}

const ICONS = {
  ride: Bike,
  virtualride: MonitorPlay,
  run: Footprints,
  weighttraining: Dumbbell,
  swim: Waves,
  triathlon: Medal,
} as const

const TINTS: Record<string, string> = {
  ride: "bg-orange-500/15 text-orange-600 dark:text-orange-400",
  run: "bg-green-500/15 text-green-600 dark:text-green-400",
  triathlon: "bg-rose-500/15 text-rose-600 dark:text-rose-400",
  swim: "bg-sky-500/15 text-sky-600 dark:text-sky-400",
  weighttraining: "bg-purple-500/15 text-purple-600 dark:text-purple-400",
  virtualride: "bg-indigo-500/15 text-indigo-600 dark:text-indigo-400",
}

function formatDuration(seconds: number): string {
  const h = Math.floor(seconds / 3600)
  const m = String(Math.floor((seconds % 3600) / 60)).padStart(2, "0")
  return `${h}:${m}`
}

/** Speed for rides, pace for everything else. */
export function formatSpeed(secPerKm: number, sport: string, locale: string): string {
  if (sport.includes("ride"))
    return `${(3600 / secPerKm).toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} km/h`
  return sport === "swim" ? `${formatClock(secPerKm / 10)} /100 m` : `${formatClock(secPerKm)} /km`
}

export function SportIcon({ sport }: Readonly<{ sport: string }>) {
  const Icon = ICONS[sport as keyof typeof ICONS] ?? Activity
  return (
    <span
      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${TINTS[sport] ?? "bg-muted text-muted-foreground"}`}
    >
      <Icon className="h-5 w-5" />
    </span>
  )
}

// `wide` adds Elevation and Pace columns from lg up (Activities list only).
export function ActivityRow({
  activity: a,
  wide = false,
}: Readonly<{ activity: ActivityItem; wide?: boolean }>) {
  const { t, locale } = useI18n()
  const sport = a.sportType.toLowerCase()
  const date = new Date(a.startDate).toLocaleDateString(locale, { day: "numeric", month: "short" })
  return (
    <Link
      href={`/activities/${a.id}`}
      className="flex items-center gap-3 py-2.5 transition-opacity hover:opacity-70"
    >
      <SportIcon sport={sport} />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold">
          {a.name ?? (t.sports as Record<string, string>)[sport] ?? a.sportType}
        </span>
        <span className="block text-xs text-muted-foreground">
          {date}
          {a.distanceMeters
            ? ` · ${(a.distanceMeters / 1000).toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} km`
            : ""}
        </span>
      </span>
      {wide && (
        <>
          <span
            data-testid="row-elevation"
            className="hidden w-24 text-right text-sm tabular-nums text-muted-foreground lg:block"
          >
            {a.elevationMeters != null ? `${Math.round(a.elevationMeters)} m` : "—"}
          </span>
          <span
            data-testid="row-pace"
            className="hidden w-24 text-right text-sm tabular-nums text-muted-foreground lg:block"
          >
            {a.averagePaceSecondsPerKm
              ? formatSpeed(a.averagePaceSecondsPerKm, sport, locale)
              : "—"}
          </span>
        </>
      )}
      <span className="w-16 text-right">
        <span className="block font-bold tabular-nums">
          {a.durationSeconds ? formatDuration(a.durationSeconds) : "—"}
        </span>
        {a.averageHeartRate != null && (
          <span className="block text-xs text-muted-foreground">{a.averageHeartRate} bpm</span>
        )}
      </span>
    </Link>
  )
}
