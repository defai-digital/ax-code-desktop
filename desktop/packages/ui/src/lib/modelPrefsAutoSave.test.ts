import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"

const { updateDesktopSettings } = vi.hoisted(() => ({
  updateDesktopSettings: vi.fn<(changes: Record<string, unknown>) => Promise<void>>(async () => {}),
}))

vi.mock("@/lib/persistence", () => ({ updateDesktopSettings }))
vi.mock("@/components/ui", () => ({ toast: { error: vi.fn(), success: vi.fn() } }))
vi.mock("@/lib/i18n/store", () => ({ useI18nStore: { getState: () => ({ dictionary: {} }) }, formatMessage: () => "" }))

import { startModelPrefsAutoSave } from "./modelPrefsAutoSave"
import { useUIStore } from "@/stores/useUIStore"

describe("model preferences autosave", () => {
  let stop: (() => void) | undefined

  beforeEach(() => {
    updateDesktopSettings.mockReset()
    useUIStore.setState({ favoriteModels: [], recentModels: [] })
  })

  afterEach(() => {
    stop?.()
    stop = undefined
  })

  test("writes the user's first favourite instead of dropping it", () => {
    // Regression: the watcher skipped the first change it saw, which is the user's
    // only change whenever hydration left the store as it was.
    stop = startModelPrefsAutoSave()

    useUIStore.getState().toggleFavoriteModel("defai", "deepseek-flash")

    expect(updateDesktopSettings).toHaveBeenCalledTimes(1)
    expect(updateDesktopSettings.mock.calls[0][0]).toMatchObject({
      favoriteModels: [{ providerID: "defai", modelID: "deepseek-flash" }],
    })
  })

  test("writes nothing while the stored preferences stay as the app had them", () => {
    stop = startModelPrefsAutoSave()

    // Hydration applying the same values produces no store change at all.
    useUIStore.setState({ favoriteModels: [], recentModels: [] })

    expect(updateDesktopSettings).not.toHaveBeenCalled()
  })

  test("keeps writing changes that arrive after hydration replaced the values", () => {
    stop = startModelPrefsAutoSave()

    useUIStore.setState({ favoriteModels: [{ providerID: "defai", modelID: "deepseek-flash" }] })
    expect(updateDesktopSettings).toHaveBeenCalledTimes(1)

    updateDesktopSettings.mockClear()
    useUIStore.getState().toggleFavoriteModel("claude-code", "claude-sonnet")

    expect(updateDesktopSettings).toHaveBeenCalledTimes(1)
    expect(updateDesktopSettings.mock.calls[0][0]).toMatchObject({
      favoriteModels: [
        { providerID: "claude-code", modelID: "claude-sonnet" },
        { providerID: "defai", modelID: "deepseek-flash" },
      ],
    })
  })

  test("queues a favourite removal while the earlier write is still pending", async () => {
    stop = startModelPrefsAutoSave()
    const firstSave = Promise.withResolvers<void>()
    updateDesktopSettings.mockReturnValueOnce(firstSave.promise)

    useUIStore.getState().toggleFavoriteModel("defai", "deepseek-flash")
    useUIStore.getState().toggleFavoriteModel("defai", "deepseek-flash")

    expect(updateDesktopSettings).toHaveBeenNthCalledWith(1, {
      favoriteModels: [{ providerID: "defai", modelID: "deepseek-flash" }],
    })
    expect(updateDesktopSettings).toHaveBeenNthCalledWith(2, { favoriteModels: [] })
    firstSave.resolve()
  })

  test("persists recents separately from favourites", () => {
    stop = startModelPrefsAutoSave()
    const recentModels = [{ providerID: "defai", modelID: "deepseek-flash" }]

    useUIStore.setState({ recentModels })

    expect(updateDesktopSettings).toHaveBeenCalledExactlyOnceWith({ recentModels })
  })
})
