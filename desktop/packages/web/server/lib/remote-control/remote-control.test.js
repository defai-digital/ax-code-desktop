import { once } from "node:events"
import { createServer } from "node:http"
import express from "express"
import { describe, expect, it, afterEach } from "vitest"
import { WebSocket } from "ws"
import { createRelay } from "./relay.js"
import { createGrant, relayOrigin } from "./grant.js"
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
  const peer = new WebSocket(origin.replace("http", "ws") + "/phone/" + room, { origin: "https://phone.test" })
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

async function setup() {
  let time = 1_000_000
  const relay = createRelay("https://phone.test")
  const origin = await listen(relay)
  const host = createGrant(origin, () => time)
  cleanup.push(host.end)
  const poll = (body = {}) => host.exchange(body)
  await expect.poll(() => poll().state).toBe("waiting")
  const [room, secret] = new URL(poll().link).hash.slice(1).split(".")
  return {
    poll,
    origin,
    room,
    secret,
    advance(ms) {
      time += ms
    },
  }
}

describe("outbound remote control", () => {
  it("keeps the desktop opt-in, local and behind the API guard", async () => {
    for (const origin of [
      "https://x/redirect",
      "http://example.org",
      "https://user@x",
      "file:///etc",
      "https://x?token=a",
    ]) {
      expect(relayOrigin(origin)).toBeNull()
    }
    expect(relayOrigin("https://relay.example/")).toBe("https://relay.example")
    const app = express()
    app.use("/api", createApiRequestSecurityMiddleware())
    registerRemoteControl(app, "")
    const url = (await listen(createServer(app))) + "/api/system/remote-control"
    const post = (action, origin) =>
      fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json", origin },
        body: JSON.stringify({ action }),
      })
    expect((await post("config", "https://remote.example")).status).toBe(403)
    expect((await post("start", "http://localhost")).status).toBe(403)
  })

  it("requires the owner token before any local decision, including revoke", async () => {
    const relay = createRelay("https://phone.test")
    const origin = await listen(relay)
    const app = express()
    registerRemoteControl(app, origin)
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
    expect((await post({ action: "allow" })).status).toBe(403)
    expect((await post({ owner: "bad", action: "consume" })).status).toBe(403)
    expect((await post({ owner: "bad", action: "stop" })).status).toBe(403)
    expect((await (await post({ owner, action: "stop" })).json()).state).toBe("ended")
    expect((await post({ owner, action: "poll" })).status).toBe(403)
  })

  it("requires a matching local decision before projection and resumes only the approved phone", async () => {
    const { origin, room, secret, poll, advance } = await setup()
    const device = await phone(origin, room, secret)
    const snapshot = { title: "Private conversation", revision: "rev", canSend: true, messages: [] }
    await expect.poll(() => device.frames.length).toBe(1)
    const { code } = device.frames[0]
    expect(code).toMatch(/^\d{6}$/)
    expect(poll({ action: "allow", code: "wrong", snapshot })).toMatchObject({
      state: "confirm",
      code,
      link: undefined,
    })
    expect(device.frames).toHaveLength(1)
    poll({ action: "allow", code, snapshot })
    await expect.poll(() => device.frames.at(-1)?.type).toBe("view")
    expect(device.frames.at(-1).snapshot).toEqual(snapshot)
    expect(device.wire.map((frame) => Buffer.from(frame).toString()).join("")).not.toContain(snapshot.title)
    const invite = device.frames.find((frame) => frame.type === "grant")
    const proposal = { type: "propose", revision: "rev", text: "continue", sequence: 1, sessionId: "other" }
    device.channel.send(proposal)
    await expect.poll(() => poll({ snapshot }).pending).toEqual({ id: 1, revision: "rev", text: "continue" })
    const consume = { action: "consume", id: 1, revision: "rev" }
    expect(poll({ ...consume, revision: "wrong" }).accepted).toBe(false)
    expect(poll(consume).accepted).toBe(true)
    expect(poll(consume).accepted).toBe(false)
    poll({ snapshot, result: { id: 1, status: "sent" } })
    advance(3000)
    device.channel.send(proposal)
    await expect.poll(() => device.frames.at(-1)?.type).toBe("stale")
    expect(poll({ snapshot }).pending).toBeUndefined()
    device.peer.close()
    await expect.poll(() => poll().state).toBe("away")
    const resumed = await phone(origin, room, invite.resume, true)
    await expect.poll(() => poll().state).toBe("live")
    expect(resumed.frames).toHaveLength(0)
    await expect
      .poll(() => {
        poll({ snapshot })
        return resumed.frames[0]?.receipt?.status
      })
      .toBe("sent")
    const closed = once(resumed.peer, "close")
    poll({ action: "stop" })
    await closed
    expect(poll().state).toBe("ended")
    expect((await fetch(origin + "/api/session")).status).toBe(404)
  })

  it("checks phone liveness even while every desktop poll changes the view", async () => {
    const { origin, room, secret, poll, advance } = await setup()
    const device = await phone(origin, room, secret)
    await expect.poll(() => device.frames[0]?.type).toBe("compare")
    const snapshot = { revision: "start", canSend: false, messages: [] }
    poll({ action: "allow", code: device.frames[0].code, snapshot })
    for (let i = 0; i < 9; i++) {
      advance(6000)
      poll({ snapshot: { ...snapshot, revision: String(i) } })
    }
    await expect.poll(() => device.frames.some((frame) => frame.snapshot?.revision === "8")).toBe(true)
    expect(device.frames.some((frame) => frame.type === "ping")).toBe(true)
  })

  it("expires a stale proposal, cancels offline review and holds uncertain sends", async () => {
    const { origin, room, secret, poll, advance } = await setup()
    const device = await phone(origin, room, secret)
    await expect.poll(() => device.frames[0]?.type).toBe("compare")
    const snapshot = { revision: "one", canSend: true, messages: [] }
    poll({ action: "allow", code: device.frames[0].code, snapshot })
    await expect.poll(() => device.frames.at(-1)?.type).toBe("view")
    const invite = device.frames.find((frame) => frame.type === "grant")
    const propose = { type: "propose", revision: "one", text: "follow up", sequence: 1 }
    device.channel.send(propose)
    await expect.poll(() => poll().pending?.id).toBe(1)
    snapshot.revision = "two"
    expect(poll({ snapshot }).pending).toBeUndefined()
    expect(poll({ action: "consume", id: 1, revision: "one" }).accepted).toBe(false)
    advance(2500)
    device.channel.send({ ...propose, sequence: 2, revision: "two" })
    await expect.poll(() => poll().pending?.id).toBe(2)
    device.peer.close()
    await expect.poll(() => poll().state).toBe("away")
    const other = await phone(origin, room, invite.resume, true)
    await expect
      .poll(() => {
        poll({ snapshot })
        return other.frames[0]?.receipt
      })
      .toEqual({ id: 2, status: "declined" })
    expect(poll().pending).toBeUndefined()
    advance(2500)
    other.channel.send({ ...propose, sequence: 3, revision: "two" })
    await expect.poll(() => poll().pending?.id).toBe(3)
    expect(poll({ action: "consume", id: 3, revision: "two" }).accepted).toBe(true)
    for (let i = 0; i < 6; i++) {
      advance(10000)
      poll({ snapshot })
    }
    await expect
      .poll(() => other.frames.find((frame) => frame.receipt?.status === "unknown")?.snapshot.canSend)
      .toBe(false)
    advance(3600000)
    expect(poll().state).toBe("ended")
  })

  it("fails closed on wrong secrets, expired invites and a missing desktop", async () => {
    const { origin, room, poll } = await setup()
    await phone(origin, room, randomSecret())
    await expect.poll(() => poll().state).toBe("ended")
    const grant = await setup()
    grant.advance(20000)
    expect(grant.poll().state).toBe("ended")
    const expired = await setup()
    expired.advance(300000)
    expect(expired.poll().state).toBe("ended")
  })
})
