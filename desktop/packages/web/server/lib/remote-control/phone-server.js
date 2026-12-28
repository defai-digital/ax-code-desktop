import { createServer } from "node:http"
import { readFileSync } from "node:fs"
import { WebSocketServer } from "ws"

// This listener has no routes to the Desktop server, host API or runtime.
export function createPhoneServer(room, getOrigin, join) {
  const assets = new Map()
  for (const name of ["index.html", "phone.js", "channel.js", "phone.css"]) {
    assets.set(name === "index.html" ? "/" : "/" + name, readFileSync(new URL("./phone/" + name, import.meta.url)))
  }
  const server = createServer((req, res) => {
    const origin = getOrigin()
    if (req.method !== "GET" || !assets.has(req.url) || "https://" + req.headers.host !== origin) {
      return res.writeHead(404).end()
    }
    const type = req.url === "/" ? "text/html" : req.url === "/phone.css" ? "text/css" : "text/javascript"
    res.writeHead(200, {
      "Content-Type": type + "; charset=utf-8",
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
      // Some browsers do not include WebSocket upgrades in connect-src 'self'.
      "Content-Security-Policy":
        "default-src 'none'; script-src 'self'; style-src 'self'; connect-src " +
        origin.replace(/^https:/, "wss:") +
        "; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    })
    res.end(assets.get(req.url))
  })
  const wss = new WebSocketServer({ noServer: true, maxPayload: 32768, perMessageDeflate: false })
  server.on("upgrade", (req, socket, head) => {
    const origin = getOrigin()
    if (
      !origin ||
      "https://" + req.headers.host !== origin ||
      req.headers.origin !== origin ||
      req.url !== "/phone/" + room ||
      wss.clients.size
    )
      return socket.destroy()
    wss.handleUpgrade(req, socket, head, (peer) => {
      peer.on("error", () => peer.terminate())
      join(peer)
    })
  })
  return server
}
