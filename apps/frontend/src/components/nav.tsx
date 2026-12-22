"use client"

import { useI18n } from "@/lib/i18n/client"
import { cn } from "@/lib/utils"
import { Activity, BarChart3, Bot, CalendarDays, Dumbbell, Home, Settings } from "lucide-react"
import Link from "next/link"
import { usePathname } from "next/navigation"

const tabs = [
  { href: "/", icon: Home, key: "home" },
  { href: "/plan", icon: CalendarDays, key: "plan" },
  { href: "/coach", icon: Bot, key: "coach" },
  { href: "/activities", icon: Activity, key: "activities" },
  { href: "/trends", icon: BarChart3, key: "trends" },
  { href: "/settings", icon: Settings, key: "settings" },
] as const

/** Phone: floating tab bar. Tablet: icon rail on the left. Desktop: sidebar with labels. */
export function Nav() {
  const pathname = usePathname()
  const { t } = useI18n()
  return (
    <nav
      aria-label={t.nav.main}
      className={cn(
        "glass fixed bottom-[max(0.75rem,env(safe-area-inset-bottom))] left-1/2 z-50 flex -translate-x-1/2 items-center gap-1 p-1.5",
        "md:static md:z-auto md:h-full md:w-[76px] md:shrink-0 md:translate-x-0 md:flex-col md:items-stretch md:px-3 md:py-5 lg:w-[220px]"
      )}
    >
      <div className="mb-5 hidden items-center gap-2.5 px-2 md:flex" aria-hidden="true">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground">
          <Dumbbell className="h-5 w-5" />
        </span>
        <span className="hidden text-lg font-bold tracking-tight lg:block">FitCoach</span>
      </div>
      {tabs.map(({ href, icon: Icon, key }) => {
        const active = href === "/" ? pathname === "/" : pathname.startsWith(href)
        return (
          <Link
            key={href}
            href={href}
            title={t.nav[key]}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex flex-col items-center gap-0.5 rounded-full px-2.5 py-1.5 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              "md:flex-row md:justify-center md:gap-3 md:rounded-xl md:px-3 md:py-2.5 lg:justify-start lg:text-sm",
              active
                ? "bg-foreground/10 text-foreground md:bg-primary/10 md:text-primary"
                : "text-muted-foreground hover:text-foreground md:hover:bg-muted",
              // On the phone, settings sit in the page header.
              key === "settings" && "hidden md:mt-auto md:flex"
            )}
          >
            <Icon className="h-5 w-5 shrink-0" />
            <span className="md:sr-only lg:not-sr-only">{t.nav[key]}</span>
          </Link>
        )
      })}
    </nav>
  )
}
