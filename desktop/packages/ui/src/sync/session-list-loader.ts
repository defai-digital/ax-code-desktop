import type { AxCodeClient } from "@defai-digital/ax-code-sdk/v2/client"
import type { StoreApi } from "zustand"
import type { DirectoryStore } from "./child-store"
import { getProtectedSessionCacheIds } from "./session-cache"
import { getPendingSessionLoadIds } from "./session-load-cache"
import { mergeSessionListPage } from "./session-list-merge"
import { haveEquivalentSyncSnapshots } from "./snapshot-equality"

const ROOT_PAGE_SIZE = 50
const refreshes = new WeakMap<
  StoreApi<DirectoryStore>,
  { nextRequest: number; lastApplied: number; pendingRemovals: Set<Set<string>> }
>()

// A removal can arrive before the list has ever seen the session. Remember it only
// for requests already in flight; the next read can discover a later unarchive.
export function noteRemovalDuringSessionListRefresh(store: StoreApi<DirectoryStore>, sessionId: string) {
  const refresh = refreshes.get(store)
  if (!refresh) return
  for (const removals of refresh.pendingRemovals) removals.add(sessionId)
}

interface SessionListLoaderInput {
  sdk: AxCodeClient
  directory: string
  store: StoreApi<DirectoryStore>
  signal?: AbortSignal
  preserveEmptyWarmup?: boolean
  getViewedSessionId?: () => string
}

export async function refreshDirectorySessionList({
  sdk,
  directory,
  store,
  signal,
  preserveEmptyWarmup,
  getViewedSessionId,
}: SessionListLoaderInput) {
  let refresh = refreshes.get(store)
  if (!refresh) {
    refresh = { nextRequest: 0, lastApplied: 0, pendingRemovals: new Set() }
    refreshes.set(store, refresh)
  }
  const request = ++refresh.nextRequest
  const before = store.getState()
  const warmingUp = preserveEmptyWarmup || before.status !== "complete"
  const knownBeforeRequest = new Map(before.session.map((session) => [session.id, session]))
  const removals = new Set<string>()
  refresh.pendingRemovals.add(removals)
  try {
    const result = await sdk.session.list({ directory, roots: true, limit: ROOT_PAGE_SIZE }, { signal })
    if (signal?.aborted || request < refresh.lastApplied) return
    if (result.error) {
      const status = result.response?.status
      // Bootstrap retry also recognizes transport failures by message when no HTTP status exists.
      const rawError: unknown = result.error
      const message =
        typeof rawError === "object" && rawError !== null && "message" in rawError
          ? String(rawError.message)
          : String(rawError)
      const wrapped = new Error(`session.list failed${status ? ` (${status})` : ""}: ${message}`)
      if (status !== undefined) Object.assign(wrapped, { status })
      throw wrapped
    }
    const data = result.data
    if (!data) return
    const rootPage = data.filter((session) => !!session?.id)
    const current = store.getState()
    // During startup, HTTP can be empty while events have already populated the store.
    if (warmingUp && rootPage.length === 0 && current.session.length > 0) return
    let retainOutsidePage: Set<string> | undefined
    if (data.length >= ROOT_PAGE_SIZE) {
      retainOutsidePage = getProtectedSessionCacheIds(current)
      for (const sessionId of getPendingSessionLoadIds(directory)) retainOutsidePage.add(sessionId)
      const viewedSessionId = getViewedSessionId?.()
      if (viewedSessionId) retainOutsidePage.add(viewedSessionId)
    }
    const sessions = mergeSessionListPage(rootPage, current.session, {
      knownBeforeRequest,
      removedDuringRequest: removals,
      retainOutsidePage,
    }).filter((session) => !session.time?.archived)
    const sessionTotal = sessions.reduce((total, session) => total + (session.parentID ? 0 : 1), 0)
    const unchanged =
      sessions.length === current.session.length &&
      sessions.every((session, index) => haveEquivalentSyncSnapshots(session, current.session[index]))
    refresh.lastApplied = request
    if (unchanged && current.sessionTotal === sessionTotal && current.limit === ROOT_PAGE_SIZE) return
    store.setState({
      session: unchanged ? current.session : sessions,
      sessionTotal,
      limit: ROOT_PAGE_SIZE,
    })
  } finally {
    refresh.pendingRemovals.delete(removals)
  }
}
