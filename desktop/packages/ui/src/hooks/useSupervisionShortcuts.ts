import React from "react"

import { useSupervisionRows } from "@/hooks/useSupervisionRows"
import { eventMatchesShortcut, getEffectiveShortcutCombo } from "@/lib/shortcuts"
import { openSupervisedSession } from "@/lib/supervision/openSession"
import {
  readShortcutGuardInput,
  supervisionShortcutAllowed,
  type SupervisionShortcutKind,
} from "@/lib/supervision/shortcutGuard"
import { nextNeedsHumanSession } from "@/lib/supervision/sessionState"
import { resolveSessionTabs } from "@/lib/supervision/sessionTabs"
import { useSupervisionStore } from "@/stores/useSupervisionStore"
import { useUIStore } from "@/stores/useUIStore"
import { useSessionUIStore } from "@/sync/session-ui-store"

/**
 * Every supervision shortcut is handled here and only flips supervision state or opens a session, so the
 * surfaces that react to that state never register key handlers of their own.
 */
export function useSupervisionShortcuts(): void {
  const rows = useSupervisionRows()
  const rowsRef = React.useRef(rows)
  rowsRef.current = rows
  const shortcutOverrides = useUIStore((state) => state.shortcutOverrides)

  React.useEffect(() => {
    const combo = (id: string) => getEffectiveShortcutCombo(id, shortcutOverrides)
    const openById = (sessionId: string | null) => {
      if (!sessionId) return
      const row = rowsRef.current.find((item) => item.sessionId === sessionId)
      openSupervisedSession({ sessionId, projectId: row?.projectId ?? null, directory: row?.directory ?? null })
    }
    const stepHistory = (delta: -1 | 1) => {
      const known = new Set(rowsRef.current.map((row) => row.sessionId))
      openById(useSupervisionStore.getState().stepNavHistory(delta, (id) => known.has(id)))
    }
    // The strip shows nothing below two tabs, so its keys do nothing there either and stay free for other handlers.
    const tabAt = (index: number) => {
      if (useUIStore.getState().isMobile) return null
      const tabs = resolveSessionTabs(useSupervisionStore.getState().openTabIds, rowsRef.current)
      return tabs.length > 1 ? (tabs[index] ?? null) : null
    }
    const actions: Array<{
      id: string
      kind: SupervisionShortcutKind
      available?: () => boolean
      run: () => void
    }> = [
      {
        id: "open_mission_control",
        kind: "open-surface",
        run: () => useSupervisionStore.getState().toggleMissionControl(),
      },
      {
        id: "open_quick_dispatch",
        kind: "open-surface",
        run: () => useSupervisionStore.getState().setQuickDispatchOpen(true),
      },
      {
        id: "open_command_palette_alt",
        kind: "open-surface",
        run: () => {
          const ui = useUIStore.getState()
          ui.setCommandPaletteSearchMode(false)
          ui.toggleCommandPalette()
        },
      },
      {
        id: "next_needs_you",
        kind: "navigate",
        run: () => openById(nextNeedsHumanSession(rowsRef.current, useSessionUIStore.getState().currentSessionId)),
      },
      { id: "session_back", kind: "navigate", run: () => stepHistory(-1) },
      { id: "session_forward", kind: "navigate", run: () => stepHistory(1) },
      // A number key with the modifier edits nothing, so unlike the arrow keys these also work from the composer.
      ...Array.from({ length: 9 }, (_, index) => ({
        id: `switch_tab_${index + 1}`,
        kind: "open-surface" as const,
        available: () => tabAt(index) !== null,
        run: () => openById(tabAt(index)?.row.sessionId ?? null),
      })),
    ]
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return
      const action = actions.find((candidate) => eventMatchesShortcut(event, combo(candidate.id)))
      if (!action || !supervisionShortcutAllowed(action.kind, readShortcutGuardInput(event))) return
      if (action.available && !action.available()) return
      event.preventDefault()
      event.stopPropagation()
      action.run()
    }
    // Capture phase, so the return-stack keys reach us before views that bind mod+alt+arrows themselves.
    window.addEventListener("keydown", handleKeyDown, true)
    return () => window.removeEventListener("keydown", handleKeyDown, true)
  }, [shortcutOverrides])
}

/**
 * Records which session the user is looking at: the back/forward history and the most-recent list on
 * arrival, and the time they left on departure, which the "since you left" strip compares against. `openTabs` also
 * gives the session a tab, for the window that shows the tab strip.
 */
export function useSessionVisitTracking(options: { openTabs: boolean }): void {
  const { openTabs } = options
  const currentSessionId = useSessionUIStore((state) => state.currentSessionId)
  const previousRef = React.useRef<string | null>(null)

  React.useEffect(() => {
    const supervision = useSupervisionStore.getState()
    const previous = previousRef.current
    if (previous && previous !== currentSessionId) supervision.markSessionViewed(previous)
    if (currentSessionId) {
      supervision.pushNavHistory(currentSessionId)
      supervision.recordSessionVisit(currentSessionId)
      if (openTabs) supervision.openTab(currentSessionId)
    }
    previousRef.current = currentSessionId
  }, [currentSessionId, openTabs])

  React.useEffect(() => {
    const markCurrent = () => {
      const current = previousRef.current
      if (current && document.visibilityState === "hidden") useSupervisionStore.getState().markSessionViewed(current)
    }
    document.addEventListener("visibilitychange", markCurrent)
    return () => document.removeEventListener("visibilitychange", markCurrent)
  }, [])
}
