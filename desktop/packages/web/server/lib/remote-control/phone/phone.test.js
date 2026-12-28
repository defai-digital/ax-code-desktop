import { afterEach, expect, it, vi } from "vitest"
import { createChannel } from "./channel.js"

vi.mock("./channel.js", () => ({ createChannel: vi.fn() }))

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.resetModules()
  vi.clearAllMocks()
})

const createElement = () => {
  const element = {
    value: "",
    textContent: "",
    hidden: false,
    disabled: false,
    children: [],
    dataset: {},
    append: vi.fn(),
    setAttribute: vi.fn(),
    replaceChildren: (...children) => {
      element.children = children
    },
  }
  return element
}

function createPage({ hash = "", storage = new Map() } = {}) {
  vi.useFakeTimers()
  vi.resetModules()
  createChannel.mockReset()
  const elements = new Map()
  const element = (id) => {
    if (!elements.has(id)) elements.set(id, createElement())
    return elements.get(id)
  }
  const page = Object.assign(new EventTarget(), {
    innerHeight: 800,
    scrollY: 0,
    requestAnimationFrame: vi.fn(),
    confirm: () => true,
  })
  const sockets = []
  const send = vi.fn()
  vi.stubGlobal("window", page)
  vi.stubGlobal(
    "document",
    Object.assign(new EventTarget(), {
      hidden: false,
      body: { scrollHeight: 0 },
      documentElement: { lang: "en" },
      getElementById: element,
      createElement,
    }),
  )
  vi.stubGlobal("history", { replaceState: vi.fn() })
  vi.stubGlobal("location", { hash, origin: "https://phone.test" })
  vi.stubGlobal("sessionStorage", {
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
    removeItem: (key) => storage.delete(key),
  })
  vi.stubGlobal(
    "WebSocket",
    class {
      static OPEN = 1
      static CLOSED = 3
      readyState = 1
      close = vi.fn()
      constructor() {
        sockets.push(this)
      }
    },
  )
  createChannel.mockImplementation(() => ({ send, close: vi.fn(), open: vi.fn() }))
  const message = (data) => createChannel.mock.calls.at(-1)[2].message(data)
  let receipt
  const show = (snapshot = {}, extra = {}) => {
    receipt = extra.receipt ?? receipt
    message({
      type: "view",
      expires: Date.now() + 3600000,
      receipt,
      ...extra,
      snapshot: { title: "Project", messages: [{ role: "user", text: "Hello" }], canSend: true, ...snapshot },
    })
  }
  const submit = (id) => element(id).onsubmit({ preventDefault: vi.fn() })
  return { page, element, sockets, send, message, show, submit, storage }
}

const labels = {
  language: "fr",
  stale: "changed",
  declined: "declined",
  unknown: "unknown",
  sent: "sent",
  ended: "ended",
  reconnecting: "reconnecting",
  sending: "sending",
  ends: "until {time}",
}

async function openPhone() {
  const phone = createPage({ hash: "#" + "a".repeat(43) + "." + "b".repeat(43) })
  await import("./phone.js")
  phone.message({ type: "compare", code: "123456", labels })
  phone.message({ type: "grant", resume: "c".repeat(43), ttl: 3600000 })
  phone.show()
  return phone
}

const question = (id) => ({ question: { id, text: "Proceed?", options: ["Yes"], custom: true } })

it("sends a message directly and clears the draft only once it arrived", async () => {
  const { element, send, show, submit, message } = await openPhone()
  element("text").value = "/tmp"
  submit("composer")
  expect(send).toHaveBeenLastCalledWith({ type: "act", sequence: 1, kind: "message", text: "/tmp" })
  expect(element("result").textContent).toBe("sending")
  expect(globalThis.document.documentElement.lang).toBe("fr")
  message({ type: "refused", reason: "stale" })
  expect(element("result").textContent).toBe("changed")
  expect(element("text").value).toBe("/tmp")
  submit("composer")
  show({}, { pending: 1 })
  submit("composer")
  expect(send).toHaveBeenCalledTimes(2)
  show({}, { receipt: { id: 1, status: "sent" } })
  expect(element("text").value).toBe("")
  expect(element("result").textContent).toBe("sent")
})

it("keeps a message draft apart from answers, and answers apart from each other", async () => {
  const { element, send, show, submit } = await openPhone()
  element("text").value = "Later"
  show(question("first"))
  element("answer").value = "No"
  show({ ...question("first"), status: "changed" })
  expect(element("answer").value).toBe("No")
  show(question("second"))
  expect(element("answer").value).toBe("")
  submit("question")
  expect(send).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(700)
  element("options").children[0].onclick()
  expect(send).toHaveBeenLastCalledWith({ type: "act", sequence: 1, kind: "answer", target: "second", text: "Yes" })
  expect(element("text").value).toBe("Later")
})

it("answers the tool request it shows and cannot allow one that needs the desktop", async () => {
  const { element, send, show } = await openPhone()
  show({ permission: { id: "p", name: "computer", detail: "", canAllow: false } })
  await vi.advanceTimersByTimeAsync(700)
  expect(element("allow").disabled).toBe(true)
  expect(element("deny").disabled).toBe(false)
  element("deny").onclick()
  expect(send).toHaveBeenLastCalledWith({
    type: "act",
    sequence: 1,
    kind: "permission",
    target: "p",
    reply: "reject",
  })
})

it("ignores a tap that was meant for the request that was just replaced", async () => {
  const { element, show } = await openPhone()
  show({ permission: { id: "first", name: "read", detail: "a.ts", canAllow: true } })
  await vi.advanceTimersByTimeAsync(700)
  expect(element("allow").disabled).toBe(false)
  show({ permission: { id: "second", name: "bash", detail: "make", canAllow: true } })
  expect(element("allow").disabled).toBe(true)
  await vi.advanceTimersByTimeAsync(699)
  expect(element("allow").disabled).toBe(true)
  await vi.advanceTimersByTimeAsync(1)
  expect(element("allow").disabled).toBe(false)
})

it("does not repeat a message whose delivery is uncertain after a reconnect", async () => {
  const { element, send, show, submit, sockets } = await openPhone()
  element("text").value = "Continue"
  submit("composer")
  sockets.at(-1).readyState = 3
  sockets.at(-1).onclose({ code: 1006 })
  expect(element("status").textContent).toBe("reconnecting")
  await vi.advanceTimersByTimeAsync(2000)
  expect(sockets).toHaveLength(2)
  show()
  expect(send).toHaveBeenCalledTimes(1)
  expect(element("result").textContent).toBe("unknown")
  expect(element("text").value).toBe("Continue")
})

it("clears the conversation when the page is left and returns with the stored credential", async () => {
  const { page, element, sockets, storage } = await openPhone()
  element("text").value = "Draft"
  page.dispatchEvent(new Event("pagehide"))
  expect(element("messages").children).toEqual([])
  expect(element("controls").hidden).toBe(true)
  expect(element("title").textContent).toBe("")
  expect(element("text").value).toBe("")
  expect(sockets[0].close).toHaveBeenCalledOnce()
  page.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true }))
  expect(sockets).toHaveLength(2)

  const reloaded = createPage({ storage })
  await import("./phone.js")
  createChannel.mock.calls[0][2].ready()
  expect(createChannel.mock.calls[0][0]).toBe("c".repeat(43))
  expect(reloaded.send).toHaveBeenCalledWith({ type: "resume" })
})

it("forgets everything when the desktop ends access", async () => {
  const { element, sockets, storage } = await openPhone()
  sockets[0].onclose({ code: 4001 })
  expect(element("messages").children).toEqual([])
  expect(element("status").textContent).toBe("ended")
  expect(storage.size).toBe(0)
  expect(vi.getTimerCount()).toBe(0)
})

it("does not keep an invitation that was never approved", async () => {
  const { page, element, storage } = createPage({ hash: "#" + "a".repeat(43) + "." + "b".repeat(43) })
  await import("./phone.js")
  page.dispatchEvent(new Event("pagehide"))
  expect(storage.size).toBe(0)
  expect(element("status").textContent).toContain("Access ended")
})

it("waits for a fresh view before enabling controls after a phone wakes up", async () => {
  const { element, sockets, show, submit, send } = await openPhone()
  await vi.advanceTimersByTimeAsync(11000)
  globalThis.document.dispatchEvent(new Event("visibilitychange"))
  expect(sockets).toHaveLength(2)
  expect(element("send").disabled).toBe(true)
  element("text").value = "Continue"
  submit("composer")
  expect(send).not.toHaveBeenCalled()
  show()
  expect(element("send").disabled).toBe(false)
  submit("composer")
  expect(send).toHaveBeenCalledOnce()
})

it("ignores late updates from the socket left behind by page navigation", async () => {
  const { page, element, show } = await openPhone()
  page.dispatchEvent(new Event("pagehide"))
  show({ title: "Earlier title" })
  expect(element("messages").children).toEqual([])
  expect(element("title").textContent).toBe("")
  expect(element("controls").hidden).toBe(true)
})

it("updates an uncertain delivery notice when the desktop later confirms it", async () => {
  const { element, show, submit, send } = await openPhone()
  element("text").value = "Continue"
  submit("composer")
  show({}, { receipt: { id: 1, status: "unknown" } })
  expect(element("result").textContent).toBe("unknown")
  show({}, { receipt: { id: 1, status: "sent" } })
  expect(element("result").textContent).toBe("sent")
  expect(send).toHaveBeenCalledOnce()
})

it("clears local access immediately while the phone's end notification is in transit", async () => {
  const { element, page, sockets, storage, send, show, submit } = await openPhone()
  element("leave").onclick()
  expect(send).toHaveBeenCalledWith({ type: "leave" })
  expect(storage.size).toBe(0)
  expect(element("messages").children).toEqual([])
  expect(element("controls").hidden).toBe(true)
  show()
  element("text").value = "Late"
  submit("composer")
  expect(send).toHaveBeenCalledTimes(1)
  page.dispatchEvent(new Event("pagehide"))
  await vi.advanceTimersByTimeAsync(500)
  expect(sockets[0].close).toHaveBeenCalledOnce()
  expect(vi.getTimerCount()).toBe(0)
})

it("shows the result of a pending request after a tab reload without replaying it", async () => {
  const phone = await openPhone()
  phone.element("text").value = "Continue"
  phone.submit("composer")
  phone.show({}, { pending: 1 })
  phone.page.dispatchEvent(new Event("pagehide"))
  const tab = createPage({ storage: phone.storage })
  await import("./phone.js")
  tab.show({}, { pending: 1 })
  expect(tab.element("send").disabled).toBe(true)
  tab.show({}, { receipt: { id: 1, status: "declined" } })
  expect(tab.element("result").textContent).toBe("declined")
  expect(tab.element("send").disabled).toBe(false)
  expect(tab.send).not.toHaveBeenCalled()
})

it("preserves a new answer even if it matches the text of the previous one", async () => {
  const { element, show, submit } = await openPhone()
  show(question("first"))
  await vi.advanceTimersByTimeAsync(700)
  element("answer").value = "No"
  submit("question")
  show(question("second"), { pending: 1 })
  element("answer").value = "No"
  element("answer").oninput()
  show(question("second"), { receipt: { id: 1, status: "sent" } })
  expect(element("answer").value).toBe("No")
})

it("does not erase a message that was edited and restored while waiting for a receipt", async () => {
  const { element, show, submit } = await openPhone()
  const input = element("text")
  input.value = "Continue"
  submit("composer")
  input.value = "Continue!"
  input.oninput()
  input.value = "Continue"
  input.oninput()
  show({}, { receipt: { id: 1, status: "sent" } })
  expect(input.value).toBe("Continue")
})

it("recovers a receipt that arrived during reload without storing message text", async () => {
  const phone = await openPhone()
  phone.element("text").value = "Private draft"
  phone.submit("composer")
  expect([...phone.storage.values()].join("")).not.toContain("Private draft")
  phone.page.dispatchEvent(new Event("pagehide"))
  const tab = createPage({ storage: phone.storage })
  await import("./phone.js")
  tab.show({}, { receipt: { id: 1, status: "sent" } })
  expect(tab.element("result").textContent).toBe("sent")
  expect(tab.send).not.toHaveBeenCalled()
  const next = createPage({ storage: phone.storage })
  await import("./phone.js")
  next.show({}, { receipt: { id: 1, status: "sent" } })
  expect(next.element("result").textContent).toBe("")
})

it("keeps a refusal visible when a view repeats the previous receipt", async () => {
  const { element, message, show, submit } = await openPhone()
  element("text").value = "First"
  submit("composer")
  show({}, { receipt: { id: 1, status: "sent" } })
  element("text").value = "Second"
  submit("composer")
  message({ type: "refused", reason: "stale" })
  expect(element("result").textContent).toBe("changed")
  show()
  expect(element("result").textContent).toBe("changed")
})

it("disables controls when a stale closing socket clears the view", async () => {
  const { element, sockets } = await openPhone()
  const started = Date.now()
  await vi.advanceTimersByTimeAsync(700)
  expect(element("send").disabled).toBe(false)
  sockets[0].readyState = 2
  await vi.advanceTimersByTimeAsync(48_000)
  expect(Date.now() - started).toBeGreaterThan(45_000)
  expect(element("messages").children).toEqual([])
  expect(element("send").disabled).toBe(true)
  expect(element("allow").disabled).toBe(true)
  expect(element("deny").disabled).toBe(true)
})

it("retries a failed WebSocket upgrade before pairing but never reuses a spent invitation", async () => {
  const { sockets, storage } = createPage({ hash: "#" + "a".repeat(43) + "." + "b".repeat(43) })
  await import("./phone.js")
  sockets[0].onclose({ code: 1006 })
  await vi.advanceTimersByTimeAsync(2000)
  expect(sockets).toHaveLength(2)
  expect(storage.size).toBe(0)
  sockets[1].onopen()
  sockets[1].onclose({ code: 1006 })
  await vi.advanceTimersByTimeAsync(10000)
  expect(sockets).toHaveLength(2)
  expect(vi.getTimerCount()).toBe(0)
})

it("stops after two pre-pairing retries or an explicit revocation", async () => {
  const hash = "#" + "a".repeat(43) + "." + "b".repeat(43)
  const { sockets } = createPage({ hash })
  await import("./phone.js")
  for (let attempt = 0; attempt < 3; attempt++) {
    sockets.at(-1).onclose({ code: 1006 })
    await vi.advanceTimersByTimeAsync(2000)
  }
  expect(sockets).toHaveLength(3)
  expect(vi.getTimerCount()).toBe(0)
  const revoked = createPage({ hash })
  await import("./phone.js")
  revoked.sockets[0].onclose({ code: 4001 })
  await vi.advanceTimersByTimeAsync(2000)
  expect(revoked.sockets).toHaveLength(1)
})
