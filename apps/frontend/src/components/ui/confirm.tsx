"use client"

import { Button } from "@/components/ui/button"
import { useI18n } from "@/lib/i18n/client"
import * as AlertDialog from "@radix-ui/react-alert-dialog"
import type { ReactNode } from "react"

/** Asks before something that cannot be undone. `children` is the button that opens the question. */
export function Confirm({
  title,
  action,
  onConfirm,
  children,
}: Readonly<{ title: string; action: string; onConfirm: () => void; children: ReactNode }>) {
  const { t } = useI18n()
  return (
    <AlertDialog.Root>
      <AlertDialog.Trigger asChild>{children}</AlertDialog.Trigger>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="fixed inset-0 z-[60] bg-black/40" />
        <AlertDialog.Content className="fixed left-1/2 top-1/2 z-[60] w-[calc(100vw-2rem)] max-w-sm -translate-x-1/2 -translate-y-1/2 rounded-[20px] bg-card p-5">
          <AlertDialog.Title className="text-lg font-semibold">{title}</AlertDialog.Title>
          <AlertDialog.Description className="mt-1 text-sm text-muted-foreground">
            {t.common.cannotUndo}
          </AlertDialog.Description>
          <div className="mt-5 flex justify-end gap-2">
            <AlertDialog.Cancel asChild>
              <Button variant="secondary">{t.plan.cancel}</Button>
            </AlertDialog.Cancel>
            <AlertDialog.Action asChild>
              <Button variant="destructive" onClick={onConfirm}>
                {action}
              </Button>
            </AlertDialog.Action>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  )
}
