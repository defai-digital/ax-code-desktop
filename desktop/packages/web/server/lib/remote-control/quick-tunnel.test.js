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
  const ready = waitForPhonePage("https://phone.test", new AbortController().signal, request)
  await ready
  expect(request).toHaveBeenCalledTimes(3)
})
