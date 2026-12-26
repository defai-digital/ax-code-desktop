import { randomInt } from "node:crypto"
import { WebSocket } from "ws"
import { createPhoneServer } from "./phone-server.js"
import { createChannel, randomSecret } from "./phone/channel.js"

const INVITE = 300_000
const HOUR = 3_600_000
const HEARTBEAT = 20_000
const RECONNECT_WINDOW = 45_000

// The phone cannot choose the directory, session, operation ID or an SDK method.
// Only the local owner can consume a proposal, once, on a fresh screen.
export function createGrant(openTunnel, now = Date.now) {
  const room = randomSecret()
  const owner = randomSecret()
  const controller = new AbortController()
  const server = createPhoneServer(room, () => origin, join)
  let origin
  let ws
  let invite = randomSecret()
  let resume
  let reconnectBy = Infinity
  let channel
  let code
  let state = "connecting"
  let expires = now() + 10 * 60_000
  let heartbeat = now()
  let pending
  let receipt
  let snapshot
  let lastSent
  let lastPhone = now()
  let sequence = 0
  let lastProposal = -Infinity

  function end() {
    if (state === "ended") return
    state = "ended"
    clearInterval(timer)
    channel?.close()
    ws?.close(4001, "Grant ended")
    controller.abort()
    server.close()
    server.closeAllConnections()
    invite = resume = pending = code = receipt = snapshot = lastSent = undefined
  }

  function alive() {
    const time = now()
    if (time >= expires || time >= reconnectBy || time - heartbeat >= HEARTBEAT) end()
    return state !== "ended"
  }

  function publish() {
    if (!alive() || state !== "live" || !snapshot) return
    const next = JSON.stringify({ type: "view", snapshot, expires, pending: pending?.id, receipt })
    if (lastSent !== next) {
      channel.send({ type: "view", snapshot, expires, pending: pending?.id, receipt })
      lastSent = next
      // Streaming updates can replace every idle ping, but only phone replies prove liveness.
      if (now() - lastPhone < 5000) return
    }
    channel.send({ type: "ping" })
  }

  function receive(data) {
    if (!alive()) return
    if (!data || typeof data !== "object") return end()
    lastPhone = now()
    if (data.type === "leave") return end()
    if (state === "confirm" && data.type === "pong") return
    if (state === "pairing" && data.type === "pair") {
      invite = undefined
      code = String(randomInt(100000, 1000000))
      state = "confirm"
      channel.send({ type: "compare", code })
      return
    }
    if (state === "resuming" && data.type === "resume") {
      reconnectBy = Infinity
      state = "live"
      publish()
      return
    }
    if (state !== "live") return end()
    if (data.type === "pong") return
    if (
      data.type !== "propose" ||
      !snapshot ||
      receipt?.status === "unknown" ||
      pending ||
      now() - lastProposal < 2000 ||
      data.sequence !== sequence + 1 ||
      typeof data.text !== "string" ||
      !data.text.trim() ||
      data.text.length > 2000 ||
      !snapshot?.canSend ||
      data.revision !== snapshot.revision
    ) {
      channel.send({ type: "stale" })
      return
    }
    lastProposal = now()
    pending = { id: ++sequence, text: data.text, revision: snapshot.revision }
    publish()
  }

  function expireProposal() {
    if (!pending || pending.claimed) return
    receipt = { id: pending.id, status: "declined" }
    pending = undefined
  }

  function join(peer) {
    if (!alive() || (state !== "waiting" && state !== "away")) return peer.terminate()
    ws = peer
    ws.binaryType = "arraybuffer"
    ws.on("message", (data, binary) => {
      if (alive()) channel.receive(binary ? data : data.toString())
    })
    ws.once("close", () => {
      if (!resume || !alive()) return end()
      channel?.close()
      channel = lastSent = snapshot = ws = undefined
      expireProposal()
      // A failed handshake must not extend the phone's original reconnect window.
      reconnectBy = Math.min(reconnectBy, now() + RECONNECT_WINDOW)
      state = "away"
    })
    state = resume ? "resuming" : "pairing"
    lastPhone = now()
    channel = createChannel(resume ?? invite, true, {
      write: (frame) => {
        if (alive() && ws.readyState === WebSocket.OPEN) {
          if (ws.bufferedAmount > 262144) return end()
          ws.send(frame)
        }
      },
      ready: () => {},
      message: receive,
      error: end,
    })
  }

  server.on("error", end)
  server.listen(0, "127.0.0.1", async () => {
    if (!alive()) return server.close()
    try {
      origin = await openTunnel(server.address().port, controller.signal, end, (hostname) => {
        if (!alive()) return
        origin = hostname
        state = "publishing"
        expires = now() + 30 * 60_000
      })
      if (!alive()) return
      expires = now() + INVITE
      state = "waiting"
    } catch {
      end()
    }
  })
  const timer = setInterval(() => {
    if (!alive() || !channel) return
    // A network handoff may leave the old socket half-open. Release the slot for authenticated resume.
    if (state === "live" && now() - lastPhone > 20_000) ws?.terminate()
    else if (now() - lastPhone > 45000) end()
    else if (state === "confirm" && now() - lastPhone > 5000) channel.send({ type: "ping" })
  }, 1000)
  timer.unref()

  function exchange(body) {
    if (!alive()) return { state: "ended" }
    heartbeat = now()
    if (body.action === "stop") end()
    if (state === "confirm" && typeof code === "string" && body.action === "allow" && body.code === code) {
      state = "live"
      code = undefined
      expires = now() + HOUR
      resume = randomSecret()
      channel.send({ type: "grant", resume })
    }
    if (body.action === "consume") {
      if (
        state !== "live" ||
        !pending ||
        pending.id !== body.id ||
        pending.revision !== body.revision ||
        snapshot?.revision !== body.revision ||
        pending.claimed
      )
        return { accepted: false }
      pending.claimed = true
      pending.deadline = now() + 60000
      return { accepted: true }
    }
    if (
      pending &&
      (pending.claimed || body.result?.status === "declined") &&
      body.result?.id === pending.id &&
      ["sent", "declined", "unknown"].includes(body.result.status)
    ) {
      receipt = { id: pending.id, status: body.result.status }
      pending = undefined
    }
    // A renderer may keep polling while the SDK is stuck after local consent.
    // Never offer the same operation twice when its outcome is uncertain.
    if (pending?.claimed && now() >= pending.deadline) {
      receipt = { id: pending.id, status: "unknown" }
      pending = undefined
    }
    if (state === "live" && body.snapshot) {
      if (pending && (pending.revision !== body.snapshot.revision || !body.snapshot.canSend)) expireProposal()
      snapshot = receipt?.status === "unknown" ? { ...body.snapshot, canSend: false } : body.snapshot
      publish()
    }
    return {
      state,
      expires: state === "connecting" || state === "publishing" ? undefined : expires,
      code,
      pending: state === "live" && !pending?.claimed ? pending : undefined,
      link: state === "waiting" ? origin + "/#" + room + "." + invite : undefined,
    }
  }
  return { owner, exchange, end, alive }
}
