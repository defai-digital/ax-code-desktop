import { describe, expect, it } from "vitest"

import type { PermissionRequest } from "@/types/permission"
import type { QuestionRequest } from "@/types/question"
import type { SessionMessageRecord } from "@/types/sessionMessages"

import { isCurrent, permissionTarget, questionTarget, recentText, type Screen } from "./projection"

const permission = (name: string, extra: Partial<PermissionRequest> = {}): PermissionRequest => ({
  id: "request",
  sessionID: "child",
  permission: name,
  patterns: ["src/app.ts"],
  metadata: {},
  always: [],
  ...extra,
})

describe("phone session projection", () => {
  it("omits tool arguments, hidden parts, attachments and synthetic text and bounds the transcript", () => {
    const message = {
      info: { role: "user" },
      parts: [
        { type: "text", text: "visible" },
        { type: "text", synthetic: true, text: "context" },
        { type: "text", ignored: true, text: "private" },
        { type: "file", url: "file:///private" },
        { type: "tool", state: { output: "private" } },
      ],
    } as SessionMessageRecord
    expect(recentText([message])).toEqual([{ role: "user", text: "visible" }])
    const sensitive = {
      ...message,
      parts: [{ type: "text", text: "Bearer fake-test-content" }],
    } as SessionMessageRecord
    expect(recentText([sensitive])[0].text).not.toContain("fake-test-content")
    const long = {
      info: { role: "assistant" },
      parts: [{ type: "text", text: "x".repeat(6000) }],
    } as SessionMessageRecord
    const messages = recentText([...Array<SessionMessageRecord>(25).fill(long), message])
    expect(messages.at(-1)?.text).toBe("visible")
    expect(messages.map((m) => m.text).join("").length).toBeLessThan(12024)
  })

  it("shows one single-answer question with its options and keeps the others on the desktop", () => {
    const ask = {
      id: "question",
      sessionID: "child",
      questions: [{ header: "Choice", question: "Which?", options: [{ label: "A", description: "" }] }],
    }
    const withFlags = (flags: Partial<QuestionRequest["questions"][number]>) => ({
      ...ask,
      questions: [{ ...ask.questions[0], ...flags }],
    })
    const shown = { id: ask.id, sessionId: "child", text: "Which?", options: ["A"], custom: true }
    expect(questionTarget([ask])).toEqual(shown)
    expect(questionTarget([withFlags({ custom: false })])).toEqual({ ...shown, custom: false })
    expect(questionTarget([withFlags({ custom: false, options: [] })])).toBeUndefined()
    expect(questionTarget([withFlags({ multiple: true })])).toBeUndefined()
    expect(questionTarget([withFlags({ question: "Bearer fake-test-content" })])).toBeUndefined()
    expect(questionTarget([ask, ask])).toBeUndefined()
  })

  it("lets the phone allow a command only when the runtime vouches for its full text", () => {
    const full = permission("bash", {
      patterns: ["git push"],
      metadata: { command: "git push --force", bashCommand: "git push --force", bashCwd: "/repo" },
    })
    expect(permissionTarget([full])).toMatchObject({
      sessionId: "child",
      detail: "/repo\ngit push --force",
      canAllow: true,
    })
    const redacted = permission("bash", { metadata: { command: "curl -H [redacted]" } })
    expect(permissionTarget([redacted])).toMatchObject({ detail: "curl -H [redacted]", canAllow: false })
    const bash = (bashCommand: string) => permission("bash", { metadata: { bashCommand } })
    for (const command of ["echo " + "x".repeat(2000), "echo \u202etxt", "curl -H 'Authorization: Bearer fake-test-content'"]) {
      expect(permissionTarget([bash(command)])?.canAllow).toBe(false)
    }
  })

  it("keeps requests that the phone cannot explain on the desktop", () => {
    expect(permissionTarget([])).toBeUndefined()
    expect(permissionTarget([permission("read")])?.canAllow).toBe(true)
    for (const name of ["webmcp", "bash_destructive", "isolation_escalation", "computer", "some_mcp_tool"]) {
      expect(permissionTarget([permission(name)])?.canAllow).toBe(false)
    }
    expect(permissionTarget([permission("read", { patterns: ["*"] })])?.canAllow).toBe(false)
    expect(permissionTarget([permission("read", { patterns: [] })])?.canAllow).toBe(false)
    expect(permissionTarget([permission("webfetch", { metadata: { method: "POST", body: "x" } })])?.canAllow).toBe(false)
    expect(permissionTarget([permission("bash", { metadata: { bashCommand: "", bashCwd: "/repo" } })])?.canAllow).toBe(
      false,
    )
    expect(permissionTarget([permission("edit", { metadata: { diff: "" } })])?.canAllow).toBe(false)
    expect(permissionTarget([permission("read", { interactiveOnly: true })])?.canAllow).toBe(false)
    expect(
      permissionTarget([permission("external_directory", { metadata: { requireInteractive: true } })])?.canAllow,
    ).toBe(false)
  })

  it("shows a small edit in full and says when a large one is missing", () => {
    expect(permissionTarget([permission("edit", { metadata: { diff: "+ line" } })])).toMatchObject({
      detail: "src/app.ts\n\n+ line",
      canAllow: true,
      hidesChange: false,
    })
    expect(permissionTarget([permission("edit", { metadata: { diff: "+".repeat(3000) } })])).toMatchObject({
      detail: "src/app.ts",
      canAllow: true,
      hidesChange: true,
    })
    expect(permissionTarget([permission("edit", { metadata: { reason: "git_control_path" } })])?.canAllow).toBe(false)
  })

  it("matches a request only with what the conversation is waiting for", () => {
    const screen: Screen = {
      title: "",
      status: "",
      messages: [],
      running: false,
      canSend: true,
      confirmFirst: false,
      needsDesktop: false,
      question: { id: "q", text: "Which?", options: [], custom: true },
      permission: { id: "p", name: "computer", detail: "", canAllow: false, hidesChange: false, note: "" },
    }
    expect(isCurrent({ id: 1, kind: "message", text: "Continue" }, screen)).toBe(true)
    expect(isCurrent({ id: 1, kind: "message", text: "Continue" }, { ...screen, canSend: false })).toBe(false)
    expect(isCurrent({ id: 1, kind: "stop" }, screen)).toBe(false)
    expect(isCurrent({ id: 1, kind: "answer", target: "q", text: "A" }, screen)).toBe(true)
    expect(isCurrent({ id: 1, kind: "answer", target: "old", text: "A" }, screen)).toBe(false)
    expect(isCurrent({ id: 1, kind: "permission", target: "p", reply: "reject" }, screen)).toBe(true)
    expect(isCurrent({ id: 1, kind: "permission", target: "p", reply: "once" }, screen)).toBe(false)
  })
})
