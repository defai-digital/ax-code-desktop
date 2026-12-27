import { randomInt } from "node:crypto"
import { WebSocket } from "ws"
import { createPhoneServer } from "./phone-server.js"
import { createChannel, randomSecret } from "./phone/channel.js"

const INVITE = 300_000
const HOUR = 3_600_000
// The renderer polls every 1.5 seconds. The extra ticks are counted while this process runs, so a computer
// that wakes from sleep gives the renderer time to poll before it counts as lost.
const HEARTBEAT = 90_000
const LOST_TICKS = 6
const SILENT_PHONE = 20_000
const CONNECTED = new Set(["live", "away", "resuming"])

// Returns why the current view cannot take this request, or undefined when it can.
function refusal(request, view) {
  if (!view) return "stale"
  const { kind, target, text, reply } = request
  if (kind === "stop") return view.running ? undefined : "stale"
  if (kind === "permission") {
    if (!view.permission || view.permission.id !== target) return "stale"
    return reply === "reject" || (reply === "once" && view.permission.canAllow) ? undefined : "stale"
  }
  if (typeof text !== "string" || !text.trim() || text.length > 2000) return "stale"
  if (kind === "answer") {
    const { question } = view
    if (!question || question.id !== target) return "stale"
    if (question.options.includes(text)) return undefined
    if (!question.custom) return "stale"
  } else if (kind !== "message" || !view.canSend) {
    return "stale"
  } else if (/^[!/]/.test(text.trimStart())) {
    return "command"
  }
  return /[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(text.replace(/[\n\t]/g, "")) ? "characters" : undefined
}

// The phone cannot choose the directory, session, operation ID or an SDK method.
// Only the local owner can claim a request, and only once.
export function createGrant(openTunnel, { now = Date.now, labels = {}, onEnd = () => {} } = {}) {
  const room = randomSecret()
  const owner = randomSecret()
  const controller = new AbortController()
  const server = createPhoneServer(room, () => origin, join)
  let origin
  let ws
  let invite = randomSecret()
  let resume
  let channel
  let code
  let state = "connecting"
  let expires = now() + 10 * 60_000
  let heartbeat = now()
  let lostTicks = 0
  let pending
  let receipt
  let snapshot
  let confirmFirst = false
  let lastSent
  let lastPhone = now()
  let sequence = 0

  function end() {
    if (state === "ended") return
    state = "ended"
    clearInterval(timer)
    channel?.close()
    // The tunnel stays up for a moment, so the phone learns that access ended and clears its page.
    if (ws) {
      const timeout = setTimeout(() => controller.abort(), 1000)
      ws.once("close", () => {
        clearTimeout(timeout)
        controller.abort()
      })
      ws.close(4001, "Grant ended")
    } else {
      controller.abort()
    }
    server.close()
    server.closeAllConnections()
    invite = resume = pending = code = receipt = snapshot = lastSent = undefined
    onEnd()
  }

  function alive() {
    if (now() >= expires) end()
    return state !== "ended"
  }

  function publish() {
    if (!alive() || state !== "live" || !snapshot) return
    const view = { type: "view", snapshot, expires, pending: pending?.id, receipt }
    if (pending?.requiresReview) view.snapshot = { ...snapshot, confirmFirst: true }
    const next = JSON.stringify(view)
    if (lastSent === next) return
    channel.send(view)
    lastSent = next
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
      channel.send({ type: "compare", code, labels })
      return
    }
    if (state === "resuming" && data.type === "resume") {
      state = "live"
      publish()
      return
    }
    if (state !== "live") return end()
    if (data.type === "pong") return
    if (data.type !== "act") return end()
    const reason = pending || data.sequence !== sequence + 1 ? "stale" : refusal(data, snapshot)
    if (reason) {
      channel.send({ type: "refused", reason })
      return
    }
    const { kind, target, text, reply } = data
    pending = { id: ++sequence, kind, target, text, reply }
    if (confirmFirst && kind !== "stop") pending.requiresReview = true
    publish()
  }

  function decline() {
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
      ws = undefined
      if (!resume || !alive()) return end()
      channel?.close()
      // A reconnected phone waits for a fresh view instead of showing the one from before the gap.
      channel = lastSent = snapshot = undefined
      // People send and then lock the phone, so an accepted request still runs. One that waits
      // for a desktop decision does not outlive the connection that asked for it.
      if (pending?.requiresReview) decline()
      state = "away"
    })
    state = resume ? "resuming" : "pairing"
    lastPhone = now()
    channel = createChannel(resume ?? invite, true, {
      write: (frame) => {
        if (alive() && ws?.readyState === WebSocket.OPEN) {
          if (ws.bufferedAmount > 262144) return ws.terminate()
          ws.send(frame)
        }
      },
      ready: () => {},
      message: receive,
      // An approved phone may reconnect after a broken connection. An unapproved one needs a new code.
      error: () => (resume ? ws?.terminate() : end()),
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
    lostTicks = now() - heartbeat >= HEARTBEAT ? lostTicks + 1 : 0
    if (lostTicks >= LOST_TICKS) return end()
    if (!alive() || !channel) return
    const silent = now() - lastPhone
    // A network handoff may leave the old socket half-open. Release the slot for authenticated resume.
    if (resume && silent > SILENT_PHONE) ws?.terminate()
    else if (silent > 45_000) end()
    else if ((state === "confirm" || state === "live") && silent > 4000) channel.send({ type: "ping" })
  }, 1000)
  timer.unref()

  function exchange(body) {
    heartbeat = now()
    lostTicks = 0
    if (!alive()) return { state: "ended" }
    if (body.action === "stop") {
      end()
      return { state: "ended" }
    }
    if (state === "confirm" && typeof code === "string" && body.action === "allow" && body.code === code) {
      state = "live"
      code = undefined
      expires = now() + HOUR
      resume = randomSecret()
      channel.send({ type: "grant", resume, ttl: HOUR })
    }
    if (body.action === "consume") {
      if (!CONNECTED.has(state) || !pending || pending.id !== body.id || pending.claimed) return { accepted: false }
      if (pending.requiresReview && body.reviewed !== true) return { accepted: false }
      pending.claimed = true
      pending.deadline = now() + 60_000
      return { accepted: true }
    }
    const { result } = body
    if (result && ["sent", "queued", "declined", "unknown"].includes(result.status)) {
      if (pending?.id === result.id && (pending.claimed || result.status === "declined")) {
        receipt = { id: pending.id, status: result.status }
        pending = undefined
      } else if (receipt?.id === result.id && receipt.status === "unknown") {
        // The outcome arrived after the deadline below gave up on it.
        receipt = { id: receipt.id, status: result.status }
      }
    }
    // A renderer may keep polling while the SDK is stuck after a claim.
    // Never offer the same operation twice when its outcome is uncertain.
    if (pending?.claimed && now() >= pending.deadline) {
      receipt = { id: pending.id, status: "unknown" }
      pending = undefined
    }
    if (CONNECTED.has(state) && body.snapshot) {
      confirmFirst = body.snapshot.confirmFirst === true
      if (pending && refusal(pending, body.snapshot)) decline()
      // Changing the preference cannot approve a request already waiting for a decision.
      if (confirmFirst && pending && !pending.claimed && pending.kind !== "stop") pending.requiresReview = true
      if (state === "live") {
        snapshot = body.snapshot
        publish()
      }
    }
    return {
      state,
      expires: state === "connecting" || state === "publishing" ? undefined : expires,
      code,
      pending: CONNECTED.has(state) && !pending?.claimed ? pending : undefined,
      link: state === "waiting" ? origin + "/#" + room + "." + invite : undefined,
    }
  }
  return { owner, exchange, end, alive }
}
