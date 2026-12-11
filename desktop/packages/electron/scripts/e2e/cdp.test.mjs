import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { CdpSession, reloadAndWaitForReady, waitForCondition } from "./cdp.mjs"

class TestSocket extends EventTarget {
  static OPEN = 1
  readyState = 0
  send = vi.fn()

  constructor() {
    super()
    socket = this
  }

  open() {
    this.readyState = TestSocket.OPEN
    this.dispatchEvent(new Event("open"))
  }

  close() {
    this.readyState = 3
    this.dispatchEvent(new Event("close"))
  }
}

let socket
const connect = async () => {
  const connected = CdpSession.connect("ws://127.0.0.1/devtools/page/test")
  socket.open()
  return connected
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal("WebSocket", TestSocket)
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

test("closing the socket rejects pending commands and prevents another send", async () => {
  const session = await connect()
  const pending = expect(session.send("Page.enable")).rejects.toThrow("CDP socket closed")
  socket.close()
  await pending

  const sendAfterClose = vi.fn()
  void session.send("Page.reload").catch(sendAfterClose)
  await vi.advanceTimersByTimeAsync(0)
  expect(sendAfterClose).toHaveBeenCalledWith(new Error("CDP session is not connected"))
  expect(socket.send).toHaveBeenCalledTimes(1)
})

test("a synchronous send failure clears the command timeout", async () => {
  const session = await connect()
  socket.send.mockImplementationOnce(() => {
    throw new Error("send failed")
  })
  await expect(session.send("Page.enable")).rejects.toThrow("send failed")
  expect(vi.getTimerCount()).toBe(0)
  session.close()
})

test("a socket that closes while connecting rejects without waiting for the connection deadline", async () => {
  const connecting = vi.fn()
  void CdpSession.connect("ws://127.0.0.1/devtools/page/test").catch(connecting)
  socket.close()
  await vi.advanceTimersByTimeAsync(0)
  expect(connecting).toHaveBeenCalledWith(new Error("CDP socket closed"))
  expect(vi.getTimerCount()).toBe(0)
})

test("a hung predicate cannot outlast the condition deadline", async () => {
  const check = vi.fn(() => new Promise(() => {}))
  const wait = waitForCondition(check, { timeoutMs: 1000, label: "renderer condition" })
  const result = vi.fn()
  void wait.catch(result)
  await vi.advanceTimersByTimeAsync(1000)
  expect(result).toHaveBeenCalledWith(new Error("Timed out waiting for renderer condition"))
  expect(check).toHaveBeenCalledTimes(1)
})

test("a fast poll cancels the deadline and returns the observed value", async () => {
  const check = vi.fn().mockReturnValueOnce(false).mockReturnValueOnce({ ready: true })
  const wait = waitForCondition(check, { timeoutMs: 1000, intervalMs: 100 })
  await vi.advanceTimersByTimeAsync(100)
  await expect(wait).resolves.toEqual({ ready: true })
  expect(check).toHaveBeenCalledTimes(2)
  expect(vi.getTimerCount()).toBe(0)
})

test("reload cannot count the old document as new when the time origin read fails", async () => {
  const session = { evaluate: vi.fn().mockResolvedValueOnce(undefined).mockResolvedValue(true), send: vi.fn() }
  await expect(reloadAndWaitForReady(session, "true")).rejects.toThrow("current document time origin")
  expect(session.send).not.toHaveBeenCalled()
})
