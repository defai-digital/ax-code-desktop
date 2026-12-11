import { beforeEach, describe, expect, test, vi } from "vitest"

const { updateDesktopSettings } = vi.hoisted(() => ({
  updateDesktopSettings: vi.fn<(changes: Record<string, unknown>) => Promise<void>>(async () => {}),
}))

vi.mock("@/lib/persistence", () => ({ updateDesktopSettings }))
vi.mock("@/components/ui", () => ({ toast: { error: vi.fn(), success: vi.fn() } }))
vi.mock("@/lib/i18n/store", () => ({ useI18nStore: { getState: () => ({ dictionary: {} }) }, formatMessage: () => "" }))

// Re-imported after every resetModules so the store instance the autosave module
// subscribes to is the one these tests drive.
let useUIStore: typeof import("@/stores/useUIStore").useUIStore

describe("appearance autosave", () => {
  beforeEach(async () => {
    vi.resetModules()
    updateDesktopSettings.mockClear()
    ;({ useUIStore } = await import("@/stores/useUIStore"))
  })

  test("queues changes immediately and skips settings that did not change", async () => {
    const { startAppearanceAutoSave } = await import("./appearanceAutoSave")
    startAppearanceAutoSave()

    useUIStore.getState().setFontSize(150)
    expect(updateDesktopSettings).toHaveBeenCalledWith({ fontSize: 150 })

    useUIStore.getState().setFontSize(150)
    expect(updateDesktopSettings).toHaveBeenCalledOnce()
  })
})
