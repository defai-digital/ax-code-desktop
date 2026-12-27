import { afterEach, expect, it, vi } from "vitest"
import { createChannel } from "./channel.js"

vi.mock("./channel.js", () => ({ createChannel: vi.fn() }))

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.resetModules()
  vi.clearAllMocks()
})

async function openPhone() {
  vi.useFakeTimers()
  const elements = new Map()
  function element(id) {
    if (!elements.has(id)) elements.set(id, { value: "", replaceChildren: vi.fn() })
    return elements.get(id)
  }
  const page = Object.assign(new EventTarget(), { innerHeight: 800, scrollY: 0, requestAnimationFrame: vi.fn() })
  const close = vi.fn()
  const send = vi.fn()
  vi.stubGlobal("window", page)
  vi.stubGlobal("document", {
    body: { scrollHeight: 0 },
    getElementById: element,
    querySelector: element,
    createElement: () => ({ dataset: {}, append: vi.fn() }),
  })
  vi.stubGlobal("history", { replaceState: vi.fn() })
  vi.stubGlobal("location", { hash: "#" + "a".repeat(43) + "." + "b".repeat(43), origin: "https://phone.test" })
  vi.stubGlobal(
    "WebSocket",
    class {
      static OPEN = 1
      readyState = 1
      close = close
    },
  )
  createChannel.mockReturnValue({ send, close: vi.fn() })
  await import("./phone.js")
  const { message } = createChannel.mock.calls[0][2]
  message({ type: "grant", resume: "fixture" })
  const show = (changes = {}) =>
    message({
      type: "view",
      expires: Date.now() + 3600000,
      snapshot: { title: "Project", messages: [{ role: "user", text: "Hello" }], canSend: true, ...changes },
    })
  show()
  const submit = () => element("form").onsubmit({ preventDefault: vi.fn() })
  return { show, page, element, input: element("text"), submit, send, close }
}

it("never submits an old follow-up as an answer or reuses an answer for another question", async () => {
  const { show, input, submit, send } = await openPhone()
  input.value = "Follow up"
  show({ questionId: "first", question: "Proceed?" })
  submit()
  expect(send).not.toHaveBeenCalled()
  input.value = "Yes"
  show({ questionId: "second", question: "Proceed?" })
  expect(input.value).toBe("")
  input.value = "No"
  show()
  expect(input.value).toBe("")
})

it("preserves drafts for the same target when status or messages change", async () => {
  const { show, input, submit, send } = await openPhone()
  const question = { questionId: "first", question: "Proceed?" }
  show(question)
  input.value = "Yes"
  show({ ...question, status: "Idle", revision: "new" })
  submit()
  expect(send).toHaveBeenCalledWith({ type: "propose", sequence: 1, revision: "new", text: "Yes" })
})

it("clears the transcript and draft before a phone page can enter the back-forward cache", async () => {
  const { page, element, input, close } = await openPhone()
  input.value = "Draft"
  page.dispatchEvent(new Event("pagehide"))
  expect(element("messages").replaceChildren).toHaveBeenLastCalledWith()
  expect(element("form").hidden).toBe(true)
  expect(element("title").textContent).toBe("Remote Control")
  expect(input.value).toBe("")
  expect(close).toHaveBeenCalledOnce()
  expect(vi.getTimerCount()).toBe(0)
})
