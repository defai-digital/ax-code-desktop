import { create } from "zustand"

type ShareRequest = { sessionId: string; directory: string }
export const useShareRequest = create<ShareRequest | null>(() => null)

// A sidebar selection may switch projects before the destination header mounts.
// Only that session can consume the gesture, and only during this transition.
export function requestSessionShare(sessionId: string, directory: string) {
  const request = { sessionId, directory }
  useShareRequest.setState(request, true)
  window.setTimeout(() => {
    if (useShareRequest.getState() === request) useShareRequest.setState(null, true)
  }, 5000)
}
