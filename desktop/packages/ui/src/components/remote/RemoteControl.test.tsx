import React, { act } from "react"
import { afterEach, expect, it, vi } from "vitest"

import { cleanup, render, within } from "@/test/dom"
import { RemoteControl } from "./RemoteControl"
import { requestSessionShare, useShareRequest } from "./shareRequest"

vi.mock("@/lib/i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }))
vi.mock("@/sync/sync-context", () => ({
  useSessionMessageRecords: () => [],
  useSessionQuestions: () => [],
  useSessionPermissions: () => [],
  useSessionStatus: () => undefined,
  useEnsureSessionMessages: () => {},
}))
vi.mock("@/sync/session-actions", () => ({ respondToQuestion: vi.fn() }))
vi.mock("@/sync/session-ui-store", () => ({ useSessionUIStore: {} }))
vi.mock("@/hooks/useQueuedMessageAutoSend", () => ({ resolveSessionSendConfig: vi.fn() }))
vi.mock("@/lib/ax-code/client", () => ({ ascendingId: vi.fn() }))
vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ open, children }: { open: boolean; children: React.ReactNode }) => (open ? <div>{children}</div> : null),
  DialogContent: "section",
  DialogDescription: "p",
  DialogTitle: "h2",
}))

afterEach(() => {
  cleanup()
  useShareRequest.setState(null, true)
  vi.unstubAllGlobals()
})

const view = (sessionId: string) => (
  <React.StrictMode>
    <RemoteControl sessionId={sessionId} directory="/repo" title={sessionId} />
  </React.StrictMode>
)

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
