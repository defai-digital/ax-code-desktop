import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"

const { saveMock } = vi.hoisted(() => ({
  saveMock: vi.fn<() => Promise<Partial<import("./desktop").DesktopSettings> | null>>(async () => null),
}))

vi.mock("@/contexts/runtimeAPIRegistry", () => ({
  getRegisteredRuntimeAPIs: () => ({
    settings: {
      load: vi.fn(async () => null),
      save: saveMock,
    },
  }),
}))
vi.mock("@/components/ui", () => ({ toast: { error: vi.fn(), success: vi.fn() } }))
vi.mock("@/lib/i18n/store", () => ({ useI18nStore: { getState: () => ({ dictionary: {} }) }, formatMessage: () => "" }))

// Exercise the shared settings queue and its unload listeners without mocking persistence.
let useUIStore: typeof import("@/stores/useUIStore").useUIStore

describe("appearance autosave with the real persistence module", () => {
  beforeEach(async () => {
    vi.resetModules()
    vi.useFakeTimers()
    saveMock.mockClear()
    ;({ useUIStore } = await import("@/stores/useUIStore"))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  test.each(["visibilitychange", "pagehide"])("flushes a debounced appearance change on %s", async (event) => {
    const { startAppearanceAutoSave } = await import("./appearanceAutoSave")
    useUIStore.getState().setFontSize(140)
    startAppearanceAutoSave()

    useUIStore.getState().setFontSize(160)
    expect(saveMock).not.toHaveBeenCalled()

    if (event === "visibilitychange") {
      const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden")
      document.dispatchEvent(new Event(event))
      visibility.mockRestore()
    } else {
      window.dispatchEvent(new Event(event))
    }

    expect(saveMock).toHaveBeenCalledWith(expect.objectContaining({ fontSize: 160 }))
  })

  test("keeps a new appearance change when an earlier settings save returns an old snapshot", async () => {
    const { updateDesktopSettings } = await import("./persistence")
    const { startAppearanceAutoSave } = await import("./appearanceAutoSave")
    useUIStore.getState().setShowReasoningTraces(false)
    startAppearanceAutoSave()
    const response = Promise.withResolvers<{ showReasoningTraces: boolean }>()
    saveMock.mockReturnValueOnce(response.promise)
    const olderSave = updateDesktopSettings({ terminalFontSize: 15 })
    await vi.advanceTimersByTimeAsync(200)
    expect(saveMock).toHaveBeenCalledWith({ terminalFontSize: 15 })

    useUIStore.getState().setShowReasoningTraces(true)
    response.resolve({ showReasoningTraces: false })
    await olderSave

    expect(useUIStore.getState().showReasoningTraces).toBe(true)
    await vi.advanceTimersByTimeAsync(200)
    expect(saveMock).toHaveBeenLastCalledWith({ showReasoningTraces: true })
  })

  test("keeps a new model favourite when an earlier settings save returns an old list", async () => {
    const { updateDesktopSettings } = await import("./persistence")
    const { startModelPrefsAutoSave } = await import("./modelPrefsAutoSave")
    useUIStore.setState({ favoriteModels: [], recentModels: [] })
    const stop = startModelPrefsAutoSave()
    const response = Promise.withResolvers<{ favoriteModels: [] }>()
    saveMock.mockReturnValueOnce(response.promise)
    const olderSave = updateDesktopSettings({ terminalFontSize: 15 })
    await vi.advanceTimersByTimeAsync(200)
    expect(saveMock).toHaveBeenCalledWith({ terminalFontSize: 15 })

    try {
      useUIStore.getState().toggleFavoriteModel("provider", "model")
      response.resolve({ favoriteModels: [] })
      await olderSave

      const favourite = { providerID: "provider", modelID: "model" }
      expect(useUIStore.getState().favoriteModels).toEqual([favourite])
      await vi.advanceTimersByTimeAsync(200)
      expect(saveMock).toHaveBeenLastCalledWith({ favoriteModels: [favourite] })
    } finally {
      stop()
    }
  })
})
