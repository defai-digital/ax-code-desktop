import { createServer } from "node:http"
import { readFileSync } from "node:fs"
import { WebSocket, WebSocketServer } from "ws"

// A dedicated process behind the operator's HTTPS origin. Never mount this on Desktop.
export function createRelay(origin) {
  const rooms = new Map()
  const assets = new Map()
  for (const name of ["index.html", "phone.js", "channel.js", "phone.css"]) {
    assets.set(name === "index.html" ? "/" : "/" + name, readFileSync(new URL("./phone/" + name, import.meta.url)))
  }
  const server = createServer((req, res) => {
    if (req.method !== "GET" || !assets.has(req.url)) return res.writeHead(404).end()
    const type = req.url === "/" ? "text/html" : req.url === "/phone.css" ? "text/css" : "text/javascript"
    res.writeHead(200, {
      "Content-Type": type + "; charset=utf-8",
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy":
        "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    })
    res.end(assets.get(req.url))
  })
  const wss = new WebSocketServer({ noServer: true, maxPayload: 131072, perMessageDeflate: false })
  server.on("upgrade", (req, socket, head) => {
    const match = /^\/(host|phone)\/([A-Za-z0-9_-]{43})$/.exec(req.url)
    if (!match) return socket.destroy()
    const [, role, id] = match
    const host = role === "host"
    const room = rooms.get(id)
    if (host ? req.headers.origin || room || rooms.size >= 256 : req.headers.origin !== origin || !room || room.phone) {
      return socket.destroy()
    }

    wss.handleUpgrade(req, socket, head, (peer) => {
      const pair = room ?? { host: peer }
      if (host) rooms.set(id, pair)
      else {
        pair.phone = peer
        pair.host.send("join")
      }
      peer.on("error", () => peer.terminate())
      peer.on("close", () => {
        if (host) {
          rooms.delete(id)
          pair.phone?.close(4001, "Grant ended")
        } else if (pair.phone === peer) {
          pair.phone = null
          if (pair.host.readyState === WebSocket.OPEN) pair.host.send("leave")
        }
      })
      peer.on("message", (frame, binary) => {
        const target = host ? pair.phone : pair.host
        // An in-flight desktop update can arrive after the phone has already gone away.
        if (host && target?.readyState !== WebSocket.OPEN) return
        if (
          !target ||
          target.readyState !== WebSocket.OPEN ||
          target.bufferedAmount > 262144 ||
          (!binary && (frame.length !== 43 || !/^[A-Za-z0-9_-]+$/.test(frame.toString())))
        ) {
          return peer.terminate()
        }
        target.send(frame, { binary })
      })
    })
  })
  const timer = setInterval(() => {
    for (const peer of wss.clients) {
      if (peer.awaitingPong) peer.terminate()
      else {
        peer.awaitingPong = true
        peer.once("pong", () => {
          peer.awaitingPong = false
        })
        peer.ping()
      }
    }
  }, 20000)
  timer.unref()
  server.on("close", () => clearInterval(timer))
  return server
}
