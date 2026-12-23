"use client"

import { useI18n } from "@/lib/i18n/client"
import { Settings } from "lucide-react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { type ReactNode, useEffect, useState } from "react"

const today = (locale: string) =>
  new Date().toLocaleDateString(locale, { weekday: "long", day: "numeric", month: "long" })

export function PageHeader({
  title,
  subtitle,
  action,
}: Readonly<{ title: string; subtitle?: string; action?: ReactNode }>) {
  const { t, locale } = useI18n()
  const [now, setNow] = useState<string>()
  useEffect(() => setNow(today(locale)), [locale])
  const onSettings = usePathname().startsWith("/settings")
  return (
    <header className="flex items-start justify-between gap-3 pb-4 pt-2">
      <div className="min-w-0">
        <h1 className="break-words text-3xl font-bold tracking-tight">{title}</h1>
        <p className="mt-0.5 text-sm text-muted-foreground">{subtitle ?? now ?? "\u00A0"}</p>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        {action}
        {!onSettings && (
          <Link
            href="/settings"
            aria-label={t.nav.settings}
            className="-mr-3 rounded-full p-3 md:hidden text-muted-foreground hover:text-foreground"
          >
            <Settings className="h-5 w-5" />
          </Link>
        )}
      </div>
    </header>
  )
}
