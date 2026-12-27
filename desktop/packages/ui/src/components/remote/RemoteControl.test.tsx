import React, { act } from "react"
import { afterEach, expect, it, vi } from "vitest"

import { cleanup, render, within } from "@/test/dom"
import { useSessionQuestions } from "@/sync/sync-context"
import { RemoteControl } from "./RemoteControl"
import { requestSessionShare, useShareRequest } from "./shareRequest"

vi.mock("@/lib/i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }))
vi.mock("@/sync/sync-context", () => ({
  useSessionMessageRecords: () => [{ info: { id: "last", role: "user" }, parts: [] }],
  useSessionQuestions: vi.fn(() => []),
  useSessionPermissions: () => [],
  useSessionStatus: () => undefined,
  useEnsureSessionMessages: () => {},
}))
vi.mock("@/sync/session-actions", () => ({ respondToQuestion: vi.fn() }))
vi.mock("@/sync/session-ui-store", () => ({ useSessionUIStore: {} }))
vi.mock("@/hooks/useQueuedMessageAutoSend", () => ({
  resolveSessionSendConfig: () => ({ providerID: "fixture", modelID: "fixture" }),
}))
vi.mock("@/lib/ax-code/client", () => ({ ascendingId: vi.fn() }))
vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ open, children }: { open: boolean; children: React.ReactNode }) => (open ? <div>{children}</div> : null),
  DialogContent: "section",
  DialogDescription: "p",
  DialogTitle: "h2",
}))

afterEach(() => {
  cleanup()
  vi.mocked(useSessionQuestions).mockReset()
  useShareRequest.setState(null, true)
  vi.unstubAllGlobals()
})

const view = (sessionId: string) => (
  <React.StrictMode>
    <RemoteControl sessionId={sessionId} directory="/repo" title={sessionId} />
  </React.StrictMode>
)

it("distinguishes consecutive phone questions even when their prompts match", async () => {
  const ids: string[] = []
  const questions = vi.mocked(useSessionQuestions)
  const ask = (id: string) =>
    questions.mockReturnValue([
      { id, sessionID: "first", questions: [{ header: "Review", question: "Proceed?", options: [] }] },
    ])
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body))
    if (body.action === "start") return Response.json({ state: "confirm", code: "123456", owner: "test" })
    if (body.action === "allow") ids.push(body.snapshot.questionId)
    return Response.json({ state: "live" })
  })
  ask("one")
  const { container, rerender } = render(view("first"))
  const click = (name: string) => act(async () => within(container).getByRole("button", { name }).click())
  await click("remote.name")
  await click("notificationCenter.allow")
  await click("remote.stop")
  ask("two")
  await act(async () => rerender(view("first")))
  await click("remote.name")
  await click("notificationCenter.allow")
  expect(ids).toEqual(["one", "two"])
})

it("starts from the title bar without configuration and explains a second-window conflict", async () => {
  const fetch = vi.fn().mockResolvedValue(new Response(null, { status: 409 }))
  vi.stubGlobal("fetch", fetch)
  const { container } = render(view("first"))
  expect(fetch).not.toHaveBeenCalled()
  await act(async () => within(container).getByRole("button", { name: "remote.name" }).click())
  expect(fetch).toHaveBeenCalledTimes(1)
  expect(within(container).getByRole("status").textContent).toContain("remote.busy")
})

it("only starts the selected session and waits for the previous owner to revoke", async () => {
  const actions: string[] = []
  const revoke = Promise.withResolvers<Response>()
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body))
    actions.push(body.action)
    if (body.action === "stop") return revoke.promise
    return Response.json({ state: "connecting", owner: "test" })
  })
  const { rerender } = render(view("first"))
  await act(async () => requestSessionShare("second", "/repo"))
  expect(actions).toEqual([])
  await act(async () => rerender(view("second")))
  expect(actions).toEqual(["start"])
  await act(async () => requestSessionShare("third", "/repo"))
  await act(async () => rerender(view("third")))
  expect(actions).toEqual(["start", "stop"])
  await act(async () => revoke.resolve(Response.json({ state: "ended" })))
  expect(actions).toEqual(["start", "stop", "start"])
})

it("keeps a replacement share usable when the previous confirmation fails late", async () => {
  const decision = Promise.withResolvers<Response>()
  let starts = 0
  const results: string[] = []
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body))
    if (body.action === "consume") return decision.promise
    if (body.action === "stop") return Response.json({ state: "ended" })
    if (body.result) results.push(body.result.status)
    if (body.action === "start") {
      return Response.json({
        state: "live",
        owner: String(++starts),
        pending: { id: 1, text: "Hello", revision: JSON.stringify(["last", null, [], null, false]) },
      })
    }
    return Response.json({ state: "live" })
  })
  const { container } = render(view("first"))
  const click = (name: string) => act(async () => within(container).getByRole("button", { name }).click())
  await click("remote.name")
  await click("rightSidebar.contextNotesTodo.sendDialog.actions.send")
  await click("remote.stop")
  await click("remote.name")
  await click("chat.permissionRequest.actions.reject")
  await act(async () => decision.reject(new Error("Previous owner expired")))
  expect(results).toEqual(["declined"])
  expect(within(container).getByRole("status").textContent).toContain("remote.live")
})
