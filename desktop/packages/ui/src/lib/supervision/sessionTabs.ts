import type { SupervisionRow } from "./rows"

export interface SessionTab {
  /** The root session this tab opens. */
  row: SupervisionRow
  /** Stored ids shown by this tab: the root and any of its subagent sessions that were visited. */
  ids: string[]
}

/**
 * Append a session to the open tabs. An open tab keeps its position. Past the limit, the least recently
 * visited tab gives way, never the one being opened. Returns the same array when nothing changes.
 */
export function addOpenTab(
  openTabIds: string[],
  sessionId: string,
  recentSessionIds: readonly string[],
  limit: number,
): string[] {
  if (!sessionId || openTabIds.includes(sessionId)) return openTabIds
  const kept = [...openTabIds]
  while (kept.length >= limit) {
    const age = (id: string) => {
      const index = recentSessionIds.indexOf(id)
      return index === -1 ? Number.POSITIVE_INFINITY : index
    }
    let oldest = 0
    for (let index = 1; index < kept.length; index += 1) if (age(kept[index]) > age(kept[oldest])) oldest = index
    kept.splice(oldest, 1)
  }
  return [...kept, sessionId]
}

/**
 * The tabs to draw. A subagent session folds into its root, as it does everywhere else in supervision. An id with
 * no row is still loading, or its session was archived or deleted: it has no tab now and keeps its place if it returns.
 */
export function resolveSessionTabs(openTabIds: readonly string[], rows: readonly SupervisionRow[]): SessionTab[] {
  const tabs: SessionTab[] = []
  for (const id of openTabIds) {
    const row = rows.find((item) => item.sessionId === id || item.treeSessionIds.includes(id))
    if (!row) continue
    const existing = tabs.find((tab) => tab.row.sessionId === row.sessionId)
    if (existing) existing.ids.push(id)
    else tabs.push({ row, ids: [id] })
  }
  return tabs
}

export function isSessionTabActive(tab: SessionTab, currentSessionId: string | null): boolean {
  return (
    currentSessionId !== null &&
    (tab.row.sessionId === currentSessionId || tab.row.treeSessionIds.includes(currentSessionId))
  )
}

/** The tab to show after closing the one at `index`: the next one, or the previous when it was last. */
export function neighbourTab(tabs: readonly SessionTab[], index: number): SessionTab | null {
  return tabs[index + 1] ?? tabs[index - 1] ?? null
}
