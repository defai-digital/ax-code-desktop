import { spawn, execFile } from "node:child_process"
import { createHash } from "node:crypto"
import { get } from "node:https"
import { isIPv4 } from "node:net"
import { rmSync } from "fs"
import { mkdir, mkdtemp, readFile, rename, rm, writeFile, chmod } from "fs/promises"
import os from "os"
import path from "path"
import { createInterface } from "node:readline"
import { setTimeout as wait } from "node:timers/promises"
import { promisify } from "node:util"

const run = promisify(execFile)
const VERSION = "2026.12.2"
const releases = {
  "darwin-arm64": {
    asset: "darwin-arm64.tgz",
    size: 20120113,
    digest: "9a01239dc2fbdb1af4b7ea7230db612069ae2e6a2ca4466ee70e18b04b7156e3",
    binary: "fc141a98e7ea45a691b9c5b72fde614b1e5f17bf4ae3e499084a8da6d6595082",
  },
  "linux-x64": {
    asset: "linux-amd64",
    size: 40733367,
    digest: "758796d8fdea3c095a6899865e50a7a80b99d12d63a6e0e881ac14dcb1da51c2",
  },
  "linux-arm64": {
    asset: "linux-arm64",
    size: 38129246,
    digest: "4dcab96c353485a9b7f3919c2762f2875560553469460c821a696b6f16e2d947",
  },
  "win32-x64": {
    asset: "windows-amd64.exe",
    size: 56006800,
    digest: "6957105acaf646bd45a85f651057bde93738a7124dc41d6324f8abfe530a7264",
  },
}

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex")
}

async function install(dataDir, signal) {
  const target = process.platform + "-" + process.arch
  const release = releases[target]
  if (!release) throw new Error("Unsupported tunnel platform")
  const directory = path.join(dataDir, "cloudflared", VERSION, target)
  const name = process.platform === "win32" ? "cloudflared.exe" : "cloudflared"
  const executable = path.join(directory, name)
  const digest = release.binary ?? release.digest
  await mkdir(directory, { recursive: true, mode: 0o700 })
  try {
    if (sha256(await readFile(executable, { signal })) === digest) return executable
  } catch (error) {
    if (error.code !== "ENOENT") throw error
  }

  const temporary = await mkdtemp(path.join(directory, "install-"))
  try {
    const url =
      "https://github.com/cloudflare/cloudflared/releases/download/" + VERSION + "/cloudflared-" + release.asset
    const response = await fetch(url, { signal })
    if (!response.ok || Number(response.headers.get("content-length")) !== release.size) {
      await response.body?.cancel()
      throw new Error("Unexpected cloudflared download")
    }
    const bytes = Buffer.from(await response.arrayBuffer())
    if (sha256(bytes) !== release.digest) throw new Error("Invalid cloudflared checksum")
    const staged = path.join(temporary, name)
    if (release.binary) {
      const archive = path.join(temporary, "cloudflared.tgz")
      await writeFile(archive, bytes)
      await run("/usr/bin/tar", ["-xzf", archive, "-C", temporary, name], { signal })
      if (sha256(await readFile(staged)) !== digest) throw new Error("Invalid cloudflared executable")
    } else {
      await writeFile(staged, bytes)
    }
    signal.throwIfAborted()
    await chmod(staged, 0o700)
    await rename(staged, executable)
    return executable
  } finally {
    await rm(temporary, { recursive: true, force: true })
  }
}

// Only accept an assigned Quick Tunnel hostname and wait for edge registration.
// Never forward process output, which can contain private routing information.
export function registeredOrigin(stream, signal) {
  return new Promise((resolve, reject) => {
    const lines = createInterface({ input: stream })
    let origin
    const abort = () => lines.close()
    lines.on("line", (line) => {
      const match = line.match(/\s(https:\/\/[a-z0-9-]{1,63}\.trycloudflare\.com)(?=\s|$)/)
      if (match) origin = match[1]
      if (origin && line.includes("Registered tunnel connection")) {
        resolve(origin)
        lines.close()
        stream.resume()
      }
    })
    lines.once("close", () => {
      signal.removeEventListener("abort", abort)
      reject(new Error("Tunnel unavailable"))
    })
    signal.addEventListener("abort", abort, { once: true })
    if (signal.aborted) abort()
  })
}

// Never resolve the invitation, only the public hostname assigned by cloudflared.
// Early OS lookups can cache a negative answer long after Cloudflare starts serving the page.
async function publishedAddresses(origin, signal, request) {
  const url = "https://cloudflare-dns.com/dns-query?name=" + new URL(origin).hostname + "&type=A"
  const response = await request(url, {
    headers: { accept: "application/dns-json" },
    redirect: "error",
    signal: AbortSignal.any([signal, AbortSignal.timeout(4000)]),
  })
  if (!response.ok) {
    await response.body?.cancel()
    return []
  }
  const data = await response.json()
  if (data.Status !== 0 || !Array.isArray(data.Answer)) return []
  return data.Answer.filter((record) => record?.type === 1 && isIPv4(record.data))
    .slice(0, 2)
    .map((record) => record.data)
}

const isPhonePage = (html) => html.includes('src="/phone.js"')

// Override DNS for this one request. Node still uses the assigned hostname for Host, SNI
// and certificate verification. Do not follow redirects or reuse the connection.
function probeAddress(origin, address, signal) {
  return new Promise((resolve, reject) => {
    const options = {
      agent: false,
      family: 4,
      lookup: (_host, _options, done) => done(null, address, 4),
      signal: AbortSignal.any([signal, AbortSignal.timeout(4000)]),
    }
    get(origin, options, (res) => {
      res.on("error", reject)
      if (res.statusCode !== 200) {
        res.destroy()
        return resolve(false)
      }
      let html = ""
      res.setEncoding("utf8")
      res.on("data", (chunk) => {
        html += chunk
        if (html.length > 16384) {
          res.destroy()
          resolve(false)
        }
      })
      res.on("end", () => resolve(isPhonePage(html)))
    }).on("error", reject)
  })
}

export async function waitForPhonePage(origin, signal, request = fetch, probe = probeAddress) {
  for (let attempt = 0; !signal.aborted; attempt++) {
    let addresses
    try {
      addresses = await publishedAddresses(origin, signal, request)
    } catch {
      signal.throwIfAborted()
    }
    for (const address of addresses ?? []) {
      signal.throwIfAborted()
      try {
        if (await probe(origin, address, signal)) return
      } catch {
        signal.throwIfAborted()
      }
    }
    // Keep the normal network path available on IPv6-only networks and where DoH is blocked.
    if (!addresses || attempt >= 15) {
      try {
        const response = await request(origin, {
          redirect: "error",
          signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
        })
        if (response.ok && isPhonePage(await response.text())) return
        await response.body?.cancel()
      } catch {
        signal.throwIfAborted()
      }
    }
    await wait(attempt < 15 ? 2000 : 4000, undefined, { signal })
  }
  signal.throwIfAborted()
}

export async function openQuickTunnel(dataDir, port, signal, end, assigned) {
  const binary = await install(dataDir, signal)
  signal.throwIfAborted()
  const home = await mkdtemp(path.join(os.tmpdir(), "ax-phone-"))
  try {
    signal.throwIfAborted()
    const env = { HOME: home, USERPROFILE: home, TMPDIR: home, TEMP: home, TMP: home }
    if (process.platform === "win32") env.SystemRoot = process.env.SystemRoot
    const child = spawn(
      binary,
      ["tunnel", "--no-autoupdate", "--grace-period", "1s", "--url", "http://127.0.0.1:" + port],
      { env, cwd: home, windowsHide: true, stdio: ["ignore", "ignore", "pipe"] },
    )
    const stop = () => child.kill("SIGKILL")
    signal.addEventListener("abort", stop, { once: true })
    const cleanup = () => {
      stop()
      rmSync(home, { recursive: true, force: true })
    }
    process.once("exit", cleanup)
    child.once("error", end)
    child.once("close", () => {
      process.off("exit", cleanup)
      signal.removeEventListener("abort", stop)
      end()
      void rm(home, { recursive: true, force: true }).catch(() =>
        console.warn("Cannot remove temporary tunnel directory"),
      )
    })
    const origin = await registeredOrigin(child.stderr, signal)
    assigned(origin)
    await waitForPhonePage(origin, signal)
    return origin
  } catch (error) {
    end()
    await rm(home, { recursive: true, force: true })
    throw error
  }
}
