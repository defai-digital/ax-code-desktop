import express from "express"
import { createGrant, relayOrigin } from "./grant.js"

export function registerRemoteControl(app, value) {
  const origin = relayOrigin(value)
  let active
  app.post("/api/system/remote-control", express.json({ limit: "128kb" }), (req, res) => {
    res.set("Cache-Control", "no-store")
    if (req.body?.action === "config") return res.json({ origin })
    if (!origin || !req.is("application/json")) return res.sendStatus(403)
    const body = req.body
    if (body?.action === "start") {
      if (active?.alive()) return res.sendStatus(409)
      active = createGrant(origin)
      return res.json({ owner: active.owner, state: "connecting" })
    }
    if (!active || body?.owner !== active.owner) return res.sendStatus(403)
    const response = active.exchange(body)
    if (response.state === "ended") active = undefined
    return res.json(response)
  })
}
