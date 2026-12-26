import { createRelay } from "../server/lib/remote-control/relay.js"
import { relayOrigin } from "../server/lib/remote-control/grant.js"

const origin = relayOrigin(process.env.AX_CODE_DESKTOP_REMOTE_RELAY)
if (!origin) throw new Error("Set AX_CODE_DESKTOP_REMOTE_RELAY to the dedicated HTTPS origin")
const port = Number(process.env.AX_CODE_RELAY_PORT || 8789)
createRelay(origin).listen(port, "127.0.0.1", () => console.log("Relay listening on loopback port", port))
