import type { AxCodeClient, Session } from "@defai-digital/ax-code-sdk/v2/client"
import { describe, expect, test, vi } from "vitest"
import { ChildStoreManager } from "./child-store"
import { createEventRoutingIndex } from "./event-routing"
import { noteRemovalDuringSessionListRefresh, refreshDirectorySessionList } from "./session-list-loader"
import { handleEvent } from "./sync-context-impl"
import { retainSessionLoad } from "./session-load-cache"
import { retry } from "./retry"

const session: Session = {
  id: "session",
  slug: "session",
  projectID: "project",
  directory: "/repo",
  title: "Session",
  version: "1",
  time: { created: 1, updated: 100 },
}

function setup() {
  const manager = new ChildStoreManager()
  const store = manager.ensureChild("/repo", { bootstrap: false })
  store.setState({ session: [session], sessionTotal: 1, limit: 50 })
  const list = vi.fn(
    async (): Promise<{ data?: Session[]; error?: unknown; response?: { status: number } }> => ({
      data: [structuredClone(session)],
    }),
  )
  const sdk = { session: { list } } as unknown as AxCodeClient
  const refresh = () => refreshDirectorySessionList({ sdk, directory: "/repo", store })
  return { manager, store, list, refresh }
}

describe("refreshDirectorySessionList", () => {
  test("does not publish unchanged list snapshots", async () => {
    const { store, refresh } = setup()
    const write = vi.spyOn(store, "setState")
    await refresh()
    expect(write).not.toHaveBeenCalled()
  })

  test("discovers CLI sessions and preserves known child sessions", async () => {
    const { store, list, refresh } = setup()
    const child = { ...session, id: "child", parentID: session.id }
    const external = { ...session, id: "external", time: { created: 1, updated: 200 } }
    store.setState({ session: [child, session] })
    list.mockResolvedValue({ data: [external, session] })
    await refresh()
    expect(store.getState().session).toEqual([child, external, session])
    expect(store.getState().sessionTotal).toBe(2)
  })

  test("preserves sessions on SDK errors and retains status for bootstrap retry", async () => {
    const { store, list, refresh } = setup()
    list.mockResolvedValue({ error: { message: "offline" }, response: { status: 503 } })
    const before = store.getState()
    await expect(refresh()).rejects.toMatchObject({ status: 503 })
    expect(store.getState()).toBe(before)
  })

  test("bootstrap retries transport failures that do not carry an HTTP status", async () => {
    const { list, refresh } = setup()
    list.mockResolvedValueOnce({ error: { message: "Failed to fetch" } })
    await retry(refresh, { delay: 0 })
    expect(list).toHaveBeenCalledTimes(2)
  })

  test("preserves the existing list when bootstrap HTTP returns an empty warmup snapshot", async () => {
    const { store, list, refresh } = setup()
    list.mockResolvedValue({ data: [] })
    const before = store.getState()
    await refresh()
    expect(store.getState()).toBe(before)
  })

  test("does not overwrite newer session metadata that arrives during the request", async () => {
    const { store, list, refresh } = setup()
    const newer = { ...session, title: "Renamed", time: { created: 1, updated: 200 } }
    list.mockImplementationOnce(async () => {
      store.setState({ session: [newer] })
      return { data: [session] }
    })
    await refresh()
    expect(store.getState().session[0]).toBe(newer)
  })

  test("does not overwrite newer metadata for a session discovered during the request", async () => {
    const { store, list, refresh } = setup()
    const current = { ...session, id: "created", title: "Event title", time: { created: 1, updated: 200 } }
    const stalePage = { ...current, title: "Page title", time: { created: 1, updated: 100 } }
    list.mockImplementationOnce(async () => {
      store.setState({ session: [current, session], sessionTotal: 2 })
      return { data: [session, stalePage] }
    })
    await refresh()
    expect(store.getState().session[0]).toBe(current)
  })

  test("counts a root session created while the request is in flight", async () => {
    const { store, list, refresh } = setup()
    const created = { ...session, id: "created", title: "Created" }
    list.mockImplementationOnce(async () => {
      store.setState({ session: [created, session], sessionTotal: 2 })
      return { data: [session] }
    })
    await refresh()
    expect(store.getState().session).toEqual([created, session])
    expect(store.getState().sessionTotal).toBe(2)
  })

  test("does not count a root session deleted while the request is in flight", async () => {
    const { store, list, refresh } = setup()
    list.mockImplementationOnce(async () => {
      noteRemovalDuringSessionListRefresh(store, session.id)
      store.setState({ session: [], sessionTotal: 0 })
      return { data: [session] }
    })
    await refresh()
    expect(store.getState().session).toEqual([])
    expect(store.getState().sessionTotal).toBe(0)
  })

  test("ignores an older overlapping page after a newer refresh has been applied", async () => {
    const { store, list, refresh } = setup()
    const removed = { ...session, id: "removed" }
    const older = Promise.withResolvers<{ data: Session[] }>()
    list.mockReturnValueOnce(older.promise)

    const first = refresh()
    await refresh()
    older.resolve({ data: [session, removed] })
    await first

    expect(store.getState().session).toEqual([session])
    expect(store.getState().sessionTotal).toBe(1)
  })

  test("a newer page can remove a row that only the older overlapping page supplied", async () => {
    const { manager, store, list, refresh } = setup()
    store.setState({ status: "complete" })
    const removed = { ...session, id: "removed" }
    const created = { ...session, id: "created" }
    const older = Promise.withResolvers<{ data: Session[] }>()
    const newer = Promise.withResolvers<{ data: Session[] }>()
    list.mockReturnValueOnce(older.promise).mockReturnValueOnce(newer.promise)

    const first = refresh()
    const second = refresh()
    handleEvent("/repo", { type: "session.created", properties: { info: created } }, manager, createEventRoutingIndex())
    older.resolve({ data: [session, removed] })
    await first
    expect(store.getState().session).toEqual([created, removed, session])
    newer.resolve({ data: [session] })
    await second

    expect(store.getState().session).toEqual([created, session])
    expect(store.getState().sessionTotal).toBe(2)
  })

  test("a newer overlapping page can restore a row omitted from the older page", async () => {
    const { store, list, refresh } = setup()
    const other = { ...session, id: "other" }
    store.setState({ status: "complete", session: [other, session], sessionTotal: 2 })
    const older = Promise.withResolvers<{ data: Session[] }>()
    const newer = Promise.withResolvers<{ data: Session[] }>()
    list.mockReturnValueOnce(older.promise).mockReturnValueOnce(newer.promise)

    const first = refresh()
    const second = refresh()
    older.resolve({ data: [other] })
    await first
    expect(store.getState().session).toEqual([other])
    newer.resolve({ data: [other, session] })
    await second

    expect(store.getState().session).toEqual([other, session])
    expect(store.getState().sessionTotal).toBe(2)
  })

  test("restores a root that the event cache evicted while the root page was in flight", async () => {
    const { manager, store, list, refresh } = setup()
    const roots = [
      { ...session, id: "a-root" },
      ...Array.from({ length: 49 }, (_, index) => ({ ...session, id: `root-${String(index).padStart(2, "0")}` })),
    ]
    store.setState({ status: "complete", session: roots, sessionTotal: roots.length })
    const response = Promise.withResolvers<{ data: Session[] }>()
    list.mockReturnValueOnce(response.promise)
    const pending = refresh()

    const child = { ...session, id: "z-child", parentID: roots[1].id }
    handleEvent("/repo", { type: "session.created", properties: { info: child } }, manager, createEventRoutingIndex())
    expect(store.getState().session).not.toContain(roots[0])

    response.resolve({ data: roots })
    await pending

    expect(store.getState().session).toEqual([...roots, child])
    expect(store.getState().sessionTotal).toBe(roots.length)
  })

  test("keeps an event field change that leaves the session timestamp unchanged", async () => {
    const { store, list, refresh } = setup()
    const current = { ...session, share: { url: "https://example.test/share" } }
    list.mockImplementationOnce(async () => {
      store.setState({ session: [current] })
      return { data: [session] }
    })

    await refresh()

    expect(store.getState().session[0]).toBe(current)
  })

  test("keeps older roots in use outside a full page of newer roots", async () => {
    const { store, list, refresh } = setup()
    const idle = { ...session, id: "idle" }
    store.setState({
      session: [idle, session],
      sessionTotal: 2,
      session_status: { [session.id]: { type: "busy" } },
    })
    const page = Array.from({ length: 50 }, (_, index) => ({
      ...session,
      id: `new-${index}`,
      time: { created: 1, updated: 200 + index },
    }))
    list.mockResolvedValue({ data: page })

    await refresh()

    expect(store.getState().session).toContain(session)
    expect(store.getState().session).not.toContain(idle)
    expect(store.getState().sessionTotal).toBe(51)
  })

  test("still drops a missing root when the page is complete", async () => {
    const { store, list, refresh } = setup()
    const remaining = { ...session, id: "remaining" }
    store.setState({ session: [remaining, session], sessionTotal: 2 })
    list.mockResolvedValue({ data: [remaining] })

    await refresh()

    expect(store.getState().session).toEqual([remaining])
    expect(store.getState().sessionTotal).toBe(1)
  })

  test("clears stale roots when a running directory becomes empty", async () => {
    const { store, list, refresh } = setup()
    store.setState({ status: "complete" })
    list.mockResolvedValue({ data: [] })

    await refresh()

    expect(store.getState().session).toEqual([])
    expect(store.getState().sessionTotal).toBe(0)
  })

  test("does not restore archived sessions returned by the runtime root list", async () => {
    const { store, list, refresh } = setup()
    const archived = { ...session, time: { ...session.time, archived: 200 } }
    list.mockResolvedValue({ data: [archived] })

    await refresh()

    expect(store.getState().session).toEqual([])
    expect(store.getState().sessionTotal).toBe(0)
  })

  test("does not overwrite a concurrent unarchive with an archived HTTP row", async () => {
    const { store, list, refresh } = setup()
    store.setState({ status: "complete", session: [], sessionTotal: 0 })
    const archived = { ...session, time: { ...session.time, archived: 200 } }
    list.mockImplementationOnce(async () => {
      store.setState({ session: [session], sessionTotal: 1 })
      return { data: [archived] }
    })

    await refresh()

    expect(store.getState().session).toEqual([session])
    expect(store.getState().sessionTotal).toBe(1)
  })

  test("does not insert a previously unknown row removed by an event during the request", async () => {
    const { manager, store, list, refresh } = setup()
    const removed = { ...session, id: "unseen" }
    const response = Promise.withResolvers<{ data: Session[] }>()
    list.mockReturnValueOnce(response.promise)
    const pending = refresh()

    handleEvent(
      "/repo",
      { type: "session.updated", properties: { info: { ...removed, time: { ...removed.time, archived: 200 } } } },
      manager,
      createEventRoutingIndex(),
    )
    response.resolve({ data: [session, removed] })
    await pending
    expect(store.getState().session).toEqual([session])

    // A later refresh may discover the session was unarchived.
    list.mockResolvedValueOnce({ data: [session, removed] })
    await refresh()
    expect(store.getState().session).toEqual([session, removed])
  })

  test("a stale archive event leaves an active session's pending content read intact", async () => {
    const { manager, store } = setup()
    const active = { ...session, time: { ...session.time, updated: 300 } }
    store.setState({ session: [active] })
    const lease = retainSessionLoad("/repo", session.id)

    try {
      handleEvent(
        "/repo",
        { type: "session.updated", properties: { info: { ...session, time: { ...session.time, archived: 200 } } } },
        manager,
        createEventRoutingIndex(),
      )
      expect(store.getState().session).toEqual([active])
      expect(lease.isCurrent()).toBe(true)
    } finally {
      lease.release()
    }
  })

  test("repairs a stale total without replacing an unchanged session snapshot", async () => {
    const { store, refresh } = setup()
    const sessions = store.getState().session
    store.setState({ sessionTotal: 0 })
    await refresh()
    expect(store.getState().session).toBe(sessions)
    expect(store.getState().sessionTotal).toBe(1)
  })
})
