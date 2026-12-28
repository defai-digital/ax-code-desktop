/* global location, history, document, window, WebSocket, sessionStorage */
import { createChannel } from "./channel.js"

const STORE = "ax-code-remote"
const get = (id) => document.getElementById(id)
const controls = ["deny", "allow", "reply", "send", "stop"].map(get)
let [room, secret] = location.hash.slice(1).split(".")
history.replaceState(null, "", "/")
let labels = {}
let expires = 0
let outstanding
// A phone may discard a tab in the background. Only an approved tab stored something to return with.
if (!secret) {
  try {
    const saved = JSON.parse(sessionStorage.getItem(STORE) ?? "{}")
    ;({ room, secret, expires, labels } = saved)
    if (Number.isSafeInteger(saved.awaiting) && saved.awaiting > 0) outstanding = { sequence: saved.awaiting }
    labels ??= {}
  } catch {
    // Storage can be blocked. The tab then needs a new code after a reload.
  }
}
let socket
let channel
let view
let fresh = false
let active = true
let notice = ""
let noticeReceipt
let lastSeen = Date.now()
let connectedAt = 0
let upgradeRetries = 2
let retry
let settling
// The desktop sends its own language with the comparison code. Until then there is nothing to translate from.
const label = (name) => labels[name] ?? ""
const say = (id, text) => {
  get(id).textContent = text
}

function save() {
  try {
    // A reload can match the desktop's receipt without keeping or replaying the request body.
    sessionStorage.setItem(STORE, JSON.stringify({ room, secret, expires, labels, awaiting: outstanding?.sequence }))
  } catch {
    // See above.
  }
}

function clearView() {
  get("messages").replaceChildren()
  for (const id of ["title", "permission-detail", "question-text"]) say(id, "")
  get("options").replaceChildren()
  get("controls").hidden = true
  view = undefined
}

function end(notifyDesktop = false) {
  if (!active) return
  active = false
  clearInterval(watchdog)
  clearTimeout(settling)
  clearTimeout(retry)
  const link = channel
  const peer = socket
  const close = () => {
    link?.close()
    peer?.close()
  }
  if (notifyDesktop) {
    // Let the final frame drain, but revoke local access before another input or a reload.
    link.send({ type: "leave" })
    setTimeout(close, 500)
  } else {
    close()
  }
  clearView()
  get("text").value = get("answer").value = ""
  secret = channel = socket = outstanding = undefined
  try {
    sessionStorage.removeItem(STORE)
  } catch {
    // See above.
  }
  say("status", label("ended") || "Access ended. Start remote control again on your computer.")
  get("leave").hidden = true
}

function translate() {
  const text = { leave: "end", deny: "deny", allow: "allow", reply: "answer", send: "send", stop: "stop" }
  for (const [id, name] of Object.entries(text)) say(id, label(name))
  if (label("language")) document.documentElement.lang = label("language")
  say("permission-title", label("approve"))
  say("question-title", label("asks"))
  say("desktop", label("desktop"))
  get("text").placeholder = label("message")
  get("text").setAttribute("aria-label", label("message"))
  get("answer").placeholder = label("answer")
  get("answer").setAttribute("aria-label", label("answer"))
}

function update() {
  const online = active && fresh && Boolean(view) && socket?.readyState === WebSocket.OPEN
  const blocked = !online || Boolean(outstanding || view.pending)
  for (const control of controls) control.disabled = blocked
  // A card that just replaced another one ignores a tap that was meant for the previous one.
  const paused = blocked || Boolean(settling)
  for (const option of get("options").children) option.disabled = paused
  for (const id of ["deny", "reply", "stop"]) get(id).disabled = paused
  get("leave").disabled = !online
  if (view) {
    get("send").disabled = blocked || !view.snapshot.canSend
    get("allow").disabled = paused || !view.snapshot.permission?.canAllow
  }
  say("result", outstanding || view?.pending ? label(view?.snapshot.confirmFirst ? "waiting" : "sending") : notice)
}

function renderMessages(messages) {
  const follow = !view || window.innerHeight + window.scrollY >= document.body.scrollHeight - 80
  if (JSON.stringify(view?.snapshot.messages) === JSON.stringify(messages)) return
  get("messages").replaceChildren(
    ...messages.map(({ role, text }) => {
      const row = document.createElement("article")
      row.dataset.role = role
      row.dir = "auto"
      const name = document.createElement("strong")
      name.textContent = role === "user" ? label("you") : "AX Code"
      row.append(name, "\n", text)
      return row
    }),
  )
  if (follow) window.requestAnimationFrame(() => window.scrollTo(0, document.body.scrollHeight))
}

function renderQuestion(question) {
  get("question").hidden = !question
  if (question?.id === view?.snapshot.question?.id) return
  get("answer").value = ""
  say("question-text", question?.text ?? "")
  get("custom").hidden = !question?.custom
  get("options").replaceChildren(
    ...(question?.options ?? []).map((text) => {
      const option = document.createElement("button")
      option.type = "button"
      option.dir = "auto"
      option.textContent = text
      option.onclick = () => act({ kind: "answer", target: question.id, text })
      return option
    }),
  )
}

function render(data) {
  const { snapshot, receipt } = data
  const previous = view?.snapshot
  if (previous?.permission?.id !== snapshot.permission?.id || previous?.question?.id !== snapshot.question?.id) {
    clearTimeout(settling)
    settling = setTimeout(() => {
      settling = undefined
      update()
    }, 700)
  }
  renderMessages(snapshot.messages)
  renderQuestion(snapshot.question)
  const { permission } = snapshot
  get("permission").hidden = !permission
  say("permission-detail", permission ? permission.name + "\n" + permission.detail : "")
  say("permission-note", permission?.note ?? "")
  get("desktop").hidden = !snapshot.needsDesktop
  get("stop").hidden = !snapshot.running
  say("title", snapshot.title)
  say(
    "status",
    snapshot.status + " · " + label("ends").replace("{time}", new Date(data.expires).toLocaleTimeString([], { timeStyle: "short" })),
  )
  if (outstanding && receipt?.id === outstanding.sequence) {
    const { input, text } = outstanding
    // Keep a draft that did not arrive, and one typed since.
    if (input && receipt.status !== "declined" && input.value === text) input.value = ""
    notice = label(receipt.status)
    noticeReceipt = receipt.id
    outstanding = undefined
    save()
  } else if (receipt && receipt.id === noticeReceipt) {
    // A late desktop result can settle a previously uncertain delivery.
    notice = label(receipt.status)
  } else if (outstanding && data.pending !== outstanding.sequence && outstanding.socket !== socket) {
    // The connection broke around the send and the desktop knows nothing about it. Never send it again by itself.
    notice = label("unknown")
    outstanding = undefined
    save()
  }
  view = data
  fresh = true
  get("controls").hidden = get("leave").hidden = false
  update()
}

function act(request, input) {
  if (!active || !fresh || outstanding || !view || view.pending || socket.readyState !== WebSocket.OPEN) return
  const sequence = (view.receipt?.id ?? 0) + 1
  outstanding = { sequence, socket, input, text: input?.value }
  save()
  noticeReceipt = undefined
  notice = ""
  channel.send({ type: "act", sequence, ...request })
  update()
}

function receive(data) {
  lastSeen = Date.now()
  switch (data.type) {
    case "compare":
      labels = data.labels
      translate()
      say("title", data.code)
      say("status", label("compare"))
      break
    case "grant":
      secret = data.resume
      expires = Date.now() + data.ttl
      save()
      break
    case "view":
      render(data)
      break
    case "ping":
      channel.send({ type: "pong" })
      break
    case "refused":
      notice = label(data.reason)
      outstanding = undefined
      save()
      update()
      break
    default:
      end()
  }
}

function connect() {
  clearTimeout(retry)
  // An open socket is not actionable until this connection has supplied its own view.
  fresh = false
  channel?.close()
  if (!active || !crypto.subtle || !/^[\w-]{43}$/.test(room) || !/^[\w-]{43}$/.test(secret)) return end()
  if (expires && Date.now() >= expires) return end()
  connectedAt = Date.now()
  const peer = new WebSocket(location.origin.replace(/^http/, "ws") + "/phone/" + room)
  const resuming = Boolean(expires)
  socket = peer
  peer.binaryType = "arraybuffer"
  const link = createChannel(secret, false, {
    write: (frame) => {
      if (peer.readyState === WebSocket.OPEN) peer.send(frame)
    },
    ready: () => link.send({ type: resuming ? "resume" : "pair" }),
    message: (data) => {
      if (active && socket === peer) receive(data)
    },
    error: () => (resuming ? peer.close() : end()),
  })
  channel = link
  peer.onopen = () => {
    // Once the handshake starts, only an approved tab may reconnect.
    upgradeRetries = 0
    link.open()
  }
  peer.onmessage = (event) => link.receive(event.data)
  peer.onclose = (event) => {
    link.close()
    if (socket !== peer) return
    fresh = false
    if (active && !expires && event.code === 1006 && upgradeRetries > 0) {
      // The edge can serve the page before the first WebSocket upgrade succeeds.
      upgradeRetries--
      retry = setTimeout(connect, 2000)
      return
    }
    // The one-use invitation is spent before approval. Only the approved tab
    // has a resume credential, including when the browser suspended its timers.
    if (!active || event.code === 4001 || !expires || Date.now() >= expires) return end()
    say("status", label("reconnecting"))
    update()
    retry = setTimeout(connect, 2000)
  }
}

// Closing a dead socket can take a minute, so the next one does not wait for it.
function reconnect() {
  const old = socket
  say("status", label("reconnecting"))
  connect()
  old?.close()
  update()
}

function submit(event, id, request) {
  event.preventDefault()
  const input = get(id)
  if (input.value.trim()) act({ ...request, text: input.value }, input)
}
get("composer").onsubmit = (event) => submit(event, "text", { kind: "message" })
get("question").onsubmit = (event) =>
  submit(event, "answer", { kind: "answer", target: view?.snapshot.question?.id })
for (const id of ["text", "answer"]) {
  get(id).oninput = () => {
    // The user may type the same text again before the first receipt arrives.
    if (outstanding?.input === get(id)) outstanding.input = undefined
    notice = ""
    noticeReceipt = undefined
    update()
  }
}
for (const [id, reply] of [
  ["allow", "once"],
  ["deny", "reject"],
]) {
  get(id).onclick = () => act({ kind: "permission", target: view?.snapshot.permission?.id, reply })
}
get("stop").onclick = () => act({ kind: "stop" })
get("leave").onclick = () => {
  if (!active || !window.confirm(label("leave"))) return
  if (socket.readyState !== WebSocket.OPEN) return
  end(true)
}
document.addEventListener("visibilitychange", () => {
  if (document.hidden || !active || !expires) return
  // The browser paused this page. A socket that heard nothing meanwhile is usually dead already.
  if (!socket || socket.readyState === WebSocket.CLOSED || Date.now() - lastSeen > 10_000) reconnect()
})
// The back-forward cache must not keep the conversation. The stored credential brings it back.
window.addEventListener("pagehide", () => {
  if (!active) return
  if (!expires) return end()
  clearTimeout(retry)
  const old = socket
  socket = undefined
  fresh = false
  channel?.close()
  old?.close()
  clearView()
  if (outstanding) outstanding = { sequence: outstanding.sequence }
  get("text").value = get("answer").value = ""
})
window.addEventListener("pageshow", (event) => {
  if (event.persisted && active && !socket) reconnect()
})
const watchdog = setInterval(() => {
  if (!active || !socket) return
  if (expires && Date.now() >= expires) return end()
  if (view && Date.now() - lastSeen > 45_000) {
    clearView()
    update()
  }
  if (socket.readyState <= WebSocket.OPEN && Date.now() - Math.max(lastSeen, connectedAt) > 15_000) {
    if (expires) reconnect()
    else end()
  }
}, 3000)
translate()
connect()
