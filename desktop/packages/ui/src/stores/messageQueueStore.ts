import { create } from "zustand"
import { devtools, persist, createJSONStorage } from "zustand/middleware"
import { hasPersistedFields } from "@/lib/persistedFields"
import { updateDesktopSettings } from "@/lib/persistence"
import type { WorkModeId } from "@/lib/workMode"
import { getSafeStorage } from "./utils/safeStorage"
import type { AttachedFile } from "./types/sessionTypes"

export interface QueuedMessage {
  id: string
  content: string
  attachments?: AttachedFile[]
  /**
   * Written on a phone. `@` stays text: the desktop attaches a mentioned file without a tool permission, and the
   * person on the phone sees no attachment.
   */
  plainText?: boolean
  createdAt: number
  /**
   * Stable id for this entry's prompt, minted at the first dispatch attempt and reused
   * on every retry so the server (which uses it as the real user message id)
   * deduplicates an ambiguous or repeated send instead of delivering the prompt twice.
   * Minted at send time, not at queue time: the id is time-ordered and the message
   * store renders by id, so an id taken while the queue waited would sort the prompt
   * above the replies that arrived in the meantime.
   */
  messageId?: string
  /**
   * "sending" from the moment the auto-sender hands the entry to the runtime until that send returns. The entry stays
   * saved meanwhile, so quitting mid-send cannot lose the prompt (C UX-02). An entry still marked sending that this
   * window is not sending is unconfirmed: the runtime may already have it, so it is never sent again by itself or
   * folded into a composer send, and it clears once a message with its `messageId` is loaded. Absent means queued.
   */
  delivery?: "sending"
  /**
   * Send config captured at queue time — used as-is when auto-sending. The model is absent when
   * none was selected yet (the catalog was still loading): the send then uses the session's own,
   * and the entry still keeps the work mode it was queued in.
   */
  sendConfig?: {
    providerID?: string
    modelID?: string
    agent?: string
    variant?: string
    /** The work mode the entry was queued in. Absent means Agent: the entry is sent as typed. */
    workMode?: WorkModeId
  }
}

interface MessageQueueState {
  queuedMessages: Record<string, QueuedMessage[]> // sessionId → queue
  queueModeEnabled: boolean // global toggle
  /**
   * Queues stopped by an error in their session. Only Resume queue releases one: opening the session to read the
   * error does not, so a look never sends work (C UX-04). A hold lasts as long as its queue has entries.
   */
  heldQueues: Record<string, true>
}

interface MessageQueueActions {
  /** Returns false when the session's queue is full, so the caller can keep the input. */
  addToQueue: (sessionId: string, message: Omit<QueuedMessage, "id" | "createdAt">) => boolean
  /** Record the retry id minted for an entry at its first dispatch attempt. */
  assignMessageId: (sessionId: string, queuedMessageId: string, messageId: string) => void
  /** Mark an entry as being sent, or return it to the queue. */
  setDelivery: (sessionId: string, queuedMessageId: string, delivery: "sending" | undefined) => void
  removeFromQueue: (sessionId: string, messageId: string) => void
  popToInput: (sessionId: string, messageId: string) => QueuedMessage | null
  clearQueue: (sessionId: string) => void
  /** Drop queues for deleted sessions so persisted storage stays bounded. */
  clearSessions: (sessionIds: Iterable<string>) => void
  clearAllQueues: () => void
  setQueueMode: (enabled: boolean) => void
  getQueueForSession: (sessionId: string) => QueuedMessage[]
  /** Stop auto-send for a session's queue; does nothing when the session has nothing queued. */
  holdQueue: (sessionId: string) => void
  /** Release a held queue, so it sends on the session's next idle. */
  resumeQueue: (sessionId: string) => void
}

type MessageQueueStore = MessageQueueState & MessageQueueActions

/** Cap per-session queue length to bound localStorage / memory growth (STAB-12). */
export const MESSAGE_QUEUE_MAX_PER_SESSION = 50

const QUEUE_STORAGE_KEY = "message-queue-store"
const DISPATCH_CLAIM_PREFIX = "oc.queue.dispatch."

const isPersistedAttachment = (value: unknown): value is AttachedFile => {
  if (!value || typeof value !== "object") return false
  const attachment = value as Partial<AttachedFile>
  return (
    typeof attachment.id === "string" &&
    typeof attachment.filename === "string" &&
    typeof attachment.mimeType === "string" &&
    typeof attachment.dataUrl === "string" &&
    typeof attachment.size === "number" &&
    Number.isFinite(attachment.size) &&
    attachment.size >= 0 &&
    ["local", "server", "mcp-resource"].includes(attachment.source ?? "") &&
    (attachment.serverPath === undefined || typeof attachment.serverPath === "string") &&
    (attachment.resource === undefined ||
      (attachment.resource !== null &&
        typeof attachment.resource.clientName === "string" &&
        typeof attachment.resource.uri === "string"))
  )
}

// A valid-JSON but wrong-shaped persisted payload must not poison the store: the
// default merge would accept `queuedMessages: null` and the next session lookup
// would throw on `null[sessionId]`.
const sanitizePersistedQueues = (value: unknown): Record<string, QueuedMessage[]> => {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {}
  }
  const result: Record<string, QueuedMessage[]> = {}
  for (const [sessionId, queue] of Object.entries(value as Record<string, unknown>)) {
    if (!Array.isArray(queue)) continue
    const entries = queue
      .filter((entry): entry is QueuedMessage =>
        Boolean(
          entry &&
            typeof entry === "object" &&
            typeof (entry as QueuedMessage).id === "string" &&
            typeof (entry as QueuedMessage).content === "string" &&
            typeof (entry as QueuedMessage).createdAt === "number",
        ),
      )
      .map((stored) => {
        // Only a sending mark with the retry id it was sent under is kept: without that id the entry could never be
        // matched to a delivered message, and an unknown value is not a state the chip can show.
        const { delivery, ...rest } = stored
        const entry: QueuedMessage =
          delivery === "sending" && typeof stored.messageId === "string" ? { ...rest, delivery } : rest
        if (entry.attachments === undefined) return entry
        // A chip is removed before Edit spreads its attachments into the composer. An invalid
        // list or entry must not throw after that removal and lose the queued prompt.
        return {
          ...entry,
          attachments: Array.isArray(entry.attachments) ? entry.attachments.filter(isPersistedAttachment) : [],
        }
      })
    if (entries.length > 0) {
      result[sessionId] = entries
    }
  }
  return result
}

// Long enough to cover the gap until the other window notices the removal through
// its storage event, short enough that a stale claim cannot block a real retry.
const DISPATCH_CLAIM_TTL_MS = 60_000

// Read-back detects an overwritten claim in older clients without Web Locks.
// Cross-window exclusion requires the browser lock around the entire claim.
const claimOwnerToken = (): string => `${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`

const parseClaimTimestamp = (value: string | null): number | null => {
  if (value === null) return null
  const claimedAt = Number(value.split(":", 1)[0])
  return Number.isFinite(claimedAt) ? claimedAt : null
}

/**
 * Cross-window claim for one queued entry. Both windows can see the same busy → idle
 * edge and each would dispatch the entry; the first to claim it sends, the other
 * skips. Expired claims are pruned on the way through so the keys stay bounded.
 */
const claimQueuedDispatchInStorage = (messageId: string): boolean => {
  if (typeof window === "undefined") return true
  try {
    const storage = window.localStorage
    const now = Date.now()
    const expired: string[] = []
    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index)
      if (!key || !key.startsWith(DISPATCH_CLAIM_PREFIX)) continue
      const claimedAt = parseClaimTimestamp(storage.getItem(key))
      if (claimedAt === null || now - claimedAt >= DISPATCH_CLAIM_TTL_MS) expired.push(key)
    }
    for (const key of expired) storage.removeItem(key)

    const key = `${DISPATCH_CLAIM_PREFIX}${messageId}`
    const claimedAt = parseClaimTimestamp(storage.getItem(key))
    if (claimedAt !== null && now - claimedAt < DISPATCH_CLAIM_TTL_MS) return false

    const token = claimOwnerToken()
    storage.setItem(key, `${now}:${token}`)
    // Read back: a concurrent claim from another window overwrote our token, so
    // this window must not send the entry as well.
    return storage.getItem(key) === `${now}:${token}`
  } catch {
    // Storage unavailable: behave as before (single-window assumption).
    return true
  }
}

/** Serialize the check/write/read across windows in the same browser origin. */
export const claimQueuedDispatch = async (messageId: string): Promise<boolean> => {
  if (typeof navigator !== "undefined" && navigator.locks) {
    try {
      return await navigator.locks.request(`${DISPATCH_CLAIM_PREFIX}${messageId}`, () =>
        claimQueuedDispatchInStorage(messageId),
      )
    } catch {
      // A refused lock is not ownership. Keep the queued entry available for retry.
      return false
    }
  }
  // Legacy/non-secure browser contexts retain best-effort storage coordination.
  return claimQueuedDispatchInStorage(messageId)
}

export const releaseQueuedDispatchClaim = (messageId: string): void => {
  if (typeof window === "undefined") return
  try {
    window.localStorage.removeItem(`${DISPATCH_CLAIM_PREFIX}${messageId}`)
  } catch {
    /* ignore */
  }
}

// A hold belongs to the queue it stopped: once that queue is empty, a later queue starts unheld.
const holdsWithQueues = (
  heldQueues: Record<string, true>,
  queuedMessages: Record<string, QueuedMessage[]>,
): Record<string, true> => {
  const kept = Object.keys(heldQueues).filter((sessionId) => (queuedMessages[sessionId]?.length ?? 0) > 0)
  if (kept.length === Object.keys(heldQueues).length) return heldQueues
  return Object.fromEntries(kept.map((sessionId) => [sessionId, true as const]))
}

const sanitizePersistedHolds = (
  value: unknown,
  queuedMessages: Record<string, QueuedMessage[]>,
): Record<string, true> => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {}
  const held: Record<string, true> = {}
  for (const [sessionId, flag] of Object.entries(value as Record<string, unknown>)) {
    if (flag === true) held[sessionId] = true
  }
  return holdsWithQueues(held, queuedMessages)
}

/** Entries a send may take: an entry being sent, or whose send is unconfirmed, is not offered again. */
export const isQueuedMessageSendable = (message: QueuedMessage): boolean => message.delivery !== "sending"

export const useMessageQueueStore = create<MessageQueueStore>()(
  devtools(
    persist(
      (set, get) => ({
        queuedMessages: {},
        queueModeEnabled: true,
        heldQueues: {},

        addToQueue: (sessionId, message) => {
          const currentQueue = get().queuedMessages[sessionId] ?? []
          // Refuse instead of trimming: the oldest entry is the next one to send, and
          // dropping it silently lost a message the user had already written. The
          // caller keeps the input it was about to queue.
          if (currentQueue.length >= MESSAGE_QUEUE_MAX_PER_SESSION) {
            return false
          }

          const id = `queued-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`
          const queuedMessage: QueuedMessage = {
            id,
            content: message.content,
            attachments: message.attachments,
            ...(message.plainText && { plainText: true }),
            createdAt: Date.now(),
            sendConfig: message.sendConfig,
          }

          set((state) => ({
            queuedMessages: {
              ...state.queuedMessages,
              [sessionId]: [...(state.queuedMessages[sessionId] ?? []), queuedMessage],
            },
          }))
          return true
        },

        assignMessageId: (sessionId, queuedMessageId, messageId) => {
          set((state) => {
            const currentQueue = state.queuedMessages[sessionId] ?? []
            const index = currentQueue.findIndex((message) => message.id === queuedMessageId)
            if (index === -1 || currentQueue[index].messageId === messageId) {
              return state
            }
            const nextQueue = currentQueue.slice()
            nextQueue[index] = { ...nextQueue[index], messageId }
            return { queuedMessages: { ...state.queuedMessages, [sessionId]: nextQueue } }
          })
        },

        setDelivery: (sessionId, queuedMessageId, delivery) => {
          set((state) => {
            const currentQueue = state.queuedMessages[sessionId] ?? []
            const index = currentQueue.findIndex((message) => message.id === queuedMessageId)
            if (index === -1 || currentQueue[index].delivery === delivery) {
              return state
            }
            const { delivery: _previous, ...rest } = currentQueue[index]
            void _previous
            const nextQueue = currentQueue.slice()
            nextQueue[index] = delivery ? { ...rest, delivery } : rest
            return { queuedMessages: { ...state.queuedMessages, [sessionId]: nextQueue } }
          })
        },

        removeFromQueue: (sessionId, messageId) => {
          set((state) => {
            const currentQueue = state.queuedMessages[sessionId] ?? []
            const newQueue = currentQueue.filter((m) => m.id !== messageId)

            if (newQueue.length === 0) {
              const { [sessionId]: _removed, ...rest } = state.queuedMessages
              void _removed
              return { queuedMessages: rest, heldQueues: holdsWithQueues(state.heldQueues, rest) }
            }

            return {
              queuedMessages: {
                ...state.queuedMessages,
                [sessionId]: newQueue,
              },
            }
          })
        },

        popToInput: (sessionId, messageId) => {
          const state = get()
          const currentQueue = state.queuedMessages[sessionId] ?? []
          const message = currentQueue.find((m) => m.id === messageId)

          if (!message) {
            return null
          }

          // Remove from queue
          set((prevState) => {
            const queue = prevState.queuedMessages[sessionId] ?? []
            const newQueue = queue.filter((m) => m.id !== messageId)

            if (newQueue.length === 0) {
              const { [sessionId]: _removed, ...rest } = prevState.queuedMessages
              void _removed
              return { queuedMessages: rest, heldQueues: holdsWithQueues(prevState.heldQueues, rest) }
            }

            return {
              queuedMessages: {
                ...prevState.queuedMessages,
                [sessionId]: newQueue,
              },
            }
          })

          return message
        },

        clearQueue: (sessionId) => {
          set((state) => {
            const { [sessionId]: _removed, ...rest } = state.queuedMessages
            void _removed
            return { queuedMessages: rest, heldQueues: holdsWithQueues(state.heldQueues, rest) }
          })
        },

        clearSessions: (sessionIds) => {
          const idSet = sessionIds instanceof Set ? sessionIds : new Set(sessionIds)
          if (idSet.size === 0) return
          set((state) => {
            let changed = false
            const queuedMessages = { ...state.queuedMessages }
            for (const sessionId of idSet) {
              if (sessionId in queuedMessages) {
                delete queuedMessages[sessionId]
                changed = true
              }
            }
            return changed ? { queuedMessages, heldQueues: holdsWithQueues(state.heldQueues, queuedMessages) } : state
          })
        },

        clearAllQueues: () => {
          set({ queuedMessages: {}, heldQueues: {} })
        },

        setQueueMode: (enabled) => {
          set({ queueModeEnabled: enabled })
          // Persist to settings.json (async, fire-and-forget)
          void updateDesktopSettings({ queueModeEnabled: enabled })
        },

        getQueueForSession: (sessionId) => {
          return get().queuedMessages[sessionId] ?? []
        },

        holdQueue: (sessionId) => {
          set((state) => {
            if ((state.queuedMessages[sessionId]?.length ?? 0) === 0 || state.heldQueues[sessionId]) return state
            return { heldQueues: { ...state.heldQueues, [sessionId]: true } }
          })
        },

        resumeQueue: (sessionId) => {
          set((state) => {
            if (!state.heldQueues[sessionId]) return state
            const { [sessionId]: _released, ...rest } = state.heldQueues
            void _released
            return { heldQueues: rest }
          })
        },
      }),
      {
        name: "message-queue-store",
        storage: createJSONStorage(() => getSafeStorage()),
        partialize: (state) => ({
          queuedMessages: state.queuedMessages,
          queueModeEnabled: state.queueModeEnabled,
          heldQueues: state.heldQueues,
        }),
        merge: (persistedState, currentState) => {
          if (!hasPersistedFields(persistedState, ["queuedMessages", "queueModeEnabled"])) return currentState
          const persisted = persistedState as Partial<MessageQueueState> | undefined
          const queuedMessages = sanitizePersistedQueues(persisted?.queuedMessages)
          return {
            ...currentState,
            // Storage is untrusted data: restore only validated fields so stale or malformed
            // action-name properties cannot replace the live queue methods.
            queuedMessages,
            // A hold survives a restart, so a relaunch never sends a queue its session's error stopped.
            heldQueues: sanitizePersistedHolds(persisted?.heldQueues, queuedMessages),
            queueModeEnabled:
              typeof persisted?.queueModeEnabled === "boolean"
                ? persisted.queueModeEnabled
                : currentState.queueModeEnabled,
          }
        },
      },
    ),
    {
      name: "message-queue-store",
    },
  ),
)

// The queue is a shared, persisted resource: a removal in one window must reach the
// other, or the other window keeps a stale entry and dispatches it again. Storage
// events only fire in the *other* windows, so this cannot loop.
if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key !== QUEUE_STORAGE_KEY) return
    void useMessageQueueStore.persist.rehydrate()
  })
}
