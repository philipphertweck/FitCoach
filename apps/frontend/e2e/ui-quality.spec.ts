import type { Page } from "@playwright/test"
import { MOCK_ACTIVITY, expect, mockGet, test } from "./fixtures"

/** Contrast of the inactive navigation labels if `behind` (a CSS colour) scrolls below the glass. */
const navContrast = (page: Page, behind: string) =>
  page.evaluate((backdrop) => {
    const canvas = document.createElement("canvas")
    canvas.width = canvas.height = 1
    const ctx = canvas.getContext("2d") as CanvasRenderingContext2D
    const luminance = (layers: string[]) => {
      for (const layer of layers) {
        ctx.fillStyle = layer
        ctx.fillRect(0, 0, 1, 1)
      }
      const [r, g, b] = [...ctx.getImageData(0, 0, 1, 1).data].map((v) => {
        const c = v / 255
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
      })
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    const nav = document.querySelector("nav") as HTMLElement
    const link = nav.querySelector("a:not([aria-current])") as HTMLElement
    const glass = [backdrop, getComputedStyle(nav).backgroundColor]
    const a = luminance(glass)
    const b = luminance([...glass, getComputedStyle(link).color])
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
  }, behind)

test.describe("Glass navigation stays readable", () => {
  for (const [scheme, behind] of [
    ["light", "hsl(222 47% 11%)"], // the dark card of the day
    ["dark", "hsl(0 0% 100%)"], // nothing on a dark page is brighter
  ] as const) {
    test(`${scheme}: labels reach 4.5:1 over the worst content`, async ({ authedPage }) => {
      await authedPage.emulateMedia({ colorScheme: scheme })
      await authedPage.goto("/")
      await expect(authedPage.getByRole("navigation", { name: "Main" })).toBeVisible()
      // Colours fade in after the theme is applied.
      await expect.poll(() => navContrast(authedPage, behind)).toBeGreaterThanOrEqual(4.5)
      expect(await navContrast(authedPage, behind)).toBeGreaterThanOrEqual(4.5)
    })
  }
})

test.describe("Names for screen readers", () => {
  test("activity date filters", async ({ authedPage }) => {
    await authedPage.goto("/activities")
    await expect(authedPage.getByLabel("From", { exact: true })).toBeVisible()
    await expect(authedPage.getByLabel("To", { exact: true })).toBeVisible()
  })

  test("coach message field", async ({ authedPage }) => {
    await mockGet(authedPage, "/ai/chat/sessions", { sessions: [] })
    await authedPage.goto("/coach")
    await expect(authedPage.getByRole("textbox", { name: "Message to the coach" })).toBeVisible()
  })

  test("password toggle works with the keyboard", async ({ page }) => {
    await page.route(/\/auth\/status/, (route) => route.fulfill({ json: { setup: true } }))
    await page.goto("/login")
    const field = page.getByLabel("Password", { exact: true })
    await field.fill("secret")
    await field.press("Tab")
    await expect(page.getByRole("button", { name: "Show password" })).toBeFocused()
    await page.keyboard.press("Enter")
    await expect(field).toHaveAttribute("type", "text")
    await expect(page.getByRole("button", { name: "Hide password" })).toBeVisible()
  })
})

test.describe("Activity detail", () => {
  test("a run below 10 km has whole kilometres on the axis", async ({ authedPage }) => {
    const points = Array.from({ length: 60 }, (_, i) => ({
      distanceKm: i / 7,
      heartrate: 140,
      speedKmh: 10,
      altitudeM: 100,
    }))
    await mockGet(authedPage, `/activities/${MOCK_ACTIVITY.id}`, MOCK_ACTIVITY)
    await mockGet(authedPage, `/activities/${MOCK_ACTIVITY.id}/streams`, {
      points,
      hrZones: null,
      maxHrUsed: null,
      polyline: null,
    })
    await authedPage.goto(`/activities/${MOCK_ACTIVITY.id}`)
    const labels = authedPage.locator(".recharts-xAxis").first().locator("text")
    await expect(labels.first()).toBeVisible()
    for (const label of await labels.allTextContents()) expect(label).toMatch(/^\d+ km$/)
  })

  test("says so when the activity cannot be loaded", async ({ authedPage }) => {
    await mockGet(authedPage, `/activities/${MOCK_ACTIVITY.id}`, { error: "boom" }, 404)
    await authedPage.goto(`/activities/${MOCK_ACTIVITY.id}`)
    await expect(authedPage.getByText("Something went wrong").first()).toBeVisible({
      timeout: 15_000,
    })
    await expect(authedPage.getByRole("button", { name: "Try again" })).toBeVisible()
  })
})

test("deleting a chat asks first, and Cancel keeps it", async ({ authedPage }) => {
  const session = {
    id: "sess-0001-0000-0000-000000000001",
    title: "Weekly planning",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  }
  await mockGet(authedPage, "/ai/chat/sessions", { sessions: [session] })
  await mockGet(authedPage, /\/ai\/chat\/history\?sessionId=/, { messages: [] })
  let deletes = 0
  await authedPage.route(/\/ai\/chat\/sessions\/[^/]+$/, (route) => {
    deletes++
    return route.fulfill({ json: { ok: true } })
  })
  await authedPage.goto("/coach")
  const remove = authedPage.getByTestId("coach-sessions").getByRole("button", {
    name: "Delete chat: Weekly planning",
  })
  const dialog = authedPage.getByRole("alertdialog")
  await remove.click()
  await dialog.getByRole("button", { name: "Cancel" }).click()
  await expect(dialog).toBeHidden()
  expect(deletes).toBe(0)
  await remove.click()
  await dialog.getByRole("button", { name: "Delete chat" }).click()
  await expect.poll(() => deletes).toBe(1)
  expect(deletes).toBe(1)
})
