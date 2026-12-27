import express from "express"
import { createGrant } from "./grant.js"

export function registerRemoteControl(app, openTunnel, onActiveChange = () => {}) {
  let active
  app.post("/api/system/remote-control", express.json({ limit: "128kb" }), (req, res) => {
    res.set("Cache-Control", "no-store")
    if (!req.is("application/json")) return res.status(415).json({ error: "Expected JSON" })
    const body = req.body
    if (body?.action === "start") {
      if (active?.alive()) return res.status(409).json({ error: "Already sharing" })
      onActiveChange(true)
      active = createGrant(openTunnel, { labels: body.labels, onEnd: () => onActiveChange(false) })
      return res.json({ owner: active.owner, state: "connecting" })
    }
    if (!active || body?.owner !== active.owner) return res.status(403).json({ error: "Forbidden" })
    const response = active.exchange(body)
    if (response.state === "ended") active = undefined
    return res.json(response)
  })
  return () => active?.end()
}
