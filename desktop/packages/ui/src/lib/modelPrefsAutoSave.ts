import { useUIStore } from "@/stores/useUIStore"
import { updateDesktopSettings } from "@/lib/persistence"
import type { DesktopSettings } from "@/lib/desktop"
import { toast } from "@/components/ui"
import { useI18nStore, formatMessage } from "@/lib/i18n/store"

type ModelRef = { providerID: string; modelID: string }

const refsEqual = (a: ModelRef[], b: ModelRef[]): boolean => {
  if (a === b) return true
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i += 1) {
    if (a[i]?.providerID !== b[i]?.providerID) return false
    if (a[i]?.modelID !== b[i]?.modelID) return false
  }
  return true
}

export const startModelPrefsAutoSave = () => {
  if (typeof window === "undefined") {
    return () => {}
  }

  return useUIStore.subscribe((state, previous) => {
    const changes: Partial<DesktopSettings> = {}
    if (!refsEqual(state.favoriteModels, previous.favoriteModels)) {
      changes.favoriteModels = state.favoriteModels
    }
    if (!refsEqual(state.recentModels, previous.recentModels)) {
      changes.recentModels = state.recentModels
    }
    if (Object.keys(changes).length === 0) return

    // Let the shared persistence queue debounce the save. It needs the
    // new preferences immediately to guard against stale save responses.
    void updateDesktopSettings(changes).catch((error) => {
      console.warn("Failed to auto-save model preferences:", error)
      toast.error(formatMessage(useI18nStore.getState().dictionary, "settings.toast.saveFailed"), {
        id: "model-prefs-auto-save-failed",
      })
    })
  })
}
