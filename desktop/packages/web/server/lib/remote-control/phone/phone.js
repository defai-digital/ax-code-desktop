/* global location, history, document, window, WebSocket */
import { createChannel } from "./channel.js"

let [room, secret] = location.hash.slice(1).split(".")
history.replaceState(null, "", "/")
const get = (id) => document.getElementById(id)
const form = document.querySelector("form")
const input = get("text")
let socket
let channel
let view
let expires = 0
let active = true
let outstanding = 0
let uncertain = false
let lastSeen = Date.now()
let connectedAt = 0
let retry
let disconnectedAt

function clearView() {
  get("messages").replaceChildren()
  get("title").textContent = "Remote Control"
  get("scope").textContent = input.value = get("result").textContent = get("question").textContent = ""
  form.hidden = true
  if (view?.pending) outstanding = view.pending
  view = undefined
}

function end() {
  if (!active) return
  active = false
  clearInterval(watchdog)
  clearTimeout(retry)
  channel?.close()
  socket?.close()
  clearView()
  secret = channel = undefined
  get("status").textContent = "Access ended. Scan a new code on the desktop."
  form.hidden = get("leave").hidden = true
}

function render(data) {
  const { snapshot, pending, receipt } = data
  // Follow-ups and answers share a field. Even identical questions can be separate requests.
  const previous = view?.snapshot
  if (!previous || previous.questionId !== snapshot.questionId || previous.question !== snapshot.question) {
    input.value = ""
  }
  const messages = get("messages")
  const follow = !view || window.innerHeight + window.scrollY >= document.body.scrollHeight - 80
  if (JSON.stringify(view?.snapshot.messages) !== JSON.stringify(snapshot.messages)) {
    messages.replaceChildren(
      ...snapshot.messages.map(({ role, text }) => {
        const row = document.createElement("article")
        row.dataset.role = role
        const label = document.createElement("strong")
        label.textContent = role === "user" ? "You" : "AX Code"
        row.append(label, "\n", text)
        return row
      }),
    )
    if (follow) window.requestAnimationFrame(() => window.scrollTo(0, document.body.scrollHeight))
  }
  const submitted = outstanding || view?.pending
  const missing = submitted && !pending && receipt?.id !== submitted
  if (submitted && receipt?.id === submitted && receipt.status === "sent") input.value = ""
  // A spontaneous update can cross a proposal in flight. Wait for its own
  // acknowledgement; on resume, never retry a frame whose delivery is uncertain.
  if (pending === outstanding || receipt?.id === outstanding) outstanding = 0
  if (missing && socket.rejoining) {
    uncertain = true
    outstanding = 0
  }
  disconnectedAt = undefined
  socket.rejoining = false
  view = data
  get("status").textContent = snapshot.status + " · Ends " + new Date(data.expires).toLocaleTimeString()
  get("title").textContent = snapshot.title
  get("scope").textContent = "Recent messages · Each request needs desktop confirmation"
  get("question").textContent = snapshot.question || "Follow up"
  const outcomes = {
    sent: "Sent",
    declined: "Declined on desktop",
    unknown: "Outcome uncertain. Check desktop history. Pair again to send more.",
  }
  get("result").textContent = pending
    ? "Waiting for desktop confirmation"
    : uncertain
      ? outcomes.unknown
      : outstanding
        ? "Confirming delivery…"
        : outcomes[receipt?.status] || ""
  input.disabled = get("send").disabled = Boolean(pending || outstanding || uncertain) || !snapshot.canSend
  form.hidden = get("leave").hidden = false
}

function receive(data) {
  lastSeen = Date.now()
  switch (data.type) {
    case "compare":
      get("title").textContent = data.code
      get("status").textContent = "Check this code on your desktop before allowing access."
      break
    case "grant":
      secret = data.resume
      expires = Date.now() + 3600000
      break
    case "view":
      render(data)
      break
    case "ping":
      channel.send({ type: "pong" })
      break
    case "stale":
      get("result").textContent = "Session changed. Review the latest state before sending."
      outstanding = 0
      input.disabled = get("send").disabled = !view?.snapshot.canSend || Boolean(view?.pending)
      break
    default:
      end()
  }
}

function connect() {
  if (!active || !crypto.subtle || !/^[\w-]{43}$/.test(room) || !/^[\w-]{43}$/.test(secret)) return end()
  const url = location.origin.replace(/^http/, "ws") + "/phone/" + room
  connectedAt = Date.now()
  const peer = new WebSocket(url)
  peer.rejoining = Boolean(expires)
  socket = peer
  peer.binaryType = "arraybuffer"
  channel = createChannel(secret, false, {
    write: (frame) => {
      if (peer.readyState === WebSocket.OPEN) peer.send(frame)
    },
    ready: () => channel.send({ type: expires ? "resume" : "pair" }),
    message: receive,
    error: end,
  })
  peer.onopen = () => channel.open()
  peer.onmessage = (event) => channel.receive(event.data)
  peer.onclose = (event) => {
    channel?.close()
    // The one-use invitation is spent before approval. Only the approved tab
    // has a resume credential, including when the browser suspended its timers.
    if (!active || event.code === 4001 || !expires || Date.now() >= expires) return end()
    disconnectedAt ??= Date.now()
    clearView()
    input.disabled = get("send").disabled = true
    get("status").textContent = "Reconnecting…"
    retry = setTimeout(connect, 2000)
  }
}

form.onsubmit = (event) => {
  event.preventDefault()
  if (!active || input.disabled || outstanding || !view || !input.value.trim() || socket.readyState !== WebSocket.OPEN) return
  outstanding = (view.receipt?.id ?? 0) + 1
  input.disabled = get("send").disabled = true
  get("result").textContent = "Confirming delivery…"
  channel.send({ type: "propose", sequence: outstanding, revision: view.snapshot.revision, text: input.value })
}
get("leave").onclick = () => {
  if (!active) return
  if (socket.readyState !== WebSocket.OPEN) return end()
  channel.send({ type: "leave" })
  input.disabled = get("send").disabled = true
  setTimeout(end, 500)
}
window.addEventListener("pagehide", end, { once: true })
const watchdog = setInterval(() => {
  if (!active) return
  if (expires && Date.now() >= expires) return end()
  if (disconnectedAt && Date.now() - disconnectedAt > 45000) return end()
  if (view && Date.now() - lastSeen > 45000) clearView()
  if (socket.readyState <= WebSocket.OPEN && Date.now() - Math.max(lastSeen, connectedAt) > 15000) socket.close()
}, 3000)
connect()
