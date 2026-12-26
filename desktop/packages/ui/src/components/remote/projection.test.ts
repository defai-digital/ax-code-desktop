import { describe, expect, it } from "vitest"

import type { SessionMessageRecord } from "@/types/sessionMessages"
import type { QuestionRequest } from "@/types/question"

import { canConfirm, recentText, questionTarget, type Screen } from "./projection"

const screen: Screen = { title: "Scoped", status: "Idle", messages: [], canSend: true, revision: "v1" }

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

  it("confirms only the same actionable revision and rejects command and bidi input", () => {
    const request = { id: 3, text: "Continue", revision: "v1" }
    expect(canConfirm(request, screen)).toBe(true)
    expect(canConfirm(request, { ...screen, revision: "v2" })).toBe(false)
    expect(canConfirm(request, { ...screen, canSend: false })).toBe(false)
    for (const text of ["  !cmd", " /command", "abc\u202etest"]) {
      expect(canConfirm({ ...request, text }, screen)).toBe(false)
    }
  })

  it("keeps multiple, choice-only and ambiguous questions local", () => {
    const ask = {
      id: "question",
      sessionID: "session",
      questions: [{ header: "Choice", question: "Which?", options: [] }],
    }
    const withFlags = (flags: Partial<QuestionRequest["questions"][number]>) => ({
      ...ask,
      questions: [{ ...ask.questions[0], ...flags }],
    })
    expect(questionTarget([ask])).toEqual({ id: ask.id, text: "Which?" })
    expect(questionTarget([withFlags({ multiple: true })])).toBeUndefined()
    expect(questionTarget([withFlags({ custom: false })])).toBeUndefined()
    expect(questionTarget([ask, ask])).toBeUndefined()
  })
})
