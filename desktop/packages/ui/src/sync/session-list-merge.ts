/**
 * The directory store keeps its session list sorted by id (`Binary.search` inserts
 * there, and lookups binary-search the same array), while `session.list` is asked
 * for `roots: true` only. The event pipeline inserts child (subagent) sessions as
 * they appear, and the session lifecycle, notification and parent-resync paths read
 * them back out of that list, so a re-bootstrap must carry the children it already
 * knows instead of erasing them until they announce themselves again.
 *
 * Exposed for unit testing. Not part of the stable consumer surface.
 */
export interface SessionListEntry {
  readonly id: string
  readonly parentID?: string | null
  readonly time?: { readonly updated?: number }
}

const byId = <T extends SessionListEntry>(a: T, b: T) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

export function mergeSessionListPage<T extends SessionListEntry>(
  page: readonly T[],
  current: readonly T[],
  {
    knownBeforeRequest,
    removedDuringRequest,
    retainOutsidePage,
  }: {
    knownBeforeRequest?: ReadonlyMap<string, T>
    removedDuringRequest?: ReadonlySet<string>
    retainOutsidePage?: ReadonlySet<string>
  } = {},
): T[] {
  const currentById = new Map(current.map((session) => [session.id, session]))
  const listed = new Set<string>()
  const merged: T[] = []

  for (const session of page) {
    listed.add(session.id)
    const currentEntry = currentById.get(session.id)
    if (!currentEntry) {
      // It existed when the request went out and is gone now: the session was deleted or
      // archived while the page was in flight, so the page's copy is stale.
      if (knownBeforeRequest?.has(session.id) || removedDuringRequest?.has(session.id)) {
        continue
      }
      merged.push(session)
      continue
    }

    const currentUpdated = currentEntry.time?.updated
    const pageUpdated = session.time?.updated
    const order =
      typeof currentUpdated === "number" && typeof pageUpdated === "number" ? currentUpdated - pageUpdated : 0
    // An event can change session metadata without advancing time.updated.
    const changedDuringRequest = knownBeforeRequest && knownBeforeRequest.get(session.id) !== currentEntry
    if (order > 0 || (order === 0 && changedDuringRequest)) {
      merged.push(currentEntry)
      continue
    }
    merged.push(session)
  }

  for (const session of current) {
    if (listed.has(session.id)) {
      continue
    }
    // A full page can omit roots still in use because it only lists the most recent ones.
    if (
      session.parentID ||
      retainOutsidePage?.has(session.id) ||
      (knownBeforeRequest && knownBeforeRequest.get(session.id) !== session)
    ) {
      merged.push(session)
    }
  }

  return merged.sort(byId)
}
