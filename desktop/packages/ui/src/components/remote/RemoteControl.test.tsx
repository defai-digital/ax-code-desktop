import React, { act } from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

import { cleanup, render, within } from "@/test/dom"
import type { PermissionRequest } from "@/types/permission"
import type { QuestionRequest } from "@/types/question"
import type { Request } from "./projection"
import { RemoteControl } from "./RemoteControl"
import { requestSessionShare, useShareRequest } from "./shareRequest"

const session = vi.hoisted(() => ({
  status: undefined as { type: string } | undefined,
  permissions: [] as PermissionRequest[],
  questions: [] as QuestionRequest[],
  records: [] as unknown[],
  archived: [] as { id: string }[],
  directory: "/repo" as string | null,
  current: "first",
}))
const dialog = vi.hoisted(() => ({ close: () => {} }))
const closeDialog = () => dialog.close()
const actions = vi.hoisted(() => ({
  sendMessage: vi.fn(),
  addToQueue: vi.fn(),
  respondToPermission: vi.fn(),
  respondToQuestion: vi.fn(),
  abortCurrentOperation: vi.fn(),
}))

vi.mock("@/lib/i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }))
vi.mock("@/sync/sync-context", () => ({
  useDirectoryChildStore: () => undefined,
  useDirectorySync: () => "",
  useSessionMessageRecords: () => session.records,
  useSessionStatus: () => session.status,
  useEnsureSessionMessages: () => {},
}))
vi.mock("@/components/chat/hooks/useScopedBlockingRequests", () => ({
  useScopedQuestions: () => session.questions,
  useScopedPermissions: () => session.permissions,
}))
vi.mock("@/sync/session-actions", () => actions)
vi.mock("@/sync/session-ui-store", () => ({
  useSessionUIStore: {
    getState: () => ({
      currentSessionId: session.current,
      getDirectoryForSession: () => session.directory,
      sendMessage: actions.sendMessage,
    }),
  },
}))
vi.mock("@/stores/messageQueueStore", () => ({
  useMessageQueueStore: { getState: () => ({ addToQueue: actions.addToQueue }) },
}))
vi.mock("@/stores/permissionStore", () => ({ usePermissionStore: () => false }))
vi.mock("@/stores/useGlobalSessionsStore", () => ({
  useGlobalSessionsStore: { getState: () => ({ activeSessions: [], archivedSessions: session.archived }) },
}))
vi.mock("@/hooks/useQueuedMessageAutoSend", () => ({
  resolveSessionSendConfig: () => ({ providerID: "fixture", modelID: "fixture" }),
}))
vi.mock("@/lib/ax-code/client", () => ({ ascendingId: () => "msg_test" }))
vi.mock("@/components/ui/dialog", () => ({
  Dialog: (props: { open: boolean; onOpenChange: (open: boolean) => void; children: React.ReactNode }) => {
    dialog.close = () => props.onOpenChange(false)
    return props.open ? <div>{props.children}</div> : null
  },
  DialogContent: "section",
  DialogDescription: "p",
  DialogTitle: "h2",
}))

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] })
  Object.assign(session, { status: undefined, permissions: [], questions: [], directory: "/repo", current: "first" })
  session.archived = []
  session.records = [{ info: { id: "last", role: "user" }, parts: [] }]
  for (const action of Object.values(actions)) action.mockReset().mockResolvedValue(true)
  actions.addToQueue.mockReturnValue(true)
})
afterEach(() => {
  cleanup()
  useShareRequest.setState(null, true)
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const view = (sessionId?: string) => (
  <React.StrictMode>
    <RemoteControl current={sessionId ? { sessionId, directory: "/repo", title: sessionId } : undefined} />
  </React.StrictMode>
)
const click = (container: HTMLElement, name: string) =>
  act(async () => within(container).getByRole("button", { name }).click())
const poll = () => act(async () => vi.advanceTimersByTimeAsync(1500))

/** A host that has an approved phone and offers `pending` until a result for it arrives. */
function connectedHost(pending?: Request) {
  const host = { pending, results: [] as unknown[], calls: [] as string[] }
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body))
    host.calls.push(body.action)
    if (body.action === "consume") return Response.json({ accepted: body.id === host.pending?.id })
    if (body.action === "stop") return Response.json({ state: "ended" })
    if (body.result) {
      host.results.push(body.result)
      if (body.result.id === host.pending?.id) host.pending = undefined
    }
    return Response.json({
      state: "live",
      owner: body.action === "start" ? "owner" : undefined,
      pending: host.pending,
    })
  })
  return host
}

it("starts from the title bar without configuration and explains a second-window conflict", async () => {
  const fetch = vi.fn().mockResolvedValue(new Response(null, { status: 409 }))
  vi.stubGlobal("fetch", fetch)
  const { container } = render(view("first"))
  expect(fetch).not.toHaveBeenCalled()
  await click(container, "remote.name")
  expect(fetch).toHaveBeenCalledTimes(1)
  expect(within(container).getByRole("status").textContent).toContain("remote.busy")
})

it("runs a phone message without a desktop decision", async () => {
  const host = connectedHost({ id: 1, kind: "message", text: "Continue" })
  const { container } = render(view("first"))
  await click(container, "remote.name")
  expect(actions.sendMessage).toHaveBeenCalledTimes(1)
  expect(actions.sendMessage.mock.calls[0].slice(0, 3)).toEqual(["Continue", "fixture", "fixture"])
  expect(actions.sendMessage.mock.calls[0].at(-1)).toEqual({ sessionId: "first", messageId: "msg_test" })
  await poll()
  await poll()
  expect(host.results).toEqual([{ id: 1, status: "sent" }])
  expect(actions.sendMessage).toHaveBeenCalledTimes(1)
  expect(container.textContent).toContain("Continue")
})

it("runs a phone message while the messages of an off-screen conversation load again", async () => {
  session.records = []
  const host = connectedHost({ id: 1, kind: "message", text: "Continue" })
  const { container } = render(view("first"))
  await click(container, "remote.name")
  await poll()
  expect(host.results).toEqual([{ id: 1, status: "sent" }])
})

it("queues a phone message while a run is working and stops the run on request", async () => {
  session.status = { type: "busy" }
  const host = connectedHost({ id: 1, kind: "message", text: "Next" })
  const { container } = render(view("first"))
  await click(container, "remote.name")
  await poll()
  expect(actions.sendMessage).not.toHaveBeenCalled()
  expect(actions.addToQueue).toHaveBeenCalledWith("first", expect.objectContaining({ content: "Next", plainText: true }))
  host.pending = { id: 2, kind: "stop" }
  await poll()
  await poll()
  expect(actions.abortCurrentOperation).toHaveBeenCalledWith("first")
  expect(host.results).toEqual([
    { id: 1, status: "queued" },
    { id: 2, status: "sent" },
  ])
})

it("answers a subagent's tool request in the subagent's session, and only the one the phone showed", async () => {
  session.permissions = [
    { id: "p1", sessionID: "child", permission: "read", patterns: ["a.ts"], metadata: {}, always: [] },
  ]
  const host = connectedHost({ id: 1, kind: "permission", target: "other", reply: "once" })
  const { container } = render(view("first"))
  await click(container, "remote.name")
  await poll()
  expect(actions.respondToPermission).not.toHaveBeenCalled()
  host.pending = { id: 2, kind: "permission", target: "p1", reply: "once" }
  await poll()
  await poll()
  expect(actions.respondToPermission.mock.calls).toEqual([["child", "p1", "once"]])
  expect(host.results).toEqual([
    { id: 1, status: "declined" },
    { id: 2, status: "sent" },
  ])
})

it("reports an uncertain result once and never sends again", async () => {
  actions.sendMessage.mockRejectedValue(new Error("offline"))
  const host = connectedHost({ id: 1, kind: "message", text: "Continue" })
  const { container } = render(view("first"))
  await click(container, "remote.name")
  await poll()
  await poll()
  expect(host.results).toEqual([{ id: 1, status: "unknown" }])
  expect(actions.sendMessage).toHaveBeenCalledTimes(1)
})

it("waits for the desktop only when the owner asked for it", async () => {
  const host = connectedHost()
  const { container } = render(view("first"))
  await click(container, "remote.name")
  await act(async () => container.querySelector<HTMLElement>("[role=checkbox]")?.click())
  host.pending = { id: 1, kind: "message", text: "Continue" }
  await poll()
  await poll()
  expect(actions.sendMessage).not.toHaveBeenCalled()
  await click(container, "chat.permissionRequest.actions.reject")
  host.pending = { id: 2, kind: "message", text: "Again" }
  await poll()
  await click(container, "rightSidebar.contextNotesTodo.sendDialog.actions.send")
  await poll()
  expect(actions.sendMessage).toHaveBeenCalledTimes(1)
  expect(host.results).toEqual([
    { id: 1, status: "declined" },
    { id: 2, status: "sent" },
  ])
})

it("opens once for a waiting request, so the user can close it and read the conversation", async () => {
  const host = connectedHost()
  const { container } = render(view("first"))
  await click(container, "remote.name")
  await act(async () => container.querySelector<HTMLElement>("[role=checkbox]")?.click())
  await act(async () => closeDialog())
  host.pending = { id: 1, kind: "message", text: "Continue" }
  await poll()
  expect(container.querySelector("section")).not.toBeNull()
  await act(async () => closeDialog())
  await poll()
  await poll()
  expect(container.querySelector("section")).toBeNull()
  host.pending = { id: 2, kind: "message", text: "Again" }
  await poll()
  expect(container.querySelector("section")).not.toBeNull()
})

it("keeps sharing the same conversation while the user looks at others", async () => {
  const host = connectedHost()
  const { container, rerender } = render(view("first"))
  await click(container, "remote.name")
  session.current = "second"
  await act(async () => rerender(view("second")))
  await act(async () => rerender(view()))
  host.pending = { id: 1, kind: "message", text: "Continue" }
  await poll()
  expect(host.calls).not.toContain("stop")
  expect(actions.sendMessage.mock.calls[0].at(-1)).toMatchObject({ sessionId: "first" })
})

it("ends the share when its conversation is gone, not after a short gap", async () => {
  const host = connectedHost()
  const { container } = render(view("first"))
  await click(container, "remote.name")
  session.directory = null
  for (let i = 0; i < 4; i++) await poll()
  session.directory = "/repo"
  await poll()
  session.directory = null
  for (let i = 0; i < 8; i++) await poll()
  expect(host.calls).not.toContain("stop")
  await poll()
  expect(host.calls.at(-1)).toBe("stop")
})

it("ends the share when its conversation is archived, although its directory is still known", async () => {
  const host = connectedHost()
  const { container } = render(view("first"))
  await click(container, "remote.name")
  session.archived = [{ id: "first" }]
  host.pending = { id: 1, kind: "message", text: "Continue" }
  for (let i = 0; i < 9; i++) await poll()
  expect(actions.sendMessage).not.toHaveBeenCalled()
  expect(host.calls.at(-1)).toBe("stop")
})

it("survives a local server that is briefly unreachable and ends when the grant is lost", async () => {
  connectedHost()
  const { container } = render(view("first"))
  await click(container, "remote.name")
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")))
  for (let i = 0; i < 10; i++) await poll()
  expect(within(container).getByRole("status").textContent).toContain("remote.live")
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 403 })))
  await poll()
  expect(within(container).getByRole("status").textContent).toContain("remote.fail")
})

it("only starts the selected session and waits for the previous owner to revoke", async () => {
  const calls: string[] = []
  const revoke = Promise.withResolvers<Response>()
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body))
    calls.push(body.action)
    if (body.action === "stop") return revoke.promise
    return Response.json({ state: "connecting", owner: "test" })
  })
  const { rerender } = render(view("first"))
  await act(async () => requestSessionShare("second", "/repo"))
  expect(calls).toEqual([])
  await act(async () => rerender(view("second")))
  expect(calls).toEqual(["start"])
  await act(async () => requestSessionShare("third", "/repo"))
  await act(async () => rerender(view("third")))
  expect(calls).toEqual(["start", "stop"])
  await act(async () => revoke.resolve(Response.json({ state: "ended" })))
  expect(calls).toEqual(["start", "stop", "start"])
})

it("does not send the request under review when the desktop owner changes the preference", async () => {
  const host = connectedHost()
  const { container } = render(view("first"))
  await click(container, "remote.name")
  const toggle = () => act(async () => container.querySelector<HTMLElement>("[role=checkbox]")?.click())
  await toggle()
  host.pending = { id: 1, kind: "message", text: "Awaiting review" }
  await poll()
  await toggle()
  await poll()
  expect(actions.sendMessage).not.toHaveBeenCalled()
  await click(container, "chat.permissionRequest.actions.reject")
  expect(host.results).toEqual([{ id: 1, status: "declined" }])
})

it("honors review requested before the desktop received the next poll", async () => {
  const host = connectedHost({ id: 1, kind: "message", text: "Check first", requiresReview: true })
  const { container } = render(view("first"))
  await click(container, "remote.name")
  await poll()
  expect(actions.sendMessage).not.toHaveBeenCalled()
  await click(container, "rightSidebar.contextNotesTodo.sendDialog.actions.send")
  expect(actions.sendMessage).toHaveBeenCalledOnce()
  expect(host.results).toEqual([{ id: 1, status: "sent" }])
})
