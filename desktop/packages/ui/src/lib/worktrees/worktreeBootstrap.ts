import * as gitHttp from "@/lib/gitApiHttp"
import { normalizeWorktreePath } from "@/lib/worktrees/path"
import type { GitWorktreeBootstrapStatus } from "@/lib/api/types"

type WorktreeBootstrapState = GitWorktreeBootstrapStatus

const DEFAULT_TIMEOUT_MS = 5 * 60 * 1000
const POLL_INTERVAL_MS = 250

const state = new Map<string, WorktreeBootstrapState>()
const polls = new Map<string, ReturnType<typeof startBootstrapPoll>>()

const getKey = (directory: string): string => normalizeWorktreePath(directory)

const getGitWorktreeBootstrapStatus = async (directory: string): Promise<GitWorktreeBootstrapStatus> => {
  const runtimeGit = typeof window !== "undefined" ? window.__AX_CODE_DESKTOP_RUNTIME_APIS__?.git : undefined
  if (runtimeGit?.worktree?.bootstrapStatus) {
    return runtimeGit.worktree.bootstrapStatus(directory)
  }
  if (runtimeGit?.getGitWorktreeBootstrapStatus) {
    return runtimeGit.getGitWorktreeBootstrapStatus(directory)
  }
  return gitHttp.getGitWorktreeBootstrapStatus(directory)
}

export const markWorktreeBootstrapPending = (directory: string): void => {
  const key = getKey(directory)
  if (!key) {
    return
  }
  stopBootstrapPoll(key)
  state.set(key, {
    status: "pending",
    error: null,
    updatedAt: Date.now(),
  })
}

export const clearWorktreeBootstrapState = (directory: string): void => {
  const key = getKey(directory)
  if (!key) {
    return
  }
  state.delete(key)
  stopBootstrapPoll(key)
}

function stopBootstrapPoll(key: string) {
  const poll = polls.get(key)
  polls.delete(key)
  poll?.controller.abort(new Error("Worktree changed while waiting for setup"))
}

async function pollBootstrap(directory: string, key: string, signal: AbortSignal): Promise<void> {
  for (;;) {
    signal.throwIfAborted()
    const result = await getGitWorktreeBootstrapStatus(directory)
    // A native status request can still answer after its worktree was removed or replaced.
    signal.throwIfAborted()
    state.set(key, result)

    if (result.status === "ready") return
    if (result.status === "failed") throw new Error(result.error || "Worktree bootstrap failed")

    await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS))
  }
}

function startBootstrapPoll(directory: string, key: string) {
  const controller = new AbortController()
  const { signal } = controller
  const cancelled = new Promise<never>((_, reject) => {
    signal.addEventListener("abort", () => reject(signal.reason), { once: true })
  })
  const result = Promise.race([pollBootstrap(directory, key, signal), cancelled])
  return { controller, result, waiterCount: 0 }
}

export const waitForWorktreeBootstrap = async (directory: string, timeoutMs = DEFAULT_TIMEOUT_MS): Promise<void> => {
  const key = getKey(directory)
  if (!key) {
    return
  }

  const current = state.get(key)
  if (current?.status === "ready") {
    return
  }
  if (current?.status === "failed") {
    throw new Error(current.error || "Worktree bootstrap failed")
  }

  const poll = polls.get(key) ?? startBootstrapPoll(directory, key)
  polls.set(key, poll)
  poll.waiterCount += 1

  const timeout = Promise.withResolvers<never>()
  const timer = setTimeout(() => timeout.reject(new Error("Timed out waiting for worktree bootstrap")), timeoutMs)
  try {
    await Promise.race([poll.result, timeout.promise])
    poll.controller.signal.throwIfAborted()
  } finally {
    clearTimeout(timer)
    poll.waiterCount -= 1
    if (poll.waiterCount === 0 && polls.get(key) === poll) {
      stopBootstrapPoll(key)
    }
  }
}
