/* eslint-disable react-refresh/only-export-components */
import React, { createContext, useContext, useEffect, useRef, useCallback, useMemo } from "react"
import type { Event, Message, Part } from "@defai-digital/ax-code-sdk/v2/client"
import type { Session } from "@defai-digital/ax-code-sdk/v2"
import type { StoreApi } from "zustand"
import { useStore } from "zustand"
import type { AxCodeClient } from "@defai-digital/ax-code-sdk/v2/client"
import { Binary } from "./binary"
import { blockingRequestStamp, blockingRequestStampFloor } from "./blocking-request-events"
import { createEventPipeline } from "./event-pipeline"
import { applyPartDeltaBatch } from "./part-delta-batch"
import { subscribeSessionMessageRecords } from "./session-message-subscription"
import { buildSessionMessageRecordsSnapshot, type SessionMessageRecordsSnapshot } from "./session-message-records"
import { createUserMessageHistorySelector } from "./user-message-history"
export { buildSessionMessageRecordsSnapshot } from "./session-message-records"
import { reduceGlobalEvent, applyGlobalProject, applyDirectoryEvent, prepareEventDraft } from "./event-reducer"
import { applySessionLifecycleEventToGlobalStore } from "./global-session-events"
import {
  createEventRoutingIndex,
  EMPTY_MESSAGES,
  findSessionInChildStores,
  getMessageIdFromPayload,
  getSessionIdFromPayload,
  ingestDirectoryStateIntoRoutingIndex,
  removeIndexedDirectory,
  resolveDirectoryFromRoutingIndex,
  setIndexedSessionDirectory,
  setIndexedSessionMessages,
  updateRoutingIndexFromEvent,
  type EventRoutingIndex,
} from "./event-routing"
import { haveEquivalentSyncSnapshots } from "./snapshot-equality"
import { noteRemovalDuringSessionListRefresh, refreshDirectorySessionList } from "./session-list-loader"
import { createExternalSessionPoller, isExternalSessionStatus } from "./external-session-poller"
import { noteServerSessionStatus, serverSessionStatusStampFloor } from "./session-status-events"
import { ingestSessionGoalEvent, noteSessionGoalRecovery } from "./session-goal-ingress"

// A rebuilt directory store holds root sessions only; when a child session record is missing at
// the moment it goes idle, the global lifecycle index still knows its parent.
const findGlobalSessionParentId = (sessionID: string): string | null => {
  if (!sessionID) return null
  const global = useGlobalSessionsStore.getState()
  const entry = [...global.activeSessions, ...global.archivedSessions].find((item) => item.id === sessionID)
  return (entry as { parentID?: string | null } | undefined)?.parentID ?? null
}
import { createMaterializationQueue } from "./session-materialization-queue"
import { useGlobalSyncStore } from "./global-sync-store"
import { createPendingToastTracker, pendingToastId } from "./pendingToastTracker"
import { ChildStoreManager, type DirectoryStore } from "./child-store"
import { useI18nStore, formatMessage } from "@/lib/i18n/store"
import { ingestScheduledTaskRuntimeEvent, isScheduledTaskRuntimeEventType } from "@/lib/scheduledTaskEvents"
import { ingestHookCompletedEvent } from "@/stores/useHookActivityStore"
import {
  aggregateLiveSessions,
  aggregateLiveSessionStatuses,
  areSessionListsEquivalent,
  areStatusMapsEquivalent,
  findLiveSession,
  findLiveSessionStatus,
} from "./live-aggregate"
import {
  createLiveSnapshotMemo,
  getPermissionSliceDeps,
  getQuestionSliceDeps,
  getSessionSliceDeps,
  getSessionStatusSliceDeps
} from "./live-selector-memo"
import { bootstrapGlobal, bootstrapDirectory } from "./bootstrap"
import { retry } from "./retry"
import { updateStreamingState } from "./streaming"
import { setActionRefs } from "./session-actions"
import { setSyncRefs } from "./sync-refs"
import { stripMessageDiffSnapshots, stripSessionDiffSnapshots } from "./sanitize"
import { syncDebug } from "./debug"
import {
  getReconnectCandidateSessionIds,
  resolveResyncedSessionStatus,
  hasCompletedAssistantReply,
  pickApplicableResyncedStatuses,
} from "./reconnect-recovery"
import { axCodeClient } from "@/lib/ax-code/client"
import { usePermissionStore } from "@/stores/permissionStore"
import { useConfigStore } from "@/stores/useConfigStore"
import { useProjectsStore } from "@/stores/useProjectsStore"
import { useGitStore } from "@/stores/useGitStore"
import { clearSnippetsDirectoryCache } from "@/stores/useSnippetsStore"
import { getProjectPathIdentityKey } from "@/lib/projectResolution"
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore"
import { useCommandsStore } from "@/stores/useCommandsStore"
import { useTodosPersistStore } from "@/stores/useTodosPersistStore"
import { toast } from "@/components/ui"
import { appendNotification, clearSessionErrorsBefore } from "./notification-store"
import { HIGH_TOUCH_SOFT_LIMIT } from "@/lib/supervision/sessionState"
import { useSupervisionStore } from "@/stores/useSupervisionStore"
import { useMessageQueueStore } from "@/stores/messageQueueStore"
import { noteSessionRunStatus, takeSessionRunStartedAt } from "./run-start-tracker"
import { markSessionRunEnded } from "./run-state-store"
import type { State } from "./types"
import type { SessionStatus } from "@defai-digital/ax-code-sdk/v2/client"
import type { PermissionRequest } from "@/types/permission"
import type { QuestionRequest } from "@/types/question"
import type { SessionMessageRecord } from "@/types/sessionMessages"
import * as sessionActions from "./session-actions"
import { getSessionMaterializationStatus, materializeSessionSnapshots } from "./materialization"
import { retainSessionLoad, clearSessionLoadState } from "./session-load-cache"
import { setSessionPrefetch } from "./session-prefetch-cache"
import { useSessionUIStore } from "./session-ui-store"

// ---------------------------------------------------------------------------
// Context
// ---------------------------------------------------------------------------

type SyncSystem = {
  childStores: ChildStoreManager
  sdk: AxCodeClient
  directory: string
}

const SYNC_CONTEXT_GLOBAL_KEY = "__openchamber_sync_context__"
type SyncGlobal = typeof globalThis & {
  [SYNC_CONTEXT_GLOBAL_KEY]?: React.Context<SyncSystem | null>
}

const syncGlobal = globalThis as SyncGlobal
const SyncContext = syncGlobal[SYNC_CONTEXT_GLOBAL_KEY] ?? createContext<SyncSystem | null>(null)
syncGlobal[SYNC_CONTEXT_GLOBAL_KEY] = SyncContext

function useSyncSystem() {
  const ctx = useContext(SyncContext)
  if (!ctx) throw new Error("useSyncSystem must be used within <SyncProvider>")
  return ctx
}

function getLiveStates(childStores: ChildStoreManager): State[] {
  return Array.from(childStores.children.values(), (store) => store.getState())
}

function useLiveSyncSelector<T>(
  selector: (states: State[]) => T,
  isEqual: (left: T, right: T) => boolean = Object.is,
  getDeps?: (states: State[]) => readonly unknown[],
): T {
  const { childStores } = useSyncSystem()

  const getSnapshot = useMemo(() => {
    const memo = createLiveSnapshotMemo({ selector, isEqual, getDeps })
    return () => memo(getLiveStates(childStores))
  }, [childStores, isEqual, selector, getDeps])

  return React.useSyncExternalStore(
    useCallback((notify) => childStores.subscribeAll(notify), [childStores]),
    getSnapshot,
    getSnapshot,
  )
}

// ---------------------------------------------------------------------------
// Event handler — applies one SSE event at a time to the live store.
// Each event reads live state, creates a shallow draft, applies, writes back.
// React 18 batches synchronous setState calls automatically.
// ---------------------------------------------------------------------------

/** Read status for a session across all directories */
export function useGlobalSessionStatus(sessionId: string): SessionStatus | undefined {
  return useLiveSyncSelector(
    useCallback((states) => findLiveSessionStatus(states, sessionId), [sessionId]),
    Object.is,
    getSessionStatusSliceDeps,
  )
}

/** Read all session statuses (for sidebar) */
export function useAllSessionStatuses(): Record<string, SessionStatus> {
  return useLiveSyncSelector(
    useCallback((states) => aggregateLiveSessionStatuses(states), []),
    areStatusMapsEquivalent,
    getSessionStatusSliceDeps,
  )
}

export function useAllLiveSessions(): Session[] {
  return useLiveSyncSelector(
    useCallback((states) => aggregateLiveSessions(states), []),
    areSessionListsEquivalent,
    getSessionSliceDeps,
  )
}

const EMPTY_PENDING_PERMISSION_SESSIONS: ReadonlySet<string> = new Set()

const arePendingPermissionSetsEquivalent = (left: ReadonlySet<string>, right: ReadonlySet<string>): boolean => {
  if (left === right) return true
  if (left.size !== right.size) return false
  for (const id of left) {
    if (!right.has(id)) return false
  }
  return true
}

/** Ids of sessions with at least one pending permission request, across all directories */
export function usePendingPermissionSessionIds(): ReadonlySet<string> {
  return useLiveSyncSelector(
    useCallback((states) => {
      let result: Set<string> | null = null
      for (const state of states) {
        for (const [sessionID, requests] of Object.entries(state.permission ?? {})) {
          if (requests && requests.length > 0) {
            ;(result ??= new Set()).add(sessionID)
          }
        }
      }
      return result ?? EMPTY_PENDING_PERMISSION_SESSIONS
    }, []),
    arePendingPermissionSetsEquivalent,
    getPermissionSliceDeps,
  )
}

const EMPTY_PENDING_QUESTION_SESSIONS: ReadonlySet<string> = new Set()

/** Ids of sessions with at least one pending question, across all directories. */
export function usePendingQuestionSessionIds(): ReadonlySet<string> {
  return useLiveSyncSelector(
    useCallback((states) => {
      let result: Set<string> | null = null
      for (const state of states) {
        for (const [sessionID, requests] of Object.entries(state.question ?? {})) {
          if (requests && requests.length > 0) {
            ;(result ??= new Set()).add(sessionID)
          }
        }
      }
      return result ?? EMPTY_PENDING_QUESTION_SESSIONS
    }, []),
    arePendingPermissionSetsEquivalent,
    getQuestionSliceDeps,
  )
}

export type PendingRequestEntry =
  | { kind: "permission"; sessionId: string; request: PermissionRequest }
  | { kind: "question"; sessionId: string; request: QuestionRequest }

const EMPTY_PENDING_REQUESTS: readonly PendingRequestEntry[] = []

const arePendingRequestListsEquivalent = (
  left: readonly PendingRequestEntry[],
  right: readonly PendingRequestEntry[],
): boolean => {
  if (left === right) return true
  if (left.length !== right.length) return false
  for (let index = 0; index < left.length; index += 1) {
    if (left[index].request !== right[index].request) return false
  }
  return true
}

const getPendingRequestSliceDeps = (states: readonly State[]): readonly unknown[] => [
  ...getPermissionSliceDeps(states),
  ...getQuestionSliceDeps(states),
]

/** Every pending permission and question across all directories, permissions first. */
export function useAllPendingRequests(): readonly PendingRequestEntry[] {
  return useLiveSyncSelector(
    useCallback((states) => {
      let result: PendingRequestEntry[] | null = null
      for (const state of states) {
        for (const [sessionId, requests] of Object.entries(state.permission ?? {})) {
          for (const request of requests ?? []) (result ??= []).push({ kind: "permission", sessionId, request })
        }
      }
      for (const state of states) {
        for (const [sessionId, requests] of Object.entries(state.question ?? {})) {
          for (const request of requests ?? []) (result ??= []).push({ kind: "question", sessionId, request })
        }
      }
      return result ?? EMPTY_PENDING_REQUESTS
    }, []),
    arePendingRequestListsEquivalent,
    getPendingRequestSliceDeps,
  )
}

// Boot debounce — suppresses redundant refresh/re-bootstrap events during startup.
let bootingRoot = false
let bootedAt = 0
const BOOT_DEBOUNCE_MS = 1500
const RECONNECT_MESSAGE_LIMIT = 30
const SESSION_MATERIALIZATION_MESSAGE_LIMIT = 30
const RECONNECT_SKIP_PARTS = new Set(["patch", "step-start", "step-finish"])
const ACTIVE_SESSION_WATCHDOG_INTERVAL_MS = 5_000
const ACTIVE_SESSION_STATUS_POLL_INTERVAL_MS = 5_000
const requestSignature = (items: Array<{ id: string }> | undefined): string => {
  if (!items || items.length === 0) return ""
  return items
    .map((item) => item.id)
    .sort(cmp)
    .join("|")
}

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

// ---------------------------------------------------------------------------
// Session materialization scheduler — when local message/part state is incomplete,
// fetch the canonical session snapshot and materialize messages and parts together.
// Tracked per-directory, deduplicated, and auto-expiring.
// ---------------------------------------------------------------------------

const SESSION_MATERIALIZATION_COOLDOWN_MS = 5_000
const materializationQueue = createMaterializationQueue()

const materializationKey = (directory: string, sessionID: string) => `${directory}:${sessionID}`

function enqueueSessionMaterialization(directory: string, sessionID: string, childStores: ChildStoreManager) {
  if (!directory || directory === "global" || !sessionID) return
  const k = materializationKey(directory, sessionID)
  if (!materializationQueue.shouldEnqueue(k, Date.now(), SESSION_MATERIALIZATION_COOLDOWN_MS)) return

  // The claim belongs to this request: a later one may supersede it, and then this request must not
  // write its older snapshot, nor clear the newer request's registration on the way out.
  const claim = materializationQueue.begin(k, Date.now())

  // Defer to next microtask so we don't hold up the current event batch
  void Promise.resolve().then(async () => {
    const store = childStores.getChild(directory)
    if (!store) {
      materializationQueue.finish(claim)
      return
    }
    try {
      await materializeSessionFromServer(directory, sessionID, store, () => materializationQueue.isCurrent(claim))
    } catch {
      // Transient failure — next SSE event or reconnect will catch up.
    } finally {
      materializationQueue.finish(claim)
    }
  })
}

/** Exposed for unit testing. Not part of the stable consumer surface. */
export async function materializeSessionFromServer(
  directory: string,
  sessionID: string,
  store: StoreApi<DirectoryStore>,
  isStillCurrent: () => boolean,
) {
  const lease = retainSessionLoad(directory, sessionID)
  try {
    const before = store.getState()
    // The server answers 409 when the request directory is not the session's own project, and a
    // session can be listed under a parent or sibling directory's store. The session record carries
    // the directory it was created in, so prefer it over the caller's guess.
    const ownDirectory = store.getState().session.find((s) => s.id === sessionID)?.directory
    const scopedClient = axCodeClient.getScopedSdkClient(ownDirectory || directory)
    // The SDK resolves with `{ data, error }` on non-2xx instead of throwing; surface it as an
    // Error inside retry() so warmup 5xx responses retry (instead of materializing a phantom
    // empty snapshot and cooling down for 5s) and permanent failures keep their status.
    const result = await retry(async () => {
      const response = await scopedClient.session.messages({
        sessionID,
        limit: SESSION_MATERIALIZATION_MESSAGE_LIMIT,
      })
      if (response.error || response.data === undefined) {
        const status = response.response?.status
        const error = new Error(`session.messages failed${status ? ` (${status})` : ""}`)
        if (status !== undefined) (error as Error & { status?: number }).status = status
        throw error
      }
      return response
    })
    const records = (result.data ?? []).filter((record: { info?: { id?: string } }) => !!record?.info?.id)
    if (records.length === 0) return
    // A newer request for this session started while this one was in flight: its answer is newer than
    // this one's, so neither the prefetch cursor nor the snapshot may be written from here.
    if (!isStillCurrent() || !lease.isCurrent()) return
    const cursor = result.response?.headers?.get?.("x-next-cursor") ?? undefined
    setSessionPrefetch({
      directory,
      sessionID,
      limit: records.length,
      cursor,
      complete: !cursor,
    })

    store.setState((state: DirectoryStore) => {
      const materialized = materializeSessionSnapshots(
        state,
        sessionID,
        records.map((record: { info: Message; parts?: Part[] }) => ({
          info: stripMessageDiffSnapshots(record.info),
          parts: record.parts ?? [],
        })),
        { skipPartTypes: RECONNECT_SKIP_PARTS, before },
      )
      if (!materialized.messagesChanged && !materialized.partsChanged) return state
      return { message: materialized.message, part: materialized.part }
    })
  } finally {
    lease.release()
  }
}

// Module-level refs for notification viewed check.
// Used to determine if user is currently viewing the session when a notification arrives.
let _activeDirectory = ""
let _activeSession = ""
const externallyViewedSessions = new Map<string, number>()
const EXTERNAL_VIEW_TTL_MS = 15_000

const viewedSessionKey = (directory: string, sessionId: string) => `${getProjectPathIdentityKey(directory) ?? directory}\n${sessionId}`

function pruneExternallyViewedSessions(now = Date.now()) {
  for (const [key, expiresAt] of externallyViewedSessions.entries()) {
    if (expiresAt <= now) {
      externallyViewedSessions.delete(key)
    }
  }
}
// The pending "an agent needs you" toasts. A key is dropped when its request is answered and when its session goes
// away, which a session deleted with a request outstanding never reports as an answer.
const pendingToasts = createPendingToastTracker({
  onDismiss: (kind, key) => {
    toast.dismiss(pendingToastId(kind, key))
    refreshPendingSummaryToast()
  },
})

// Past this many waiting requests a person cannot act on each toast, and a new one only adds noise: the rest are
// stood for by one summary toast whose count follows the queue, and which opens the Needs you list.
const PENDING_TOAST_LIMIT = HIGH_TOUCH_SOFT_LIMIT
const PENDING_SUMMARY_TOAST_ID = "pending-summary"

function refreshPendingSummaryToast() {
  const total = pendingToasts.total()
  if (total <= PENDING_TOAST_LIMIT) {
    toast.dismiss(PENDING_SUMMARY_TOAST_ID)
    return
  }
  const dictionary = useI18nStore.getState().dictionary
  toast.info(formatMessage(dictionary, "chat.pendingToast.summary.title", { count: total }), {
    id: PENDING_SUMMARY_TOAST_ID,
    description: formatMessage(dictionary, "chat.pendingToast.summary.description"),
    action: {
      label: formatMessage(dictionary, "chat.pendingToast.summary.action"),
      onClick: () => useSupervisionStore.getState().setNeedsYouPopoverOpen(true),
    },
  })
}

/** The request toast while the queue is short; past the limit, only the summary toast. */
const notifyPendingToast = (...args: Parameters<typeof toast.info>) => {
  if (pendingToasts.total() > PENDING_TOAST_LIMIT) {
    refreshPendingSummaryToast()
    return
  }
  toast.info(...args)
}

// A session that goes away — deleted, or archived, which `event-reducer` treats the same way — while a request is
// outstanding never reports the reply, so its keys stay for the life of the renderer and the toast points at a
// session that is gone. `session.deleted` carries `{ info }`, as does an archive.
const clearPendingToastsForGoneSession = (payload: Event) => {
  if (payload.type !== "session.deleted" && payload.type !== "session.updated") {
    return
  }
  const info = (payload.properties as { info?: { id?: string; time?: { archived?: number } } }).info
  if (!info?.id) {
    return
  }
  if (payload.type === "session.deleted" || typeof info.time?.archived === "number") {
    pendingToasts.clearSession(info.id)
  }
}

const getQuestionToastKey = (sessionID?: string, requestID?: string) => {
  if (!sessionID || !requestID) return null
  return `${sessionID}:${requestID}`
}

const getPermissionToastKey = (sessionID?: string, requestID?: string) => {
  if (!sessionID || !requestID) return null
  return `${sessionID}:${requestID}`
}

const openSessionFromToast = (sessionID: string, directory: string) => {
  useSessionUIStore.getState().setCurrentSession(sessionID, directory)
}

export function setActiveSession(directory: string, sessionId: string) {
  _activeDirectory = directory
  _activeSession = sessionId
}

/** Test seam: the session the notification path treats as being on screen. */
export function getActiveSessionRef(): { directory: string; sessionId: string } {
  return { directory: _activeDirectory, sessionId: _activeSession }
}

export function setExternallyViewedSession(directory: string, sessionId: string, viewed: boolean) {
  if (!directory || !sessionId) return
  const key = viewedSessionKey(directory, sessionId)
  if (!viewed) {
    externallyViewedSessions.delete(key)
    return
  }
  externallyViewedSessions.set(key, Date.now() + EXTERNAL_VIEW_TTL_MS)
}

function isViewedInCurrentSession(directory: string, sessionId?: string): boolean {
  if (!sessionId) return false
  if (sessionId === _activeSession && _activeDirectory) {
    const activeDirectoryKey = getProjectPathIdentityKey(_activeDirectory)
    if (activeDirectoryKey && getProjectPathIdentityKey(directory) === activeDirectoryKey) return true
  }
  pruneExternallyViewedSessions()
  return externallyViewedSessions.has(viewedSessionKey(directory, sessionId))
}

function isRecentBoot() {
  return bootingRoot || Date.now() - bootedAt < BOOT_DEBOUNCE_MS
}

function getViewedSessionMaterializationTarget(directory: string) {
  if (!_activeDirectory || !_activeSession) return null
  if (directory !== _activeDirectory) return null
  return {
    directory: _activeDirectory,
    sessionId: _activeSession,
  }
}

function toSessionStatus(
  status: Awaited<ReturnType<typeof axCodeClient.getSessionStatus>>[string],
): SessionStatus | undefined {
  if (!status) return undefined
  if (status.type === "idle" || status.type === "busy") {
    return { type: status.type }
  }
  if (
    status.type === "retry" &&
    typeof status.attempt === "number" &&
    typeof status.message === "string" &&
    typeof status.next === "number"
  ) {
    return {
      type: "retry",
      attempt: status.attempt,
      message: status.message,
      next: status.next,
    }
  }
  return undefined
}

function getActiveSessionCandidateIds(directory: string, state: DirectoryStore): string[] {
  return getReconnectCandidateSessionIds(state, {
    directory,
    viewedSession: getViewedSessionMaterializationTarget(directory),
  })
}

function buildRelevantSessionStatuses(
  nextStatuses: Awaited<ReturnType<typeof axCodeClient.getSessionStatusForDirectory>>,
  candidateSessionIds: string[],
  state: DirectoryStore,
): Record<string, SessionStatus> | null {
  if (nextStatuses === null) return null
  const relevantStatuses: Record<string, SessionStatus> = {}
  for (const sessionId of candidateSessionIds) {
    // This process cannot report activity owned by a separate CLI. An absent/idle
    // runtime snapshot must not erase activity inferred from the shared transcript.
    const serverStatus = nextStatuses[sessionId]
    if (
      (!serverStatus || serverStatus.type === "idle") &&
      isExternalSessionStatus(sessionId, state.session_status[sessionId])
    ) continue
    relevantStatuses[sessionId] = resolveResyncedSessionStatus({
      serverStatus: toSessionStatus(nextStatuses[sessionId]),
      existingStatus: state.session_status?.[sessionId],
      promptRecentlyAccepted: sessionActions.wasPromptRecentlyAccepted(sessionId),
      hasCompletedAssistantReply: hasCompletedAssistantReply(state.message?.[sessionId]),
    })
  }
  return relevantStatuses
}

function applySessionStatusSnapshot(
  store: StoreApi<DirectoryStore>,
  relevantStatuses: Record<string, SessionStatus>,
): boolean {
  if (Object.keys(relevantStatuses).length === 0) return false

  let changed = false
  store.setState((state: DirectoryStore) => {
    for (const [sessionId, nextStatus] of Object.entries(relevantStatuses)) {
      if (!haveEquivalentSyncSnapshots(state.session_status?.[sessionId], nextStatus)) {
        changed = true
        break
      }
    }

    if (!changed) {
      return state
    }

    return {
      session_status: { ...state.session_status, ...relevantStatuses },
    }
  })

  return changed
}

async function resyncDirectorySessionStatuses(
  directory: string,
  store: StoreApi<DirectoryStore>,
  candidateSessionIds: string[],
  includeServerActive = false,
): Promise<Record<string, SessionStatus> | null> {
  // What the candidates looked like when the request went out, so an entry the event stream changed
  // while it was in flight is not overwritten with the answer's older view.
  const beforeStatusStamp = serverSessionStatusStampFloor()
  const beforeStatuses = store.getState().session_status ?? {}

  const nextStatuses = await axCodeClient.getSessionStatusForDirectory(directory)
  if (includeServerActive && nextStatuses) {
    // Reconnect must discover work started while this client was disconnected.
    const candidates = new Set(candidateSessionIds)
    for (const [sessionId, status] of Object.entries(nextStatuses)) {
      if (status && status.type !== "idle" && !candidates.has(sessionId)) candidateSessionIds.push(sessionId)
    }
  }
  // null = fetch failed; preserve existing state. {} or populated = authoritative
  // snapshot of active sessions — candidates not listed are idle now (unless a
  // prompt was just accepted and hasn't started streaming; see
  // resolveResyncedSessionStatus).
  const relevantStatuses = buildRelevantSessionStatuses(nextStatuses, candidateSessionIds, store.getState())
  if (relevantStatuses === null) return null
  const applicableStatuses = pickApplicableResyncedStatuses({
    relevantStatuses,
    beforeStatusStamp,
    beforeStatuses,
    currentStatuses: store.getState().session_status ?? {},
  })
  applySessionStatusSnapshot(store, applicableStatuses)
  // A status the server confirmed is authoritative even when it matched the stored value and
  // the reducer deduped it: a failed optimistic send uses the stamp to tell its own busy from
  // the server's, and without this it could roll a running turn back to idle.
  for (const sessionId of Object.keys(applicableStatuses)) {
    noteServerSessionStatus(sessionId)
  }
  return applicableStatuses
}

function needsSnapshotAfterStatusPoll(
  state: DirectoryStore,
  sessionId: string,
  nextStatus: SessionStatus | undefined,
): boolean {
  if (nextStatus?.type !== "idle") return false
  const currentStatus = state.session_status?.[sessionId]
  if (currentStatus && currentStatus.type !== "idle") return true

  const messages = state.message[sessionId]
  const lastMessage = messages?.[messages.length - 1]
  return (
    !!lastMessage &&
    lastMessage.role === "assistant" &&
    typeof (lastMessage as { time?: { completed?: number } }).time?.completed !== "number"
  )
}

/**
 * Re-fetch pending questions and permissions for a directory and merge them
 * into the directory's child store, preserving any in-flight SSE updates that
 * arrived while the request was pending. Used by reconnect/materialization
 * recovery paths only; normal session switches rely on primary SSE reducer
 * state for `question.asked` / `permission.asked` events. When
 * `candidateSessionIds` is omitted, every session known to the directory store
 * is treated as a candidate.
 */
export async function resyncBlockingRequestsForDirectory(
  directory: string,
  store: StoreApi<DirectoryStore>,
  candidateSessionIds?: string[],
) {
  const before = store.getState()
  const knownSessionIds = new Set<string>([
    ...before.session.map((session) => session.id),
    ...Object.keys(before.message ?? {}),
    ...Object.keys(before.session_status ?? {}),
    ...Object.keys(before.question ?? {}),
    ...Object.keys(before.permission ?? {}),
  ])
  const candidates = candidateSessionIds ?? Array.from(knownSessionIds)
  // A question asked and answered while the request is in flight leaves the id list looking unchanged,
  // which the signature comparison cannot see; the event stamp can.
  const stampFloor = blockingRequestStampFloor()
  // Only candidates get an explicit entry; any other session the answer mentions compares
  // against the floor (a stamp above it means an event arrived while the request was in flight).
  const beforeStamps = new Map(candidates.map((sessionId) => [sessionId, blockingRequestStamp(sessionId)]))
  if (candidates.length === 0) return

  // Re-fetch pending questions that may have been asked during an SSE gap,
  // reconnect window, or directory materialization gap.
  try {
    const beforeSignatures = new Map(
      candidates.map((sessionId) => [sessionId, requestSignature(before.question[sessionId])]),
    )
    const pendingQuestions = await axCodeClient.listPendingQuestions({ directories: [directory] })
    const grouped: Record<string, QuestionRequest[]> = {}
    for (const q of pendingQuestions) {
      if (!q?.id || !q.sessionID) continue
      if (!knownSessionIds.has(q.sessionID)) continue
      const list = grouped[q.sessionID]
      if (list) list.push(q)
      else grouped[q.sessionID] = [q]
    }
    for (const sessionId of Object.keys(grouped)) {
      grouped[sessionId].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    }

    for (const [sessionId, questions] of Object.entries(grouped)) {
      const knownIds = new Set((before.question[sessionId] ?? []).map((item) => item.id))
      const isViewed = isViewedInCurrentSession(directory, sessionId)
      if (isViewed) continue
      for (const question of questions) {
        if (knownIds.has(question.id)) continue
        const toastKey = getQuestionToastKey(sessionId, question.id)
        if (!toastKey || pendingToasts.has("question", toastKey)) continue
        pendingToasts.remember("question", toastKey)
        const firstQuestion = question.questions?.[0]
        const title = firstQuestion?.header?.trim() || "Input needed"
        const description = firstQuestion?.question?.trim() || "Agent is waiting for your response"
        notifyPendingToast(title, {
          id: `question-${toastKey}`,
          description,
          action: {
            label: "Open session",
            onClick: () => openSessionFromToast(sessionId, directory),
          },
        })
      }
    }

    store.setState((state: DirectoryStore) => {
      const merged = { ...state.question }
      for (const [sessionId, questions] of Object.entries(grouped)) {
        // A live SSE event may have already updated this session's questions
        // while this snapshot request was in flight (e.g. a new question
        // asked, or one answered). Only trust the snapshot for sessions that
        // didn't change concurrently — otherwise this response, computed
        // before the concurrent change, would silently overwrite the fresher
        // event-driven state.
        const beforeSignature = beforeSignatures.get(sessionId) ?? ""
        const currentSignature = requestSignature(state.question[sessionId])
        if (currentSignature !== beforeSignature || blockingRequestStamp(sessionId) > (beforeStamps.get(sessionId) ?? stampFloor))
          continue
        merged[sessionId] = questions
      }
      for (const sessionId of candidates) {
        if (grouped[sessionId]) continue
        const beforeSignature = beforeSignatures.get(sessionId) ?? ""
        const currentSignature = requestSignature(state.question[sessionId])
        if (currentSignature !== beforeSignature || blockingRequestStamp(sessionId) > (beforeStamps.get(sessionId) ?? stampFloor))
          continue
        delete merged[sessionId]
      }
      return { question: merged }
    })
  } catch {
    // Non-fatal: question resync best-effort
  }

  // Re-fetch pending permissions — same rationale as questions.
  try {
    const beforeSignatures = new Map(
      candidates.map((sessionId) => [sessionId, requestSignature(before.permission[sessionId])]),
    )
    const pendingPermissions = await axCodeClient.listPendingPermissions({ directories: [directory] })
    const grouped: Record<string, PermissionRequest[]> = {}
    for (const permission of pendingPermissions) {
      if (!permission?.id || !permission.sessionID) continue
      if (!knownSessionIds.has(permission.sessionID)) continue
      const list = grouped[permission.sessionID]
      if (list) list.push(permission)
      else grouped[permission.sessionID] = [permission]
    }
    for (const sessionId of Object.keys(grouped)) {
      grouped[sessionId].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    }

    const permissionStore = usePermissionStore.getState()
    const autoAcceptingSessionIds = Object.keys(grouped).filter((sessionId) =>
      permissionStore.isSessionAutoAccepting(sessionId),
    )

    if (autoAcceptingSessionIds.length > 0) {
      // Answer every auto-accepting session's pending permissions, but only drop the ones that
      // were actually answered: a failed reply leaves the request pending server-side, and the
      // live path surfaces it again in that case (see the `skipPermissionAutoAccept` fallback).
      // Removing it here instead dropped a request the agent is still blocked on — the store lost
      // it and the toast below never saw it, until the next resync.
      const answeredIds = new Set<string>()
      await Promise.all(
        autoAcceptingSessionIds.flatMap((sessionId) =>
          (grouped[sessionId] ?? []).map(async (permission) => {
            try {
              await sessionActions.respondToPermission(permission.sessionID, permission.id, "once")
              answeredIds.add(permission.id)
            } catch {
              // Still pending: leave it in the snapshot.
            }
          }),
        ),
      )

      for (const sessionId of autoAcceptingSessionIds) {
        const unanswered = (grouped[sessionId] ?? []).filter((permission) => !answeredIds.has(permission.id))
        if (unanswered.length === 0) {
          delete grouped[sessionId]
        } else {
          grouped[sessionId] = unanswered
        }
      }
    }

    for (const [sessionId, permissions] of Object.entries(grouped)) {
      const knownIds = new Set((before.permission[sessionId] ?? []).map((item) => item.id))
      const isViewed = isViewedInCurrentSession(directory, sessionId)
      if (isViewed) continue
      for (const permission of permissions) {
        if (knownIds.has(permission.id)) continue
        const toastKey = getPermissionToastKey(sessionId, permission.id)
        if (!toastKey || pendingToasts.has("permission", toastKey)) continue
        pendingToasts.remember("permission", toastKey)
        const description =
          typeof permission.permission === "string" && permission.permission.trim().length > 0
            ? permission.permission
            : formatMessage(useI18nStore.getState().dictionary, "chat.permissionToast.needed.fallbackDescription")
        notifyPendingToast(formatMessage(useI18nStore.getState().dictionary, "chat.permissionToast.needed.title"), {
          id: `permission-${toastKey}`,
          description,
          action: {
            label: formatMessage(useI18nStore.getState().dictionary, "chat.permissionToast.needed.openSession"),
            onClick: () => openSessionFromToast(sessionId, directory),
          },
        })
      }
    }

    store.setState((state: DirectoryStore) => {
      const merged = { ...state.permission }
      for (const [sessionId, permissions] of Object.entries(grouped)) {
        // See matching comment in the question resync above: don't let a
        // snapshot computed before a concurrent live change overwrite it.
        const beforeSignature = beforeSignatures.get(sessionId) ?? ""
        const currentSignature = requestSignature(state.permission[sessionId])
        if (currentSignature !== beforeSignature || blockingRequestStamp(sessionId) > (beforeStamps.get(sessionId) ?? stampFloor))
          continue
        merged[sessionId] = permissions
      }
      for (const sessionId of candidates) {
        if (grouped[sessionId]) continue
        const beforeSignature = beforeSignatures.get(sessionId) ?? ""
        const currentSignature = requestSignature(state.permission[sessionId])
        if (currentSignature !== beforeSignature || blockingRequestStamp(sessionId) > (beforeStamps.get(sessionId) ?? stampFloor))
          continue
        delete merged[sessionId]
      }
      return { permission: merged }
    })
  } catch {
    // Non-fatal: permission resync best-effort
  }
}

async function resyncDirectoryAfterReconnect(
  directory: string,
  store: StoreApi<DirectoryStore>,
  routingIndex: EventRoutingIndex,
  childStores: ChildStoreManager,
) {
  const current = store.getState()
  const candidateSessionIds = getActiveSessionCandidateIds(directory, current)
  // The per-session fetches below race live events: an archive/rename that
  // lands while a `session.get` is in flight must not be overwritten by the
  // stale answer. Remember who was here before they started.
  const sessionIdsBeforeFetch = new Set(current.session.map((session) => session.id))

  await resyncDirectorySessionStatuses(directory, store, candidateSessionIds, true)
  if (candidateSessionIds.length === 0 || childStores.getChild(directory) !== store) return

  const scopedClient = axCodeClient.getScopedSdkClient(directory)
  await Promise.all(
    candidateSessionIds.map(async (sessionId) => {
      const lease = retainSessionLoad(directory, sessionId)
      try {
        const before = store.getState()
        const [sessionResponse, messageResponse] = await Promise.all([
          scopedClient.session.get({ sessionID: sessionId }).catch(() => null),
          scopedClient.session.messages({ sessionID: sessionId, limit: RECONNECT_MESSAGE_LIMIT }).catch(() => null),
        ])
        if (childStores.getChild(directory) !== store || !lease.isCurrent()) return
        const session = sessionResponse?.data
        const records = messageResponse?.data
        if (!session || !records) return
        const cursor = messageResponse.response?.headers?.get?.("x-next-cursor") ?? undefined
        setSessionPrefetch({
          directory,
          sessionID: sessionId,
          limit: records.length,
          cursor,
          complete: !cursor,
        })

        const nextSession = stripSessionDiffSnapshots(session)

        store.setState((state: DirectoryStore) => {
          const sessionIndex = Binary.findIndex(state.session, nextSession.id, (item) => item.id)
          let sessions = state.session
          let sessionChanged = false
          let sessionTotal = state.sessionTotal
          // Candidates include the parent of every listed session, and its answer is only read to
          // materialize that child's messages. An archived session is not part of this list — the
          // `session.updated` reducer removes it — so the snapshot must neither re-insert it nor leave it
          // where it is, and the count follows the reducer's rule for a session without a parent.
          const archived = Boolean(nextSession.time?.archived)

          if (archived) {
            noteRemovalDuringSessionListRefresh(store, nextSession.id)
            if (sessionIndex >= 0) {
              sessions = state.session.filter((item) => item.id !== nextSession.id)
              if (!nextSession.parentID) sessionTotal = Math.max(0, sessionTotal - 1)
              sessionChanged = true
            }
          } else if (sessionIndex >= 0) {
            // A response computed before a concurrent live change (rename, share,
            // revert) must not overwrite the newer record that change produced.
            const currentUpdated = sessions[sessionIndex].time?.updated
            const nextUpdated = nextSession.time?.updated
            const stale =
              typeof currentUpdated === "number" &&
              typeof nextUpdated === "number" &&
              currentUpdated > nextUpdated
            if (!stale && !haveEquivalentSyncSnapshots(sessions[sessionIndex], nextSession)) {
              sessions = [...state.session]
              sessions[sessionIndex] = nextSession
              sessionChanged = true
            }
          } else if (!sessionIdsBeforeFetch.has(nextSession.id)) {
            // A session that was present before the fetch but is gone now was
            // removed by a session.updated/deleted event while the request was in
            // flight; the stale answer must not resurrect it.
            sessions = [...state.session]
            sessions.push(nextSession)
            sessions.sort((a, b) => cmp(a.id, b.id))
            if (!nextSession.parentID) sessionTotal += 1
            sessionChanged = true
          }

          const materialized = materializeSessionSnapshots(
            state,
            sessionId,
            records.map((record: { info: Message; parts?: Part[] }) => ({
              info: stripMessageDiffSnapshots(record.info),
              parts: record.parts ?? [],
            })),
            { skipPartTypes: RECONNECT_SKIP_PARTS, before },
          )
          const messagesChanged = materialized.messagesChanged
          const partsChanged = materialized.partsChanged
          if (!sessionChanged && !messagesChanged && !partsChanged) {
            return state
          }

          return {
            ...(sessionChanged ? { session: sessions, sessionTotal } : {}),
            ...(messagesChanged ? { message: materialized.message } : {}),
            ...(partsChanged ? { part: materialized.part } : {}),
          }
        })

        if (childStores.getChild(directory) !== store || !lease.isCurrent()) return
        setIndexedSessionDirectory(routingIndex, nextSession.id, directory)
        setIndexedSessionMessages(routingIndex, sessionId, directory, store.getState().message[sessionId] ?? EMPTY_MESSAGES)
      } finally {
        lease.release()
      }
    }),
  )

  if (childStores.getChild(directory) !== store) return
  await resyncBlockingRequestsForDirectory(directory, store, candidateSessionIds)

  if (childStores.getChild(directory) !== store) return
  ingestDirectoryStateIntoRoutingIndex(routingIndex, directory, store.getState())
}

/**
 * True when the parent chain for `sessionID` cannot be walked to a root with
 * the sessions the sync layer currently knows — e.g. a freshly spawned
 * subagent whose session record hasn't arrived yet. In that case an
 * auto-accepting ancestor may exist that the synchronous lineage check
 * cannot see.
 */
function isSessionLineageIncomplete(sessionID: string, sessions: Session[]): boolean {
  const byId = new Map(sessions.map((session) => [session.id, session]))
  const seen = new Set<string>()
  let current: string | undefined = sessionID
  while (current && !seen.has(current)) {
    seen.add(current)
    const record = byId.get(current)
    if (!record) return true
    current = record.parentID ?? undefined
  }
  return false
}

/**
 * Resolve the parent chain via the API for a session the sync layer hasn't
 * indexed yet, and auto-accept the permission if an ancestor with
 * auto-accept enabled turns up. Runs in the background after the permission
 * has been surfaced normally; a late accept cleans up the toast and store
 * through the resulting permission.replied event.
 */
async function autoAcceptViaResolvedLineage(
  permission: PermissionRequest,
  directory: string,
  knownSessions: Session[],
): Promise<void> {
  const autoAccept = usePermissionStore.getState().autoAccept
  const byId = new Map(knownSessions.map((session) => [session.id, session]))
  const seen = new Set<string>()
  let current: string | undefined = permission.sessionID
  while (current && !seen.has(current)) {
    if (Object.prototype.hasOwnProperty.call(autoAccept, current)) {
      if (autoAccept[current] !== true) return
      await sessionActions.respondToPermission(permission.sessionID, permission.id, "once")
      return
    }
    seen.add(current)
    let parentID: string | undefined = byId.get(current)?.parentID ?? undefined
    if (parentID === undefined && !byId.has(current)) {
      const result: { data?: { parentID?: string | null } } | undefined = await axCodeClient
        .getScopedSdkClient(directory)
        .session.get({ sessionID: current, directory })
        .catch(() => undefined)
      if (!result?.data) return
      parentID = result.data.parentID ?? undefined
    }
    current = parentID
  }
}

/**
 * Commands freshness on reconnect/resync (S4 review): commands are
 * single-home in useCommandsStore (S4.6) and are NOT event-fed — the store
 * loads lazily on draft start — so commands added by another client during
 * a stream gap would otherwise stay invisible until the next draft. Fire a
 * reload wherever the session-list catch-up runs; the store's TTL cache
 * (5s) and in-flight dedup keep repeated calls cheap.
 */
const reloadCommandsAfterGap = () => {
  void useCommandsStore.getState().loadCommands()
}

// A directory store with a snapshot pass in flight. Replay gaps can arrive in a burst
// and a gap can land while a reconnect pass runs, and two overlapping passes could
// write an older snapshot over newer state, so both entry points share this guard.
// A new store for a disposed/reopened directory has its own recovery claim.
const snapshotRecoveryInFlight = new WeakMap<StoreApi<DirectoryStore>, { dirty: boolean }>()

type DirectorySnapshotRecovery = (
  directory: string,
  store: StoreApi<DirectoryStore>,
  routingIndex: EventRoutingIndex,
) => Promise<void>

export function triggerDirectorySnapshotRecovery(
  directory: string,
  store: StoreApi<DirectoryStore>,
  routingIndex: EventRoutingIndex,
  recover: DirectorySnapshotRecovery,
) {
  const inFlight = snapshotRecoveryInFlight.get(store)
  if (inFlight) {
    inFlight.dirty = true
    return
  }
  const recovery = { dirty: false }
  snapshotRecoveryInFlight.set(store, recovery)
  void (async () => {
    try {
      do {
        recovery.dirty = false
        try {
          await recover(directory, store, routingIndex)
        } catch {
          // A queued gap still needs its trailing pass even if this pass failed.
        }
      } while (recovery.dirty)
    } finally {
      snapshotRecoveryInFlight.delete(store)
    }
  })()
}

/**
 * A replay gap (`server.resync_required`) dropped events this client can never ask
 * for again, and the session index plus the directory bootstrap both stop at
 * metadata: without this, a session whose `message.part.updated` was dropped keeps
 * that part stale (a tool part that never finishes, for example). Each directory
 * with a store takes the same per-session snapshot pass as a reconnect.
 * Exposed for unit testing. Not part of the stable consumer surface.
 */
export function recoverSessionSnapshotsAfterGap(
  childStores: ChildStoreManager,
  routingIndex: EventRoutingIndex,
  recover?: DirectorySnapshotRecovery,
) {
  for (const directory of childStores.children.keys()) {
    const store = childStores.getChild(directory)
    if (!store) continue
    triggerDirectorySnapshotRecovery(
      directory, store, routingIndex,
      recover ?? (() => resyncDirectoryAfterReconnect(directory, store, routingIndex, childStores)),
    )
  }
}

/** One pipeline event. Exported so tests can drive a frame that has no directory store. */
export function handleEvent(
  rawDirectory: string,
  payload: Event,
  childStores: ChildStoreManager,
  routingIndex: EventRoutingIndex,
  options?: { skipPermissionAutoAccept?: boolean },
) {
  const directory = resolveDirectoryFromRoutingIndex(routingIndex, rawDirectory, payload, childStores)

  // S4.4: session lifecycle events feed the global sessions store for EVERY
  // directory — including directories with no child store, whose events used
  // to be dropped in the fall-through branch below. This runs ALONGSIDE the
  // per-directory reducer (the child store stays authoritative for the live
  // list) and is a no-op for non-lifecycle event types. Global-store writes
  // are outside the child-store slice-clone path (see sync/DOCUMENTATION.md).
  applySessionLifecycleEventToGlobalStore(payload)

  // Every lifecycle event that reaches this handler passes here, before any branch that returns — the global
  // branch below returns for `directory === "global"`, and the store lookup after it returns when no child store
  // is loaded. A session that goes away takes its pending toasts with it on either path.
  clearPendingToastsForGoneSession(payload)

  // `session.goal` is keyed by session id and needs no directory store. Both returns below drop the event:
  // a global frame, and a directory whose child store is not loaded. Ingest once, before either return.
  if (payload.type === "session.goal") {
    ingestSessionGoalEvent(payload)
  }

  // Global events
  if (directory === "global" || !directory) {
    const recent = isRecentBoot()
    const requiresResync = payload.type === "server.resync_required"
    const result = reduceGlobalEvent(payload)
    if (!result) return
    if (result.type === "refresh") {
      // A replay gap must start a snapshot after the live subscription is
      // attached, even when an earlier bootstrap just completed.
      if (!recent || requiresResync) {
        useGlobalSyncStore.setState({ reload: "pending" })
      }
      // A replay gap means session lifecycle events may have been lost for
      // any directory — including ones without a child store. Catch the
      // global session index up over HTTP; preserveNewerSessions keeps
      // newer event-fed entries (S4.4).
      if (requiresResync) {
        noteSessionGoalRecovery()
        void useGlobalSessionsStore.getState().loadSessions()
        reloadCommandsAfterGap()
        // ...and the per-session snapshots: the index reload and the directory
        // bootstrap below both stop at metadata, so a dropped message or part
        // event would leave its session stale (a tool part that never completes).
        recoverSessionSnapshotsAfterGap(childStores, routingIndex)
      }
    } else if (result.type === "project") {
      const current = useGlobalSyncStore.getState()
      useGlobalSyncStore.setState({
        projects: applyGlobalProject(current, result.project).projects,
      })
    }
    // On connection, disposal, or an explicit replay gap, re-bootstrap all directories.
    // Only ordinary connection noise is suppressed during a recent boot.
    if (
      payload.type === "server.connected" ||
      payload.type === "global.disposed" ||
      payload.type === "server.resync_required"
    ) {
      if (!recent || requiresResync) {
        for (const dir of childStores.children.keys()) {
          const store = childStores.getChild(dir)
          if (store && store.getState().status !== "loading") {
            // Mark as loading to trigger re-bootstrap
            store.setState({ status: "loading" as const })
            childStores.ensureChild(dir)
          }
        }
      }
    }
    return
  }

  // Directory events
  let store = childStores.getChild(directory)
  let resolvedDirectory = directory

  if (!store) {
    // Store not found for this directory — attempt recovery by scanning
    // child stores for the session. This handles directory mismatches
    // (trailing slashes, case differences, events with wrong directory).
    const sessionID = getSessionIdFromPayload(payload)
    if (sessionID) {
      const fallbackDir = findSessionInChildStores(sessionID, childStores, routingIndex)
      if (fallbackDir) {
        store = childStores.getChild(fallbackDir)
        resolvedDirectory = fallbackDir
      }
    }
  }

  if (!store) {
    // Try as global event for unknown directories
    const result = reduceGlobalEvent(payload)
    if (result?.type === "refresh") {
      useGlobalSyncStore.setState({ reload: "pending" })
      // Same replay-gap catch-up as the global branch above (S4.4).
      if (payload.type === "server.resync_required") {
        noteSessionGoalRecovery()
        void useGlobalSessionsStore.getState().loadSessions()
        reloadCommandsAfterGap()
      }
    } else if (result?.type === "project") {
      const current = useGlobalSyncStore.getState()
      useGlobalSyncStore.setState({
        projects: applyGlobalProject(current, result.project).projects,
      })
    }
    return
  }

  childStores.mark(resolvedDirectory)

  if (payload.type === "permission.asked") {
    const permission = payload.properties as PermissionRequest
    const permissionStore = usePermissionStore.getState()
    if (!options?.skipPermissionAutoAccept && permissionStore.isSessionAutoAccepting(permission.sessionID)) {
      updateRoutingIndexFromEvent(routingIndex, resolvedDirectory, payload)
      void sessionActions.respondToPermission(permission.sessionID, permission.id, "once").catch(() => {
        // The auto-reply failed, so the permission is still pending
        // server-side. Surface it through the normal path (toast + store)
        // instead of dropping it silently until the next resync.
        handleEvent(rawDirectory, payload, childStores, routingIndex, { skipPermissionAutoAccept: true })
      })
      return
    }

    // A freshly spawned subagent session may not be indexed yet, hiding an
    // auto-accepting ancestor from the synchronous check above. Resolve the
    // chain via the API in the background while the permission is surfaced
    // normally below; a late accept cleans up via permission.replied.
    if (!options?.skipPermissionAutoAccept) {
      const knownSessions = store.getState().session
      if (isSessionLineageIncomplete(permission.sessionID, knownSessions)) {
        void autoAcceptViaResolvedLineage(permission, resolvedDirectory, knownSessions).catch(() => undefined)
      }
    }

    const toastKey = getPermissionToastKey(permission.sessionID, permission.id)
    const isViewed = isViewedInCurrentSession(resolvedDirectory, permission.sessionID)
    if (!isViewed && toastKey && !pendingToasts.has("permission", toastKey)) {
      pendingToasts.remember("permission", toastKey)
      const description =
        typeof permission.permission === "string" && permission.permission.trim().length > 0
          ? permission.permission
          : formatMessage(useI18nStore.getState().dictionary, "chat.permissionToast.needed.fallbackDescription")
      notifyPendingToast(formatMessage(useI18nStore.getState().dictionary, "chat.permissionToast.needed.title"), {
        id: `permission-${toastKey}`,
        description,
        action: {
          label: formatMessage(useI18nStore.getState().dictionary, "chat.permissionToast.needed.openSession"),
          onClick: () => openSessionFromToast(permission.sessionID, resolvedDirectory),
        },
      })
    }
  }

  if (payload.type === "permission.replied") {
    const props = payload.properties as { sessionID?: string; requestID?: string }
    const toastKey = getPermissionToastKey(props.sessionID, props.requestID)
    if (toastKey) {
      pendingToasts.clear("permission", toastKey)
    }
  }

  if (payload.type === "question.asked") {
    const question = payload.properties as QuestionRequest
    const sessionID = question.sessionID
    const toastKey = getQuestionToastKey(sessionID, question.id)
    const isViewed = isViewedInCurrentSession(resolvedDirectory, sessionID)
    if (!isViewed && toastKey && !pendingToasts.has("question", toastKey)) {
      pendingToasts.remember("question", toastKey)
      const firstQuestion = question.questions?.[0]
      const title = firstQuestion?.header?.trim() || "Input needed"
      const description = firstQuestion?.question?.trim() || "Agent is waiting for your response"
      notifyPendingToast(title, {
        id: `question-${toastKey}`,
        description,
        action: {
          label: "Open session",
          onClick: () => openSessionFromToast(sessionID, resolvedDirectory),
        },
      })
    }
  }

  if (payload.type === "question.replied" || payload.type === "question.rejected") {
    const props = payload.properties as { sessionID?: string; requestID?: string }
    const toastKey = getQuestionToastKey(props.sessionID, props.requestID)
    if (toastKey) {
      pendingToasts.clear("question", toastKey)
    }
  }

  if (payload.type === "session.status") {
    const props = payload.properties as { sessionID?: string; status?: { type?: string } }
    if (props.sessionID) noteSessionRunStatus(props.sessionID, props.status?.type)
  }

  // Notification dispatch for session turn-complete and error events.
  // These are NOT handled by the event reducer — only the notification store.
  if (payload.type === "session.idle" || payload.type === "session.error") {
    const props = payload.properties as { sessionID?: string; error?: { message?: string; code?: string } }
    const sessionID = props.sessionID
    // Skip subtask sessions — only top-level sessions generate notifications
    const storeState = store.getState()
    const session = sessionID ? Binary.find(storeState.session, sessionID, (s) => s.id) : undefined
    // A rebuilt directory store holds roots only: without the global fallback, a child session
    // whose record is missing was treated as top-level and produced a turn-complete notification.
    const notificationParentID =
      (session as { parentID?: string | null } | undefined)?.parentID ??
      (session ? null : findGlobalSessionParentId(sessionID ?? ""))
    if (notificationParentID) {
      // subtask — skip notification
    } else if (sessionID) {
      if (payload.type === "session.idle") {
        // Record the run-ended transition so "finished with uncommitted
        // changes" UI only fires for sessions whose agent actually ran.
        markSessionRunEnded(sessionID)
        // A run that began after an unseen error and completed supersedes it: the failure is no longer the session's
        // state. An error raised inside this run is newer than its start and stays.
        const startedAt = takeSessionRunStartedAt(sessionID)
        if (startedAt !== null) clearSessionErrorsBefore(sessionID, startedAt)
      } else {
        // Stop the session's queue here, not from the notification: an error in the session being watched is stored
        // as already viewed, and the queue then fired into the failed session on its next idle (C UX-04).
        useMessageQueueStore.getState().holdQueue(sessionID)
      }
      appendNotification({
        directory: resolvedDirectory,
        session: sessionID,
        time: Date.now(),
        viewed: isViewedInCurrentSession(resolvedDirectory, sessionID),
        ...(payload.type === "session.error"
          ? { type: "error" as const, error: props.error }
          : { type: "turn-complete" as const }),
      })
    }
  }

  // Sync-layer parent resync: when a child session goes idle, recover
  // the parent session snapshot. This ensures the
  // parent's task tool part reflects the child's completion even when
  // no ToolPart component is mounted.
  if (payload.type === "session.idle") {
    const idleSessionId = getSessionIdFromPayload(payload)
    if (idleSessionId && resolvedDirectory !== "global") {
      const sessionState = store.getState()
      const idleSession = Binary.find(sessionState.session, idleSessionId, (s) => s.id)
      const parentID = idleSession
        ? (idleSession as Session & { parentID?: string | null }).parentID
        : findGlobalSessionParentId(idleSessionId)
      if (parentID) {
        enqueueSessionMaterialization(resolvedDirectory, parentID, childStores)
      }
    }
  }

  // Read live state, create targeted draft cloning ONLY the fields this event
  // type will mutate (see prepareEventDraft). This preserves reference identity
  // for untouched slices so Zustand selectors skip re-renders for unrelated
  // subscribers.
  const current = store.getState()
  const draft = prepareEventDraft(current, payload)

  const reducerResult = applyDirectoryEvent(draft, payload, {
    onSetSessionTodo: (sessionID, todos) => {
      useTodosPersistStore.getState().setSessionTodos(sessionID, todos)
    },
  })
  const reducerChanged = typeof reducerResult === "boolean" ? reducerResult : reducerResult.changed
  const materializationResult = typeof reducerResult === "boolean" ? undefined : reducerResult.materialization

  if (reducerChanged) {
    if (payload.type === "session.deleted" || payload.type === "session.updated") {
      const info = (payload.properties as { info?: Session }).info
      if (info && (payload.type === "session.deleted" || info.time?.archived)) {
        // Revoke reads only after the reducer accepts the archive or deletion.
        clearSessionLoadState(resolvedDirectory, [info.id])
        dropCachedSessionMessageRecordsSnapshots(store, [info.id])
        noteRemovalDuringSessionListRefresh(store, info.id)
      }
    }
    // The draft's part map is published here: seal it so a later stray write throws
    // instead of mutating the state subscribers are reading.
    draft.part.seal()
    store.setState(draft)
    const sessionID = getSessionIdFromPayload(payload) ?? undefined
    const messageID = getMessageIdFromPayload(payload) ?? undefined
    syncDebug.dispatch.eventApplied(payload.type, sessionID, messageID)

    // Snapshot materialization on message.updated: if the message was inserted or
    // replaced but draft.part[messageID] is empty, the parts were lost or
    // never arrived. Recover the session so the UI doesn't render a blank bubble.
    if (sessionID && messageID && payload.type === "message.updated") {
      const after = store.getState()
      const info = (payload.properties as { info: Message }).info
      if (info.role === "assistant" && (after.part.get(messageID)?.length ?? 0) === 0) {
        enqueueSessionMaterialization(resolvedDirectory, sessionID, childStores)
      }
    }
  } else {
    const sessionID = getSessionIdFromPayload(payload) ?? undefined
    const messageID = getMessageIdFromPayload(payload) ?? undefined
    syncDebug.dispatch.eventNoChange(payload.type, sessionID, messageID)
  }

  // Snapshot materialization is driven by typed reducer outcomes, not by
  // inferring meaning from a generic false/no-change result.
  if (materializationResult) {
    const materializationSessionID = materializationResult.sessionID ?? getSessionIdFromPayload(payload) ?? undefined
    if (materializationSessionID) {
      enqueueSessionMaterialization(resolvedDirectory, materializationSessionID, childStores)
    }
  }

  updateRoutingIndexFromEvent(routingIndex, resolvedDirectory, payload)
}

// Batch only consecutive deltas targeting the same resolved store. Full part
// snapshots and lifecycle events are barriers so overlap recovery stays ordered.
function handleDeltaBatch(
  rawDirectory: string,
  events: readonly Event[],
  childStores: ChildStoreManager,
  routingIndex: EventRoutingIndex,
) {
  let pending: Event[] = []
  let pendingDirectory = ""
  const flush = () => {
    const store = childStores.getChild(pendingDirectory)
    if (!store || pending.length === 0) return
    childStores.mark(pendingDirectory)
    const next = applyPartDeltaBatch(
      store.getState(),
      pending,
      (payload, result) => {
        const changed = typeof result === "boolean" ? result : result.changed
        const sessionID = getSessionIdFromPayload(payload) ?? undefined
        const messageID = getMessageIdFromPayload(payload) ?? undefined
        if (changed) syncDebug.dispatch.eventApplied(payload.type, sessionID, messageID)
        else syncDebug.dispatch.eventNoChange(payload.type, sessionID, messageID)
        if (typeof result !== "boolean" && result.materialization) {
          const materializationSessionID = result.materialization.sessionID ?? sessionID
          if (materializationSessionID) {
            enqueueSessionMaterialization(pendingDirectory, materializationSessionID, childStores)
          }
        }
        updateRoutingIndexFromEvent(routingIndex, pendingDirectory, payload)
      },
      (_payload, error) => console.error("[event-pipeline] delta handler threw during flush", error),
    )
    if (next) store.setState(next)
    pending = []
  }
  for (const payload of events) {
    const directory = resolveDirectoryFromRoutingIndex(routingIndex, rawDirectory, payload, childStores)
    if (directory !== pendingDirectory) flush()
    pendingDirectory = directory
    if (!directory || directory === "global" || !childStores.getChild(directory)) {
      handleEvent(rawDirectory, payload, childStores, routingIndex)
    } else {
      pending.push(payload)
    }
  }
  flush()
}

// ---------------------------------------------------------------------------
// Provider
// ---------------------------------------------------------------------------

const dispatchAxCodeUpdateAvailable = (payload: { version: string }) => {
  if (typeof window === "undefined") return
  window.dispatchEvent(new CustomEvent("openchamber:ax-code-update-available", { detail: payload }))
}

export function SyncProvider(props: { sdk: AxCodeClient; directory: string; children: React.ReactNode }) {
  const childStoresRef = useRef<ChildStoreManager | null>(null)
  if (!childStoresRef.current) childStoresRef.current = new ChildStoreManager()
  const childStores = childStoresRef.current
  const routingIndexRef = useRef<EventRoutingIndex | null>(null)
  if (!routingIndexRef.current) routingIndexRef.current = createEventRoutingIndex()
  const routingIndex = routingIndexRef.current
  const lastStatusPollAtByDirectoryRef = useRef(new Map<string, number>())
  const statusPollingDirectoriesRef = useRef(new Set<string>())
  const retentionLifecycleRef = useRef(0)

  const system = useMemo<SyncSystem>(
    () => ({
      childStores,
      sdk: props.sdk,
      directory: props.directory,
    }),
    [childStores, props.sdk, props.directory],
  )

  const triggerDirectoryResync = useCallback(
    (directory: string) => {
      const store = childStores.children.get(directory)
      if (!store) return
      // The in-flight guard is shared with the replay-gap recovery, so a gap and a
      // reconnect cannot run two passes over the same directory at once.
      triggerDirectorySnapshotRecovery(
        directory, store, routingIndex,
        () => resyncDirectoryAfterReconnect(directory, store, routingIndex, childStores),
      )
    },
    [childStores, routingIndex],
  )

  // Configure child store manager
  useEffect(() => {
    const bootingDirs = new Set<string>()

    childStores.configure({
      getViewedSessions: (directory) => {
        const ids = new Set<string>()
        const active = getActiveSessionRef()
        if (getProjectPathIdentityKey(active.directory) === getProjectPathIdentityKey(directory) && active.sessionId) ids.add(active.sessionId)
        const prefix = `${getProjectPathIdentityKey(directory) ?? directory}\n`
        pruneExternallyViewedSessions()
        for (const key of externallyViewedSessions.keys()) {
          if (key.startsWith(prefix)) ids.add(key.slice(prefix.length))
        }
        return ids
      },
      onContentInvalidated: (directory, sessions) => {
        const store = childStores.getChild(directory)
        if (!store) return
        dropCachedSessionMessageRecordsSnapshots(store, sessions)
        ingestDirectoryStateIntoRoutingIndex(routingIndex, directory, store.getState())
      },
      onBootstrap: (directory) => {
        if (bootingDirs.has(directory)) return
        bootingDirs.add(directory)

        const store = childStores.getChild(directory)
        if (!store) return

        const runBootstrap = async (attempt: number) => {
          const globalState = useGlobalSyncStore.getState()
          await bootstrapDirectory({
            directory,
            sdk: props.sdk,
            getState: () => store.getState(),
            set: (patch) => {
              store.setState(patch)
              if (patch.session || patch.message) {
                ingestDirectoryStateIntoRoutingIndex(routingIndex, directory, store.getState())
              }
            },
            global: {
              projects: globalState.projects,
            },
            loadSessions: (dir) =>
              retry(async () => {
                await refreshDirectorySessionList({
                  sdk: props.sdk,
                  directory: dir,
                  store,
                  preserveEmptyWarmup: true,
                  getViewedSessionId: () => getActiveSessionRef().sessionId,
                })
                ingestDirectoryStateIntoRoutingIndex(routingIndex, directory, store.getState())
              }),
          })

          // Startup race: if sessions are still empty after bootstrap, AX Code
          // may not be ready yet. Retry a few times before giving up.
          const state = store.getState()
          if (state.session.length === 0 && attempt < 5) {
            console.warn(`[bootstrap] sessions empty for ${directory} after attempt ${attempt + 1}; retrying in 2s`)
            await new Promise((r) => setTimeout(r, 2000))
            store.setState({ status: "loading" as const })
            await runBootstrap(attempt + 1)
          } else if (state.session.length === 0) {
            console.warn(`[bootstrap] sessions empty for ${directory} after ${attempt + 1} attempts; giving up`)
          }
        }

        runBootstrap(0).finally(() => {
          bootingDirs.delete(directory)
        })
      },
      onDispose: (directory) => {
        bootingDirs.delete(directory)
        removeIndexedDirectory(routingIndex, directory)
      },
      isBooting: (directory) => bootingDirs.has(directory),
      isLoadingSessions: () => false,
    })
  }, [childStores, props.sdk, routingIndex])

  useEffect(() => {
    retentionLifecycleRef.current += 1
    const timer = setInterval(() => {
      childStores.sweepRetention()
      childStores.runEviction()
    }, 30_000)
    return () => {
      clearInterval(timer)
      const generation = ++retentionLifecycleRef.current
      // StrictMode immediately sets the effect up again; only a real unmount owns disposal.
      queueMicrotask(() => {
        if (retentionLifecycleRef.current === generation) childStores.disposeAll()
      })
    }
  }, [childStores])

  useEffect(() => useProjectsStore.subscribe((state, previous) => {
    if (state.projects === previous.projects) return
    const registered = new Set(state.projects.map((project) => getProjectPathIdentityKey(project.path)))
    for (const project of previous.projects) {
      const identity = getProjectPathIdentityKey(project.path)
      if (registered.has(identity)) continue
      clearSnippetsDirectoryCache(project.path)
      useGitStore.getState().removeDirectoriesMatching((directory) => getProjectPathIdentityKey(directory) === identity)
    }
  }), [])

  // Bootstrap global state — set bootingRoot/bootedAt to suppress
  // redundant refresh events during startup
  useEffect(() => {
    bootingRoot = true
    const globalActions = useGlobalSyncStore.getState().actions
    bootstrapGlobal(props.sdk, globalActions.set)
      .then(() => {
        bootedAt = Date.now()
      })
      .finally(() => {
        bootingRoot = false
      })
  }, [props.sdk])

  // Event pipeline — created once per mount. No class, no start/stop.
  // Abort controller owned by the pipeline closure. Cleanup aborts + flushes.
  useEffect(() => {
    const pipeline = createEventPipeline({
      sdk: props.sdk,
      routeDirectory: (directory, payload) => {
        return resolveDirectoryFromRoutingIndex(routingIndex, directory, payload, childStores)
      },
      onDeltaBatch: (directory, events) => handleDeltaBatch(directory, events, childStores, routingIndex),
      onEvent: (directory, payload) => {
        if (isScheduledTaskRuntimeEventType(payload.type)) {
          // S2.6: runtime scheduled-task events fan out to the dialog/sidebar
          // via the shared registry (no dedicated EventSource).
          ingestScheduledTaskRuntimeEvent(payload)
        }
        if (payload.type === "hook.completed") {
          // Hook runs are frequent and observational: they feed the hook
          // activity store through this side channel and never go through
          // the reducer / directory State (see sync/DOCUMENTATION.md).
          ingestHookCompletedEvent(payload, directory)
          return
        }
        if (payload.type === "provider.updated") {
          // Dedicated private GPU models (PAI-EAS, etc.) arrive from background
          // /v1/models discovery after connect. Refresh the picker the same way
          // the TUI does — otherwise Desktop keeps the empty pre-discovery list.
          void useConfigStore.getState().loadProviders()
        }
        if (payload.type === "installation.update-available") {
          const version =
            typeof (payload.properties as { version?: unknown })?.version === "string"
              ? (payload.properties as { version: string }).version
              : ""
          if (version) {
            dispatchAxCodeUpdateAvailable({ version })
          }
        }
        handleEvent(directory, payload, childStores, routingIndex)
      },
      onReconnect: () => {
        // Connection state is owned by the transport layer (S4.7): the
        // pipeline already marked the stream connected via
        // lib/event-stream/connection-state — no store writes here.
        //
        // If the global bootstrap failed (e.g. backend down at mount), the
        // store still carries an init error — a successful reconnect is the
        // earliest chance to refill it.
        const globalState = useGlobalSyncStore.getState()
        if (globalState.error) {
          void bootstrapGlobal(props.sdk, globalState.actions.set)
        }
        if (isRecentBoot()) {
          return
        }
        // Global session index catch-up (S4.4): the HTTP snapshot is the
        // reconnect authority; applySnapshot's preserveNewerSessions keeps
        // any newer event-fed entries. Wired alongside the per-directory
        // resync below.
        void useGlobalSessionsStore.getState().loadSessions()
        reloadCommandsAfterGap()
        for (const dir of childStores.children.keys()) {
          triggerDirectoryResync(dir)
        }
      },
      onTransportSwitch: () => {
        // Transport changes are gap-prone in real networks. Treat them like a
        // reconnect and refresh active session snapshots from HTTP (the
        // pipeline already marked the stream connected — S4.7).
        // Transport switches are gap-prone; catch the global session index
        // up alongside the per-directory resync (S4.4).
        void useGlobalSessionsStore.getState().loadSessions()
        reloadCommandsAfterGap()
        for (const dir of childStores.children.keys()) {
          triggerDirectoryResync(dir)
        }
      },
    })
    return () => {
      pipeline.cleanup()
    }
  }, [props.sdk, childStores, routingIndex, triggerDirectoryResync])

  useEffect(() => {
    let stopped = false
    let running = false

    const pollDirectoryStatuses = async (
      directory: string,
      store: StoreApi<DirectoryStore>,
      candidateSessionIds: string[],
    ) => {
      const polling = statusPollingDirectoriesRef.current
      if (polling.has(directory)) return
      polling.add(directory)
      // Stamp the poll time only once we actually start a poll (past the
      // in-flight dedup guard). Bumping it in the tick — even when this call
      // is deduped — would silently push the next genuine poll a full interval
      // later every time a slow poll overlaps a tick.
      lastStatusPollAtByDirectoryRef.current.set(directory, Date.now())
      try {
        const before = store.getState()
        const statuses = await resyncDirectorySessionStatuses(directory, store, candidateSessionIds)
        if (!statuses) return
        const needsSnapshot = candidateSessionIds.some((sessionId) =>
          needsSnapshotAfterStatusPoll(before, sessionId, statuses[sessionId]),
        )
        if (needsSnapshot) {
          triggerDirectoryResync(directory)
        }
      } finally {
        polling.delete(directory)
      }
    }

    const tick = () => {
      if (running || stopped) return
      running = true
      void Promise.resolve()
        .then(() => {
          if (stopped) return
          const now = Date.now()
          for (const [directory, store] of childStores.children.entries()) {
            const state = store.getState()
            const candidateSessionIds = getActiveSessionCandidateIds(directory, state)
            if (candidateSessionIds.length === 0) {
              lastStatusPollAtByDirectoryRef.current.delete(directory)
              continue
            }

            const lastStatusPollAt = lastStatusPollAtByDirectoryRef.current.get(directory) ?? 0
            if (now - lastStatusPollAt >= ACTIVE_SESSION_STATUS_POLL_INTERVAL_MS) {
              void pollDirectoryStatuses(directory, store, candidateSessionIds).catch(() => undefined)
            }
          }
        })
        .finally(() => {
          running = false
          if (stopped) {
            statusPollingDirectoriesRef.current.clear()
          }
        })
    }

    const interval = setInterval(tick, ACTIVE_SESSION_WATCHDOG_INTERVAL_MS)
    // unref so this timer does not prevent Electron utility-process shutdown
    ;(interval as unknown as { unref?: () => void }).unref?.()
    tick()

    return () => {
      stopped = true
      clearInterval(interval)
    }
  }, [childStores, triggerDirectoryResync])

  useEffect(() => {
    const poller = createExternalSessionPoller({
      childStores,
      getClient: (directory) => axCodeClient.getScopedSdkClient(directory),
      getOpenSessionId: () => useSessionUIStore.getState().currentSessionId,
      getOpenSessionDirectory: () => {
        const active = getActiveSessionRef()
        return active.sessionId ? active.directory || null : null
      },
      refreshSessionList: async (directory, store, signal) => {
        await refreshDirectorySessionList({
          sdk: props.sdk,
          directory,
          store,
          signal,
          getViewedSessionId: () => getActiveSessionRef().sessionId,
        })
        if (!signal.aborted) ingestDirectoryStateIntoRoutingIndex(routingIndex, directory, store.getState())
      },
      document,
    })
    return () => poller.dispose()
  }, [childStores, props.sdk, routingIndex])

  // Ensure current directory's child store exists
  useEffect(() => {
    if (props.directory) {
      const store = childStores.ensureChild(props.directory)
      ingestDirectoryStateIntoRoutingIndex(routingIndex, props.directory, store.getState())
    }
  }, [props.directory, childStores, routingIndex])

  // The directory this provider renders is never idle from the reader's point of view.
  // Without a pin, the store is evicted once DIR_IDLE_TTL_MS passes without an event or
  // a mark, even though the views under this provider are still subscribed to it: they
  // then render from a store nobody updates. pin()/unpin() are the ref-counted API for
  // exactly this, and nothing in production called them.
  useEffect(() => {
    if (!props.directory) return
    childStores.pin(props.directory)
    return () => childStores.unpin(props.directory)
  }, [props.directory, childStores])

  // Set refs so non-React code (session-actions, session-ui-store) can access sync state
  useEffect(() => {
    setSyncRefs(childStores, props.directory, (sessionID, dir) => {
      setIndexedSessionDirectory(routingIndex, sessionID, dir)
    })
    setActionRefs(props.sdk, childStores, () => axCodeClient.getDirectory() || props.directory)
  }, [props.sdk, props.directory, childStores, routingIndex])

  // Subscribe to child store for streaming state derivation
  useEffect(() => {
    if (!props.directory) return
    const store = childStores.getChild(props.directory)
    if (!store) return
    const unsubscribe = store.subscribe((state) => {
      updateStreamingState(state)
    })
    return unsubscribe
  }, [props.directory, childStores])

  return <SyncContext.Provider value={system}>{props.children}</SyncContext.Provider>
}

// ---------------------------------------------------------------------------
// Hooks
// ---------------------------------------------------------------------------

/** Get the child store for a directory (defaults to current) */
export function useDirectoryChildStore(directory?: string): StoreApi<DirectoryStore> {
  const system = useSyncSystem()
  const dir = directory ?? system.directory
  const initialStore = system.childStores.ensureChild(dir)
  const [current, setCurrent] = React.useState({ dir, store: initialStore })
  React.useEffect(() => {
    const updateStore = () => {
      const store = system.childStores.getChild(dir) ?? system.childStores.ensureChild(dir)
      if (store !== current.store) setCurrent({ dir, store })
    }
    const unsubscribe = system.childStores.subscribeRegistry(updateStore)
    updateStore()
    return unsubscribe
  }, [system.childStores, dir, current.store])
  return current.dir === dir ? current.store : initialStore
}

/** Select from the current directory's store */
export function useDirectorySync<T>(selector: (state: State) => T, directory?: string): T {
  const store = useDirectoryChildStore(directory)
  return useStore(store, selector)
}

/** Get session messages for a specific session */
export function useSessionMessages(sessionID: string, directory?: string) {
  const store = useDirectoryChildStore(directory)
  const getSnapshot = useCallback(() => {
    if (!sessionID) return EMPTY_MESSAGES
    return store.getState().message[sessionID] ?? EMPTY_MESSAGES
  }, [sessionID, store])
  const subscribe = useCallback(
    (notify: () => void) => {
      if (!sessionID) return () => undefined
      // Only notify when this session's message array reference changes
      let prev = store.getState().message[sessionID]
      return store.subscribe(() => {
        const next = store.getState().message[sessionID]
        if (next === prev) return
        prev = next
        notify()
      })
    },
    [sessionID, store],
  )
  return React.useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}

/** Check whether the message list for a session has been loaded into sync state. */
export function useSessionMessagesResolved(sessionID: string, directory?: string): boolean {
  return useDirectorySync(
    useCallback(
      (state: State) => {
        if (!sessionID) return false
        return Object.prototype.hasOwnProperty.call(state.message, sessionID)
      },
      [sessionID],
    ),
    directory,
  )
}

/** Get parts for a specific message */
export function useSessionParts(messageID: string, directory?: string) {
  return useDirectorySync(
    useCallback((state: State) => state.part.get(messageID) ?? EMPTY_PARTS, [messageID]),
    directory,
  )
}

/** Get status for a specific session */
export function useSessionStatus(sessionID: string, directory?: string) {
  const store = useDirectoryChildStore(directory)
  const getSnapshot = useCallback(() => {
    if (!sessionID) return undefined
    return store.getState().session_status?.[sessionID]
  }, [sessionID, store])
  const subscribe = useCallback(
    (notify: () => void) => {
      if (!sessionID) return () => undefined
      let prev = store.getState().session_status?.[sessionID]
      return store.subscribe(() => {
        const next = store.getState().session_status?.[sessionID]
        if (next === prev) return
        prev = next
        notify()
      })
    },
    [sessionID, store],
  )
  return React.useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}

/** Get permissions for a specific session */
export function useSessionPermissions(sessionID: string, directory?: string) {
  const store = useDirectoryChildStore(directory)
  const getSnapshot = useCallback(() => {
    if (!sessionID) return EMPTY_PERMISSION_REQUESTS
    return store.getState().permission[sessionID] ?? EMPTY_PERMISSION_REQUESTS
  }, [sessionID, store])
  const subscribe = useCallback(
    (notify: () => void) => {
      if (!sessionID) return () => undefined
      let prev = store.getState().permission[sessionID]
      return store.subscribe(() => {
        const next = store.getState().permission[sessionID]
        if (next === prev) return
        prev = next
        notify()
      })
    },
    [sessionID, store],
  )
  return React.useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}

/** Get questions for a specific session */
export function useSessionQuestions(sessionID: string, directory?: string) {
  return useDirectorySync(
    useCallback((state: State) => state.question[sessionID] ?? EMPTY_QUESTION_REQUESTS, [sessionID]),
    directory,
  )
}

/** Get sessions list for a directory */
export function useSessions(directory?: string) {
  return useDirectorySync(
    useCallback((state: State) => state.session, []),
    directory,
  )
}

/** Get one session by id for a directory */
export function useSession(sessionID?: string | null, directory?: string) {
  const { childStores } = useSyncSystem()
  const getSnapshot = useCallback(() => {
    if (directory) {
      if (!sessionID) return undefined
      const dirStore = childStores.getChild(directory)
      if (!dirStore) return undefined
      const sessions = dirStore.getState().session
      return Binary.find(sessions, sessionID, (s) => s.id)
    }
    return findLiveSession(getLiveStates(childStores), sessionID)
  }, [childStores, directory, sessionID])

  const subscribe = useCallback(
    (notify: () => void) => childStores.subscribeAll(notify),
    [childStores],
  )

  return React.useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}

/** Get one session directory by id for a directory */
export function useSessionDirectory(sessionID?: string | null, directory?: string): string | undefined {
  const session = useSession(sessionID, directory)
  return (session as (typeof session & { directory?: string | null }) | undefined)?.directory ?? undefined
}

/** Get the SDK client */
export function useSyncSDK() {
  return useSyncSystem().sdk
}

/** Get the current directory */
export function useSyncDirectory() {
  return useSyncSystem().directory
}

/** Get the child store manager (for advanced operations) */
export function useChildStoreManager() {
  return useSyncSystem().childStores
}

const EMPTY_SESSION_MESSAGE_RECORDS: SessionMessageRecord[] = []

const SESSION_MESSAGE_RECORDS_CACHE_MAX = 40
const sessionMessageRecordsCache = new WeakMap<StoreApi<DirectoryStore>, Map<string, SessionMessageRecordsSnapshot>>()

const getSessionMessageRecordsCacheKey = (sessionID: string, suspendPartUpdates: boolean): string =>
  `${sessionID}\u0000${suspendPartUpdates ? 1 : 0}`

const getSessionMessageRecordsCache = (store: StoreApi<DirectoryStore>): Map<string, SessionMessageRecordsSnapshot> => {
  let cache = sessionMessageRecordsCache.get(store)
  if (!cache) {
    cache = new Map()
    sessionMessageRecordsCache.set(store, cache)
  }
  return cache
}

const readCachedSessionMessageRecordsSnapshot = (
  store: StoreApi<DirectoryStore>,
  sessionID: string,
  suspendPartUpdates: boolean,
): SessionMessageRecordsSnapshot | undefined => {
  const cache = sessionMessageRecordsCache.get(store)
  if (!cache) return undefined
  const key = getSessionMessageRecordsCacheKey(sessionID, suspendPartUpdates)
  const cached = cache.get(key)
  if (!cached) return undefined
  cache.delete(key)
  cache.set(key, cached)
  return cached
}

const rememberSessionMessageRecordsSnapshot = (
  store: StoreApi<DirectoryStore>,
  snapshot: SessionMessageRecordsSnapshot,
): void => {
  if (!snapshot.sessionID) return
  const cache = getSessionMessageRecordsCache(store)
  const key = getSessionMessageRecordsCacheKey(snapshot.sessionID, snapshot.suspendPartUpdates)
  cache.delete(key)
  cache.set(key, snapshot)
  while (cache.size > SESSION_MESSAGE_RECORDS_CACHE_MAX) {
    const oldest = cache.keys().next().value
    if (typeof oldest !== "string") break
    cache.delete(oldest)
  }
}

function dropCachedSessionMessageRecordsSnapshots(
  store: StoreApi<DirectoryStore>,
  sessionIDs: Iterable<string>,
): void {
  const cache = sessionMessageRecordsCache.get(store)
  if (!cache) return
  for (const sessionID of sessionIDs) {
    if (!sessionID) continue
    cache.delete(getSessionMessageRecordsCacheKey(sessionID, false))
    cache.delete(getSessionMessageRecordsCacheKey(sessionID, true))
  }
}

export function useSessionMessageCount(sessionID: string, directory?: string): number {
  return useDirectorySync(
    useCallback(
      (state: State) => {
        if (!sessionID) return 0
        return state.message[sessionID]?.length ?? 0
      },
      [sessionID],
    ),
    directory,
  )
}

export function useUserMessageHistory(sessionID: string, directory?: string): string[] {
  const store = useDirectoryChildStore(directory)
  const select = useMemo(() => createUserMessageHistorySelector(), [])
  const getSnapshot = useCallback(() => select(store.getState(), sessionID), [select, sessionID, store])
  const subscribe = useCallback(
    (notify: () => void) => subscribeSessionMessageRecords(store, sessionID, notify, false, "user"),
    [sessionID, store],
  )
  return React.useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}

/**
 * Get messages for a session in the old {info, parts}[] format.
 * Uses visible messages (filtered by revert state).
 *
 * Uses a ref-stable parts lookup that only triggers re-renders when
 * a part array for one of our displayed messages actually changes.
 */
export function useSessionMessageRecords(
  sessionID: string,
  directory?: string,
  options?: { suspendPartUpdates?: boolean },
) {
  const store = useDirectoryChildStore(directory)
  const snapshotRef = useRef<SessionMessageRecordsSnapshot>({
    sessionID,
    sourceMessages: EMPTY_MESSAGES,
    visibleMessages: EMPTY_MESSAGES,
    revertMessageID: undefined,
    suspendPartUpdates: Boolean(options?.suspendPartUpdates),
    list: [],
    indexById: new Map(),
    sourceParts: store.getState().part,
  })

  const getSnapshot = useCallback(() => {
    if (!sessionID) {
      return EMPTY_SESSION_MESSAGE_RECORDS
    }

    const state = store.getState()
    const suspendPartUpdates = Boolean(options?.suspendPartUpdates)
    const previousSnapshot =
      readCachedSessionMessageRecordsSnapshot(store, sessionID, suspendPartUpdates) ??
      (snapshotRef.current.sessionID === sessionID ? snapshotRef.current : undefined)

    const nextSnapshot = buildSessionMessageRecordsSnapshot(state, sessionID, previousSnapshot, suspendPartUpdates)
    snapshotRef.current = nextSnapshot
    rememberSessionMessageRecordsSnapshot(store, nextSnapshot)
    return nextSnapshot.list
  }, [options?.suspendPartUpdates, sessionID, store])

  const subscribe = useCallback(
    (notify: () => void) => {
      if (!sessionID) return () => undefined
      return subscribeSessionMessageRecords(store, sessionID, notify, Boolean(options?.suspendPartUpdates))
    },
    [options?.suspendPartUpdates, sessionID, store],
  )

  return React.useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}

/**
 * Ensures a session's messages are loaded into the sync store.
 * If the session exists in state.session but messages haven't been fetched
 * (state.message[sessionID] is absent), triggers a background API fetch.
 *
 * This covers the case where a user navigates to an old parent session
 * whose child session messages were never loaded — bootstrap only loads
 * session metadata, not messages.
 */

// Module-level in-flight tracking for useEnsureSessionMessages.
// Prevents redundant parallel fetches when multiple component instances
// (e.g. multiple ToolParts) request the same session's messages.
const _ensureMessagesLoading = new Set<string>()

export function useEnsureSessionMessages(sessionID: string, directory?: string) {
  const store = useDirectoryChildStore(directory)

  React.useEffect(() => {
    if (!sessionID) return

    const state = store.getState()
    // Already loaded into a renderable message/part snapshot — nothing to do.
    if (getSessionMaterializationStatus(state, sessionID).renderable) return
    // Session doesn't exist — nothing to load
    if (!state.session.some((s) => s.id === sessionID)) return

    const dir = directory ?? axCodeClient.getDirectory()
    const loadingKey = `${dir ?? ""}:${sessionID}`
    // Already loading this session for this directory
    if (_ensureMessagesLoading.has(loadingKey)) return

    _ensureMessagesLoading.add(loadingKey)

    void (async () => {
      try {
        // One request per key is already guaranteed here by `_ensureMessagesLoading`.
        await materializeSessionFromServer(dir ?? "", sessionID, store, () => true)
      } catch {
        // Transient failure — next navigation or reconnect will retry
      } finally {
        _ensureMessagesLoading.delete(loadingKey)
      }
    })()
  }, [sessionID, store, directory])
}

const EMPTY_PARTS: Part[] = []
const EMPTY_PERMISSION_REQUESTS: PermissionRequest[] = []
const EMPTY_QUESTION_REQUESTS: QuestionRequest[] = []
