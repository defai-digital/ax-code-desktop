import type { AxCodeClient, Session } from "@defai-digital/ax-code-sdk/v2/client"
import type { StoreApi } from "zustand"
import { Binary } from "./binary"
import type { DirectoryStore } from "./child-store"
import { getProtectedSessionCacheIds } from "./session-cache"
import { getPendingSessionLoadIds } from "./session-load-cache"
import { mergeSessionListPage } from "./session-list-merge"
import { haveEquivalentSyncSnapshots } from "./snapshot-equality"

const ROOT_PAGE_SIZE = 50
interface PendingRefresh {
  knownBeforeRequest: Map<string, Session>
  removedDuringRequest: Set<string>
}

const refreshes = new WeakMap<
  StoreApi<DirectoryStore>,
  { nextRequest: number; lastApplied: number; pending: Map<number, PendingRefresh> }
>()
interface OptimisticRemoval {
  count: number
  suppressed?: Session
}

const optimisticRemovals = new WeakMap<StoreApi<DirectoryStore>, Map<string, OptimisticRemoval>>()

// A removal can arrive before the list has ever seen the session. Remember it only
// for requests already in flight; the next read can discover a later unarchive.
export function noteRemovalDuringSessionListRefresh(store: StoreApi<DirectoryStore>, sessionId: string) {
  const removal = optimisticRemovals.get(store)?.get(sessionId)
  if (removal) removal.suppressed = undefined
  const refresh = refreshes.get(store)
  if (!refresh) return
  for (const request of refresh.pending.values()) request.removedDuringRequest.add(sessionId)
}

export function trackOptimisticSessionListRemoval(store: StoreApi<DirectoryStore>, sessionId: string) {
  let active = optimisticRemovals.get(store)
  if (!active) {
    active = new Map()
    optimisticRemovals.set(store, active)
  }
  const removals = active
  const removal = removals.get(sessionId) ?? { count: 0 }
  removal.count += 1
  removals.set(sessionId, removal)
  return (confirmed: boolean) => {
    // A confirmed mutation invalidates pages requested before it finished, even
    // if the runtime's lifecycle event never arrives in this renderer.
    if (confirmed) noteRemovalDuringSessionListRefresh(store, sessionId)
    removal.count -= 1
    if (removal.count > 0) return
    removals.delete(sessionId)
    const session = removal.suppressed
    if (!session) return

    const current = store.getState()
    const position = Binary.search(current.session, sessionId, (entry) => entry.id)
    if (position.found) return
    // A page may have found this row while the action was pending, before
    // there was anything in the child cache for the action itself to restore.
    for (const pending of refreshes.get(store)?.pending.values() ?? []) {
      if (!pending.knownBeforeRequest.has(sessionId)) pending.knownBeforeRequest.set(sessionId, session)
    }
    const sessions = [...current.session]
    sessions.splice(position.index, 0, session)
    store.setState({ session: sessions, sessionTotal: current.sessionTotal + (session.parentID ? 0 : 1) })
  }
}

function rebasePendingRefresh(
  baseline: Map<string, Session>,
  before: Map<string, Session>,
  after: Map<string, Session>,
) {
  // A newer request must not mistake changes made by an older HTTP page for
  // live events. Keep the original baseline wherever a live change did occur.
  for (const [id, session] of after) {
    const previous = before.get(id)
    if (previous !== session && baseline.get(id) === previous) baseline.set(id, session)
  }
  for (const [id, session] of before) {
    if (!after.has(id) && baseline.get(id) === session) baseline.delete(id)
  }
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
    refresh = { nextRequest: 0, lastApplied: 0, pending: new Map() }
    refreshes.set(store, refresh)
  }
  const request = ++refresh.nextRequest
  const before = store.getState()
  const warmingUp = preserveEmptyWarmup || before.status !== "complete"
  const pending: PendingRefresh = {
    knownBeforeRequest: new Map(before.session.map((session) => [session.id, session])),
    removedDuringRequest: new Set(),
  }
  refresh.pending.set(request, pending)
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
    const active = optimisticRemovals.get(store)
    if (active?.size) {
      // A full page can omit a still-busy root. Preserve the same rollback
      // row the normal merge would keep outside that page.
      for (const [id, removal] of active) {
        if (!retainOutsidePage?.has(id)) removal.suppressed = undefined
      }
      for (const session of rootPage) {
        const removal = active.get(session.id)
        if (removal) {
          removal.suppressed =
            pending.removedDuringRequest.has(session.id) || session.time?.archived ? undefined : session
        }
      }
      for (const id of active.keys()) pending.removedDuringRequest.add(id)
    }
    const sessions = mergeSessionListPage(rootPage, current.session, {
      ...pending,
      retainOutsidePage,
    }).filter((session) => !session.time?.archived)
    const sessionTotal = sessions.reduce((total, session) => total + (session.parentID ? 0 : 1), 0)
    const unchanged =
      sessions.length === current.session.length &&
      sessions.every((session, index) => haveEquivalentSyncSnapshots(session, current.session[index]))
    refresh.lastApplied = request
    if (unchanged && current.sessionTotal === sessionTotal && current.limit === ROOT_PAGE_SIZE) return
    if (!unchanged && refresh.nextRequest > request) {
      const before = new Map(current.session.map((session) => [session.id, session]))
      const after = new Map(sessions.map((session) => [session.id, session]))
      for (const [id, newer] of refresh.pending) {
        if (id > request) rebasePendingRefresh(newer.knownBeforeRequest, before, after)
      }
    }
    store.setState({
      session: unchanged ? current.session : sessions,
      sessionTotal,
      limit: ROOT_PAGE_SIZE,
    })
  } finally {
    refresh.pending.delete(request)
  }
}
