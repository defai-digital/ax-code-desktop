import { PassThrough } from "node:stream"
import { expect, it, vi } from "vitest"
import { registeredOrigin, waitForPhonePage } from "./quick-tunnel.js"

vi.mock("node:timers/promises", () => ({ setTimeout: vi.fn().mockResolvedValue(undefined) }))

it("waits for registration and rejects lookalike hostnames", async () => {
  const stream = new PassThrough()
  const controller = new AbortController()
  const result = registeredOrigin(stream, controller.signal)
  stream.write(" https://wrong.trycloudflare.com.example \nRegistered tunnel connection\n")
  stream.write("| https://one-time.trycloud")
  stream.write("flare.com |\n")
  stream.write("Registered tunnel connection\n")
  await expect(result).resolves.toBe("https://one-time.trycloudflare.com")
  const pending = registeredOrigin(new PassThrough(), controller.signal)
  controller.abort()
  await expect(pending).rejects.toThrow("Tunnel unavailable")
})

it("waits through DNS propagation and a gateway error before offering the QR", async () => {
  const request = vi
    .fn()
    .mockRejectedValueOnce(new Error("ENOTFOUND"))
    .mockResolvedValueOnce(new Response("Gateway error", { status: 502 }))
    .mockResolvedValueOnce(new Response('<script type="module" src="/phone.js"></script>'))
  const ready = waitForPhonePage("https://phone.test", new AbortController().signal, (url, options) => {
    if (url !== "https://phone.test") throw new Error("Resolver unavailable")
    return request(url, options)
  })
  await ready
  expect(request).toHaveBeenCalledTimes(3)
})

const tunnel = "https://new-room.trycloudflare.com"
const published = () => Response.json({ Status: 0, Answer: [{ type: 1, data: "104.16.1.2" }] })
const phonePage = () => new Response('<script type="module" src="/phone.js"></script>')

it("waits for public DNS before using the system resolver and requires a normal HTTPS connection", async () => {
  const dns = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ Status: 3 }))
    .mockResolvedValueOnce(published())
    .mockResolvedValueOnce(Response.json({ Status: 0, Answer: [{ type: 5, data: "alias.test" }] }))
    .mockImplementation(published)
  const local = vi
    .fn()
    .mockRejectedValueOnce(new Error("ENOTFOUND"))
    .mockResolvedValueOnce(new Response("Bad gateway", { status: 502 }))
    .mockImplementation(phonePage)
  const request = vi.fn((url, options) => (url === tunnel ? local(url, options) : dns(url, options)))
  await waitForPhonePage(tunnel, new AbortController().signal, request)
  expect(local).toHaveBeenCalledTimes(3)
  expect(local).toHaveBeenCalledWith(tunnel, expect.objectContaining({ redirect: "error" }))
  expect(dns).toHaveBeenCalledWith(
    "https://cloudflare-dns.com/dns-query?name=new-room.trycloudflare.com&type=A",
    expect.objectContaining({ redirect: "error" }),
  )
  expect(dns.mock.invocationCallOrder[4]).toBeLessThan(local.mock.invocationCallOrder[0])
})

it("still works with the system resolver when DNS over HTTPS is blocked", async () => {
  const request = vi.fn(async (url) => {
    if (url !== tunnel) throw new Error("Blocked")
    return phonePage()
  })
  await waitForPhonePage(tunnel, new AbortController().signal, request)
  expect(request.mock.calls.some(([url]) => url.startsWith("https://cloudflare-dns.com/"))).toBe(true)
  expect(request).toHaveBeenCalledWith(tunnel, expect.objectContaining({ redirect: "error" }))
})

it("stops before probing the phone page when cancelled during DNS publication", async () => {
  const controller = new AbortController()
  const request = vi.fn(async () => {
    controller.abort()
    return published()
  })
  await expect(waitForPhonePage(tunnel, controller.signal, request)).rejects.toMatchObject({ name: "AbortError" })
  expect(request).toHaveBeenCalledTimes(1)
})

it("falls back to the local network path if the public resolver keeps returning no addresses", async () => {
  const request = vi.fn(async (url) => (url === tunnel ? phonePage() : Response.json({ Status: 3 })))
  await waitForPhonePage(tunnel, new AbortController().signal, request)
  expect(request.mock.calls.at(-1)[0]).toBe(tunnel)
  expect(request.mock.calls.length).toBeGreaterThan(2)
})

it("does not publish an invitation when the local network serves a block page", async () => {
  const controller = new AbortController()
  const local = vi.fn(() => {
    controller.abort()
    return new Response("<html>Blocked</html>")
  })
  const request = async (url) => (url === tunnel ? local() : published())
  await expect(waitForPhonePage(tunnel, controller.signal, request)).rejects.toMatchObject({ name: "AbortError" })
  expect(local).toHaveBeenCalledOnce()
})
