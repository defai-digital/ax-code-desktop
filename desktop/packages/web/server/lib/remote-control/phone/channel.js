// Adapted from AkiTTY packages/akitty-web/remote/secure-channel.ts (MIT, see NOTICE).
// Both endpoints share the same implementation. Each connection gets two fresh nonces,
// separate directional keys and ordered counters. The tunnel URL carries the routing ID in its WebSocket path.
const utf8 = new TextEncoder()
export const randomSecret = () =>
  btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "")

function decode(value) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/.test(value)) throw new Error("Invalid key")
  return Uint8Array.from(atob(value.replaceAll("-", "+").replaceAll("_", "/") + "="), (c) => c.charCodeAt(0))
}

async function direction(source, salt, purpose, usage) {
  const info = utf8.encode("ax-code-companion v1 " + purpose)
  const key = await crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt, info },
    source,
    { name: "AES-GCM", length: 256 },
    false,
    [usage],
  )
  let counter = 0n
  return (data) => {
    if (counter >= 1n << 64n) throw new Error("Counter exhausted")
    const iv = new Uint8Array(12)
    new DataView(iv.buffer).setBigUint64(4, counter++)
    return crypto.subtle[usage]({ name: "AES-GCM", iv }, key, data)
  }
}

export function createChannel(secret, host, { write, ready, message, error }) {
  const nonce = randomSecret()
  let encrypt
  let decrypt
  let incoming = Promise.resolve()
  let outgoing = Promise.resolve()
  let pending = 0
  let closed = false

  function fail() {
    if (closed) return
    closed = true
    error()
  }

  function schedule(queue, run) {
    if (++pending > 32) fail()
    return queue
      .then(async () => {
        if (!closed) await run()
        pending--
      })
      .catch(fail)
  }

  return {
    open() {
      if (!host) write(nonce)
    },
    close() {
      closed = true
    },
    send(value) {
      outgoing = schedule(outgoing, async () => {
        const frame = await encrypt(utf8.encode(JSON.stringify(value)))
        if (!closed) write(frame)
      })
    },
    receive(frame) {
      incoming = schedule(incoming, async () => {
        if (!decrypt) {
          const salt = new Uint8Array(64)
          salt.set(decode(host ? frame : nonce))
          salt.set(decode(host ? nonce : frame), 32)
          const source = await crypto.subtle.importKey("raw", decode(secret), "HKDF", false, ["deriveKey"])
          const send = host ? "desktop" : "phone"
          const receive = host ? "phone" : "desktop"
          ;[encrypt, decrypt] = await Promise.all([
            direction(source, salt, send, "encrypt"),
            direction(source, salt, receive, "decrypt"),
          ])
          if (closed) return
          if (host) write(nonce)
          ready()
          return
        }
        if (!(frame instanceof ArrayBuffer)) throw new Error("Expected encrypted data")
        const value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(await decrypt(frame)))
        if (!closed) message(value)
      })
    },
  }
}
