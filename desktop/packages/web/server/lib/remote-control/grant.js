import { randomInt } from "node:crypto"
import { WebSocket } from "ws"
import { createChannel, randomSecret } from "./phone/channel.js"

const INVITE = 300_000
const HOUR = 3_600_000
const HEARTBEAT = 20_000

export function relayOrigin(value) {
  if (!value) return null
  try {
    const url = new URL(value)
    if (value !== url.origin && value !== url.origin + "/") return null
    if (url.protocol === "https:" || (url.protocol === "http:" && url.hostname === "127.0.0.1")) return url.origin
  } catch {
    return null
  }
  return null
}

// The relay cannot choose the directory, session, operation ID or an SDK method.
// Only the local owner can consume a proposal, once, on a fresh screen.
export function createGrant(origin, now = Date.now) {
  const room = randomSecret()
  const owner = randomSecret()
  const ws = new WebSocket(origin.replace(/^http/, "ws") + "/host/" + room, {
    maxPayload: 16384,
    handshakeTimeout: 8000,
    perMessageDeflate: false,
  })
  ws.binaryType = "arraybuffer"
  let invite = randomSecret()
  let resume
  let channel
  let code
  let state = "connecting"
  let expires = now() + INVITE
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
    ws.terminate()
    invite = resume = pending = code = receipt = snapshot = lastSent = undefined
  }

  function alive() {
    if (now() >= expires || now() - heartbeat >= HEARTBEAT) end()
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

  function join() {
    if (state !== "waiting" && state !== "away") return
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

  ws.on("open", () => {
    if (alive()) state = "waiting"
  })
  ws.on("error", end)
  ws.on("close", end)
  ws.on("message", (data, binary) => {
    if (!alive()) return
    if (!binary && data.toString() === "join") return join()
    if (!binary && data.toString() === "leave") {
      if (!resume) return end()
      channel?.close()
      channel = lastSent = snapshot = undefined
      expireProposal()
      state = "away"
      return
    }
    if (!channel) return end()
    channel.receive(binary ? data : data.toString())
  })
  const timer = setInterval(() => {
    if (!alive() || !channel) return
    if (now() - lastPhone > 45000) end()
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
      expires,
      code,
      pending: state === "live" && !pending?.claimed ? pending : undefined,
      link: state === "waiting" ? origin + "/#" + room + "." + invite : undefined,
    }
  }
  return { owner, exchange, end, alive }
}
