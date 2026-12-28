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
const dnsReply = () =>
  Response.json({
    Status: 0,
    Answer: [
      { type: 1, data: "104.16.1.2" },
      { type: 1, data: "104.16.1.3" },
    ],
  })

it("verifies the phone page even while the local resolver caches a negative answer", async () => {
  const controller = new AbortController()
  const request = vi.fn(async (url) => {
    if (url === tunnel) {
      controller.abort()
      throw new Error("ENOTFOUND")
    }
    return dnsReply()
  })
  const probe = vi.fn().mockRejectedValueOnce(new Error("Timeout")).mockResolvedValueOnce(true)
  await waitForPhonePage(tunnel, controller.signal, request, probe)
  expect(request).toHaveBeenCalledTimes(1)
  expect(request).toHaveBeenCalledWith(
    "https://cloudflare-dns.com/dns-query?name=new-room.trycloudflare.com&type=A",
    expect.objectContaining({ redirect: "error" }),
  )
  expect(probe.mock.calls.map(([origin, address]) => [origin, address])).toEqual([
    [tunnel, "104.16.1.2"],
    [tunnel, "104.16.1.3"],
  ])
})

it("does not seed a negative OS cache before publication, or trust DNS without HTTPS", async () => {
  const controller = new AbortController()
  const request = vi
    .fn(async (url) => {
      if (url === tunnel) controller.abort()
      return dnsReply()
    })
    .mockResolvedValueOnce(Response.json({ Status: 3 }))
  const probe = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(false).mockResolvedValueOnce(true)
  await waitForPhonePage(tunnel, controller.signal, request, probe)
  expect(probe).toHaveBeenCalledTimes(3)
  expect(request).toHaveBeenCalledTimes(3)
})

it("still works with the system resolver when DNS over HTTPS is blocked", async () => {
  const request = vi.fn(async (url) => {
    if (url !== tunnel) throw new Error("Blocked")
    return new Response('<script type="module" src="/phone.js"></script>')
  })
  await waitForPhonePage(tunnel, new AbortController().signal, request)
  expect(request.mock.calls.some(([url]) => url.startsWith("https://cloudflare-dns.com/"))).toBe(true)
  expect(request).toHaveBeenCalledWith(tunnel, expect.objectContaining({ redirect: "error" }))
})

it("stops probing immediately on cancellation and ignores unrelated DNS records", async () => {
  const controller = new AbortController()
  const request = vi.fn(async () =>
    Response.json({
      Status: 0,
      Answer: [
        { type: 5, data: "alias.test" },
        { type: 1, data: "not an IP" },
        { type: 1, data: "104.16.1.2" },
        { type: 1, data: "104.16.1.3" },
      ],
    }),
  )
  const probe = vi.fn(async () => {
    controller.abort()
    return false
  })
  await expect(waitForPhonePage(tunnel, controller.signal, request, probe)).rejects.toMatchObject({
    name: "AbortError",
  })
  expect(probe).toHaveBeenCalledExactlyOnceWith(tunnel, "104.16.1.2", controller.signal)
})

it("falls back to the local network path if the public resolver keeps returning no addresses", async () => {
  const request = vi.fn(async (url) =>
    url === tunnel
      ? new Response('<script type="module" src="/phone.js"></script>')
      : Response.json({ Status: 3 }),
  )
  await waitForPhonePage(tunnel, new AbortController().signal, request)
  expect(request.mock.calls.at(-1)[0]).toBe(tunnel)
  expect(request.mock.calls.length).toBeGreaterThan(2)
})
