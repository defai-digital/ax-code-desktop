import { once } from "node:events"
import { createServer, request } from "node:http"
import express from "express"
import { describe, expect, it, afterEach, vi } from "vitest"
import { WebSocket } from "ws"
import { createGrant } from "./grant.js"
import { createChannel, randomSecret } from "./phone/channel.js"
import { registerRemoteControl } from "./routes.js"
import { createApiRequestSecurityMiddleware } from "../ax-code/core-routes.js"

const cleanup = []
afterEach(() => {
  for (const stop of cleanup.reverse()) stop()
  cleanup.length = 0
})

async function listen(server) {
  server.listen(0, "127.0.0.1")
  await once(server, "listening")
  cleanup.push(() => server.close())
  return "http://127.0.0.1:" + server.address().port
}

async function phone(origin, room, secret, resume = false) {
  const frames = []
  const wire = []
  const peer = new WebSocket(origin.replace("http", "ws") + "/phone/" + room, {
    origin: "https://phone.test",
    headers: { Host: "phone.test" },
  })
  cleanup.push(() => peer.terminate())
  peer.binaryType = "arraybuffer"
  const channel = createChannel(secret, false, {
    write: (frame) => peer.send(frame),
    ready: () => channel.send({ type: resume ? "resume" : "pair" }),
    message: (value) => frames.push(value),
    error: () => peer.terminate(),
  })
  peer.on("message", (frame, binary) => {
    wire.push(frame)
    channel.receive(binary ? frame : frame.toString())
  })
  await once(peer, "open")
  channel.open()
  return { peer, frames, wire, channel }
}

const view = (extra = {}) => ({ messages: [], running: false, canSend: true, confirmFirst: false, ...extra })

async function approved(snapshot = view()) {
  const host = await setup()
  const device = await phone(host.origin, host.room, host.secret)
  await expect.poll(() => device.frames[0]?.type).toBe("compare")
  host.poll({ action: "allow", code: device.frames[0].code, snapshot })
  await expect.poll(() => device.frames.at(-1)?.type).toBe("view")
  const { resume } = device.frames.find((frame) => frame.type === "grant")
  return { ...host, device, resume }
}

async function setup() {
  let time = 1_000_000
  let origin
  let tunnel
  const host = createGrant(
    async (port, signal) => {
      tunnel = signal
      origin = "http://127.0.0.1:" + port
      return "https://phone.test"
    },
    { now: () => time, labels: { compare: "Compare" } },
  )
  cleanup.push(host.end)
  const poll = (body = {}) => host.exchange(body)
  await expect.poll(() => poll().state).toBe("waiting")
  const [room, secret] = new URL(poll().link).hash.slice(1).split(".")
  return {
    poll,
    origin,
    room,
    secret,
    tunnel: () => tunnel,
    advance(ms) {
      time += ms
    },
  }
}

describe("outbound remote control", () => {
  it("keeps the desktop behind the API guard and starts only on request", async () => {
    let starts = 0
    const app = express()
    app.use("/api", createApiRequestSecurityMiddleware())
    registerRemoteControl(app, async () => {
      starts++
      return "https://phone.test"
    })
    const url = (await listen(createServer(app))) + "/api/system/remote-control"
    const post = (action, origin) =>
      fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json", origin },
        body: JSON.stringify({ action }),
      })
    expect((await post("config", "https://remote.example")).status).toBe(403)
    expect((await post("start", "https://remote.example")).status).toBe(403)
    expect(starts).toBe(0)
  })

  it("requires the owner token before any local decision, including revoke", async () => {
    let stopped = false
    const changes = []
    const app = express()
    registerRemoteControl(
      app,
      async (_port, signal) => {
        signal.addEventListener("abort", () => {
          stopped = true
        })
        return "https://phone.test"
      },
      (active) => changes.push(active),
    )
    const url = (await listen(createServer(app))) + "/api/system/remote-control"
    const post = (body) =>
      fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      })
    const { owner } = await (await post({ action: "start" })).json()
    expect(owner).toMatch(/^[\w-]{43}$/)
    expect((await post({ action: "start" })).status).toBe(409)
    expect(changes).toEqual([true])
    expect((await post({ action: "allow" })).status).toBe(403)
    expect((await post({ owner: "bad", action: "consume" })).status).toBe(403)
    expect((await post({ owner: "bad", action: "stop" })).status).toBe(403)
    expect((await (await post({ owner, action: "stop" })).json()).state).toBe("ended")
    expect(stopped).toBe(true)
    expect(changes).toEqual([true, false])
    expect((await post({ owner, action: "poll" })).status).toBe(403)
  })

  it("only exposes phone assets on the assigned host and rejects other origins", async () => {
    const { origin, room, poll } = await setup()
    const headers = { Host: "phone.test" }
    const get = (path, host = headers, header) =>
      new Promise((resolve, reject) => {
        const req = request(origin + path, { headers: host }, (res) => {
          res.resume()
          resolve(header ? res.headers[header] : res.statusCode)
        })
        req.on("error", reject)
        req.end()
      })
    expect(poll().link.startsWith("https://phone.test/#")).toBe(true)
    expect(await get("/", {})).toBe(404)
    expect(await get("/")).toBe(200)
    const policy = await get("/", headers, "content-security-policy")
    expect(policy.split("; ")).toContain("connect-src wss://phone.test")
    expect(await get("/phone.js")).toBe(200)
    expect(await get("/api/session")).toBe(404)
    for (const [path, source] of [
      ["/host/" + room, "https://phone.test"],
      ["/phone/" + room, "https://other.test"],
    ]) {
      const peer = new WebSocket(origin.replace("http", "ws") + path, { origin: source, headers })
      await once(peer, "error")
    }
    expect(poll().state).toBe("waiting")
  })

  it("starts the five-minute invitation only after setup and public readiness", async () => {
    let time = 0
    const setup = Promise.withResolvers()
    const ready = Promise.withResolvers()
    const grant = createGrant(
      async (_port, _signal, _end, assigned) => {
        await setup.promise
        assigned("https://phone.test")
        return ready.promise
      },
      { now: () => time },
    )
    cleanup.push(grant.end)
    for (let i = 0; i < 15; i++) {
      time += 10_000
      expect(grant.exchange({}).state).toBe("connecting")
    }
    setup.resolve()
    await expect.poll(() => grant.exchange({}).state).toBe("publishing")
    for (let i = 0; i < 40; i++) {
      time += 10_000
      expect(grant.exchange({}).link).toBeUndefined()
    }
    ready.resolve("https://phone.test")
    await expect.poll(() => grant.exchange({}).state).toBe("waiting")
    expect(grant.exchange({}).expires).toBe(time + 300_000)
    for (let i = 0; i < 30; i++) {
      time += 10_000
      grant.exchange({})
    }
    expect(grant.exchange({}).state).toBe("ended")
  })

  it("tells the phone that access ended before it takes the tunnel away", async () => {
    const { poll, device, tunnel } = await approved()
    const closed = once(device.peer, "close")
    expect(poll({ action: "stop" }).state).toBe("ended")
    expect(tunnel().aborted).toBe(false)
    expect((await closed)[0]).toBe(4001)
    await expect.poll(() => tunnel().aborted).toBe(true)
  })

  it("releases an unresponsive phone socket for authenticated resume", async () => {
    const { origin, room, poll, advance, resume } = await approved()
    advance(21_000)
    await expect.poll(() => poll().state, { timeout: 2500 }).toBe("away")
    await phone(origin, room, resume, true)
    await expect.poll(() => poll().state).toBe("live")
  })

  it("lets a locked phone return at any time until the hour ends", async () => {
    const { origin, room, poll, advance, device, resume } = await approved()
    device.peer.close()
    await expect.poll(() => poll().state).toBe("away")
    advance(50 * 60_000)
    expect(poll().state).toBe("away")
    const returned = await phone(origin, room, resume, true)
    await expect.poll(() => poll({ snapshot: view() }).state).toBe("live")
    await expect.poll(() => returned.frames.at(-1)?.type).toBe("view")
    returned.peer.close()
    await expect.poll(() => poll().state).toBe("away")
    advance(10 * 60_000)
    expect(poll().state).toBe("ended")
    await expect(fetch(origin)).rejects.toThrow()
  })

  it("closes failed starts and cannot resurrect a cancelled invitation", async () => {
    const failed = createGrant(async () => {
      throw new Error("offline")
    })
    cleanup.push(failed.end)
    await expect.poll(() => failed.exchange({}).state).toBe("ended")
    let assigned
    const setup = Promise.withResolvers()
    const pending = createGrant((_port, _signal, _end, publish) => {
      assigned = publish
      return setup.promise
    })
    cleanup.push(pending.end)
    await expect.poll(() => Boolean(assigned)).toBe(true)
    pending.end()
    assigned("https://phone.test")
    setup.resolve("https://phone.test")
    await new Promise((resolve) => setImmediate(resolve))
    expect(pending.exchange({})).toEqual({ state: "ended" })
  })

  it("shows nothing before the code is allowed and resumes only the approved phone", async () => {
    const { origin, room, secret, poll } = await setup()
    const device = await phone(origin, room, secret)
    const snapshot = view({ title: "Private conversation" })
    await expect.poll(() => device.frames.length).toBe(1)
    const { code, labels } = device.frames[0]
    expect(code).toMatch(/^\d{6}$/)
    expect(labels).toEqual({ compare: "Compare" })
    expect(poll({ action: "allow", code: "wrong", snapshot })).toMatchObject({ state: "confirm", code, link: undefined })
    expect(device.frames).toHaveLength(1)
    poll({ action: "allow", code, snapshot })
    await expect.poll(() => device.frames.at(-1)?.type).toBe("view")
    expect(device.frames.at(-1).snapshot).toEqual(snapshot)
    expect(device.wire.map((frame) => Buffer.from(frame).toString()).join("")).not.toContain(snapshot.title)
    const { resume } = device.frames.find((frame) => frame.type === "grant")
    device.peer.close()
    await expect.poll(() => poll().state).toBe("away")
    // Someone who knows the address but not the credential cannot get in, and cannot end the share either.
    await phone(origin, room, randomSecret(), true)
    await expect.poll(() => poll().state).toBe("away")
    const resumed = await phone(origin, room, resume, true)
    await expect.poll(() => poll().state).toBe("live")
    expect(resumed.frames).toHaveLength(0)
    const closed = once(resumed.peer, "close")
    poll({ action: "stop" })
    await closed
    expect(poll().state).toBe("ended")
    await expect(fetch(origin + "/api/session")).rejects.toThrow()
  })

  it("offers each phone request once and reports what happened to it", async () => {
    const { poll, device } = await approved()
    const act = { type: "act", kind: "message", text: "continue", sequence: 1, sessionId: "other" }
    device.channel.send(act)
    await expect.poll(() => poll({ snapshot: view() }).pending).toEqual({ id: 1, kind: "message", text: "continue" })
    expect(poll({ action: "consume", id: 2 }).accepted).toBe(false)
    expect(poll({ action: "consume", id: 1 }).accepted).toBe(true)
    expect(poll({ action: "consume", id: 1 }).accepted).toBe(false)
    expect(poll({ snapshot: view() }).pending).toBeUndefined()
    poll({ snapshot: view(), result: { id: 1, status: "queued" } })
    await expect.poll(() => device.frames.at(-1)?.receipt).toEqual({ id: 1, status: "queued" })
    device.channel.send(act)
    await expect.poll(() => device.frames.at(-1)).toEqual({ type: "refused", reason: "stale" })
    expect(poll({ snapshot: view() }).pending).toBeUndefined()
  })

  it("refuses requests that do not match the conversation and says why", async () => {
    const permission = { id: "p", canAllow: false }
    const question = { id: "q", options: ["/tmp"], custom: false }
    const snapshot = view({ permission, question })
    const { poll, device } = await approved(snapshot)
    const refused = async (request) => {
      const count = device.frames.filter((frame) => frame.type === "refused").length
      device.channel.send({ type: "act", sequence: 1, ...request })
      await expect.poll(() => device.frames.filter((frame) => frame.type === "refused").length).toBe(count + 1)
      expect(poll({ snapshot }).pending).toBeUndefined()
      return device.frames.findLast((frame) => frame.type === "refused").reason
    }
    expect(await refused({ kind: "message", text: " /command" })).toBe("command")
    expect(await refused({ kind: "message", text: "!cmd" })).toBe("command")
    expect(await refused({ kind: "message", text: "abc\u202etest" })).toBe("characters")
    expect(await refused({ kind: "message", text: "x".repeat(2001) })).toBe("stale")
    expect(await refused({ kind: "shell", text: "ls" })).toBe("stale")
    expect(await refused({ kind: "stop" })).toBe("stale")
    expect(await refused({ kind: "permission", target: "p", reply: "once" })).toBe("stale")
    expect(await refused({ kind: "permission", target: "p", reply: "always" })).toBe("stale")
    expect(await refused({ kind: "permission", target: "old", reply: "reject" })).toBe("stale")
    expect(await refused({ kind: "answer", target: "q", text: "typed" })).toBe("stale")
    expect(await refused({ kind: "answer", target: "old", text: "/tmp" })).toBe("stale")
    device.channel.send({ type: "act", sequence: 1, kind: "answer", target: "q", text: "/tmp" })
    await expect.poll(() => poll({ snapshot }).pending?.target).toBe("q")
    // The question was answered on the desktop before the renderer claimed the phone's answer.
    expect(poll({ snapshot: view() }).pending).toBeUndefined()
    await expect.poll(() => device.frames.at(-1)?.receipt).toEqual({ id: 1, status: "declined" })
  })

  it("runs a request whose phone was locked right after sending it", async () => {
    const { origin, room, poll, device, resume } = await approved()
    device.channel.send({ type: "act", sequence: 1, kind: "message", text: "continue" })
    await expect.poll(() => poll().pending?.id).toBe(1)
    device.peer.close()
    await expect.poll(() => poll({ snapshot: view() }).state).toBe("away")
    expect(poll({ action: "consume", id: 1 }).accepted).toBe(true)
    poll({ snapshot: view(), result: { id: 1, status: "sent" } })
    const returned = await phone(origin, room, resume, true)
    await expect
      .poll(() => {
        poll({ snapshot: view() })
        return returned.frames.at(-1)?.receipt
      })
      .toEqual({ id: 1, status: "sent" })
  })

  it("cancels a request that waits for a desktop decision when its phone disconnects", async () => {
    const { poll, device } = await approved(view({ confirmFirst: true }))
    device.channel.send({ type: "act", sequence: 1, kind: "message", text: "continue" })
    await expect.poll(() => poll().pending?.id).toBe(1)
    device.peer.close()
    await expect.poll(() => poll().state).toBe("away")
    expect(poll().pending).toBeUndefined()
    expect(poll({ action: "consume", id: 1 }).accepted).toBe(false)
  })

  it("reports an uncertain outcome without locking the phone out, and corrects it when the result arrives", async () => {
    const { poll, device, advance } = await approved()
    device.channel.send({ type: "act", sequence: 1, kind: "message", text: "continue" })
    await expect.poll(() => poll().pending?.id).toBe(1)
    poll({ action: "consume", id: 1 })
    advance(60_000)
    poll({ snapshot: view() })
    await expect.poll(() => device.frames.at(-1)?.receipt).toEqual({ id: 1, status: "unknown" })
    expect(device.frames.at(-1).snapshot.canSend).toBe(true)
    poll({ snapshot: view(), result: { id: 1, status: "sent" } })
    await expect.poll(() => device.frames.at(-1)?.receipt).toEqual({ id: 1, status: "sent" })
  })

  it("checks phone liveness by itself, however often the view changes", async () => {
    const { poll, device, advance } = await approved()
    advance(6000)
    poll({ snapshot: view({ status: "changed" }) })
    await expect.poll(() => device.frames.some((frame) => frame.type === "ping"), { timeout: 2500 }).toBe(true)
  })

  it("fails closed on a wrong invitation and an expired one", async () => {
    const { origin, room, poll } = await setup()
    await phone(origin, room, randomSecret())
    await expect.poll(() => poll().state).toBe("ended")
    const expired = await setup()
    expired.advance(300000)
    expect(expired.poll().state).toBe("ended")
    const abandoned = await setup()
    const device = await phone(abandoned.origin, abandoned.room, abandoned.secret)
    await expect.poll(() => abandoned.poll().state).toBe("confirm")
    device.peer.close()
    await expect.poll(() => abandoned.poll().state).toBe("ended")
    expect(abandoned.tunnel().aborted).toBe(true)
  })

  it("ends without its desktop window, but not because the computer slept", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] })
    try {
      let time = 0
      const changes = []
      const grant = createGrant(async () => "https://phone.test", { now: () => time, onEnd: () => changes.push("end") })
      cleanup.push(grant.end)
      time = 200_000
      vi.advanceTimersByTime(3000)
      expect(grant.exchange({}).state).not.toBe("ended")
      time += 90_000
      vi.advanceTimersByTime(5000)
      expect(grant.alive()).toBe(true)
      vi.advanceTimersByTime(1000)
      expect(grant.alive()).toBe(false)
      expect(changes).toEqual(["end"])
    } finally {
      vi.useRealTimers()
    }
  })
})

it("keeps an existing request under review when later requests can run directly", async () => {
  const { poll, device } = await approved(view({ confirmFirst: true }))
  device.channel.send({ type: "act", sequence: 1, kind: "message", text: "Check first" })
  await expect.poll(() => poll().pending?.id).toBe(1)
  expect(poll({ snapshot: view() }).pending.requiresReview).toBe(true)
  expect(poll({ action: "consume", id: 1 }).accepted).toBe(false)
  expect(poll({ action: "consume", id: 1, reviewed: true }).accepted).toBe(true)
  poll({ snapshot: view(), result: { id: 1, status: "sent" } })
  device.channel.send({ type: "act", sequence: 2, kind: "message", text: "Next" })
  await expect.poll(() => poll().pending?.id).toBe(2)
  expect(poll({ action: "consume", id: 2 }).accepted).toBe(true)
})
