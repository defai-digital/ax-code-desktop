import { spawn } from "node:child_process"
import { createHash } from "node:crypto"
import http from "node:http"
import { createRequire } from "node:module"
import { once } from "node:events"
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import vm from "node:vm"
import { describe, expect, it } from "vitest"

const webRequire = createRequire(new URL("../desktop/packages/web/package.json", import.meta.url))
const proxyRequire = createRequire(webRequire.resolve("http-proxy-middleware"))
const httpProxyRequire = createRequire(proxyRequire.resolve("http-proxy"))
const redirects = httpProxyRequire("follow-redirects")
const electronRequire = createRequire(new URL("../desktop/packages/electron/package.json", import.meta.url))
const builderRequire = createRequire(electronRequire.resolve("electron-builder"))
const appBuilderRequire = createRequire(builderRequire.resolve("app-builder-lib"))
const { Minimatch } = appBuilderRequire("minimatch")
const rebuildRequire = createRequire(electronRequire.resolve("@electron/rebuild"))
const nodeGypRequire = createRequire(rebuildRequire.resolve("node-gyp"))

const listen = async (server) => {
  server.listen(0, "127.0.0.1")
  await once(server, "listening")
  return `http://127.0.0.1:${server.address().port}`
}

const close = (server) => new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())))

describe("release dependency security", () => {
  it("removes cross-realm custom credential headers on cross-origin redirects", async () => {
    let received
    const target = http.createServer((request, response) => {
      received = request.headers
      response.end("ok")
    })
    const destination = await listen(target)
    const source = http.createServer((_request, response) => {
      response.writeHead(302, { location: destination })
      response.end()
    })
    try {
      const origin = await listen(source)
      await new Promise((resolve, reject) => {
        const request = redirects.http.get(origin, {
          headers: { "X-API-Key": "synthetic-regression-value", "X-Harmless": "preserved" },
          sensitiveHeaders: vm.runInNewContext('["X-API-Key"]'),
        }, (response) => {
          response.resume()
          response.on("end", resolve)
          response.on("error", reject)
        })
        request.on("error", reject)
      })
      expect(received["x-api-key"]).toBeUndefined()
      expect(received["x-harmless"]).toBe("preserved")
    } finally {
      await close(source)
      await close(target)
    }
  })

  it("bounds glob preprocessing amplification with the configured expansion limit", () => {
    // minimatch 11.0.8 and later refuse a pattern that passes the limit; earlier patched releases truncated it.
    expect(
      () => new Minimatch("**/../a/b/".repeat(6) + "file", { optimizationLevel: 2, braceExpandMax: 8 }),
    ).toThrow(RangeError)
    const withinLimit = new Minimatch("**/../a/b/".repeat(2) + "file", { optimizationLevel: 2, braceExpandMax: 8 })
    expect(withinLimit.globParts.length).toBeLessThanOrEqual(8)
    expect(new Minimatch("**/*.ts").match("src/main.ts")).toBe(true)
    expect(new Minimatch("**/*.ts").match("src/main.js")).toBe(false)
  })

  it("preserves callable legacy minimatch consumers used by ASAR packaging", () => {
    const asarRequire = createRequire(electronRequire.resolve("@electron/asar"))
    const minimatch = asarRequire("minimatch")
    expect(minimatch("dist/main.js", "**/*.js")).toBe(true)
    expect(minimatch("dist/main.ts", "**/*.js")).toBe(false)
  })

  it("downloads and unpacks native build headers with a clean cache", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "desktop-node-gyp-"))
    const tar = nodeGypRequire("tar")
    const version = "26.0.0"
    const name = `node-v${version}`
    let server
    try {
      const include = path.join(root, "source", name, "include", "node")
      await mkdir(include, { recursive: true })
      await writeFile(path.join(include, "node.h"), "// synthetic header\n")
      const archive = path.join(root, "headers.tar.gz")
      await tar.create({ file: archive, gzip: true, cwd: path.join(root, "source") }, [name])
      const body = await readFile(archive)
      const checksum = createHash("sha256").update(body).digest("hex")
      server = http.createServer((request, response) => {
        if (request.url.endsWith(`${name}-headers.tar.gz`)) return response.end(body)
        if (request.url.endsWith("SHASUMS256.txt")) return response.end(`${checksum}  ${name}-headers.tar.gz\n`)
        response.writeHead(404).end()
      })
      const origin = await listen(server)
      const devDir = path.join(root, "cache")
      const child = spawn(
        process.execPath,
        [
          rebuildRequire.resolve("node-gyp/bin/node-gyp.js"),
          "install",
          `--target=${version}`,
          `--devdir=${devDir}`,
          `--dist-url=${origin}`,
        ],
        { cwd: root, stdio: ["ignore", "pipe", "pipe"] },
      )
      let output = ""
      child.stdout.on("data", (chunk) => (output += chunk))
      child.stderr.on("data", (chunk) => (output += chunk))
      const [code] = await once(child, "close")
      expect(code, output).toBe(0)
      expect(await readFile(path.join(devDir, version, "include", "node", "node.h"), "utf8")).toContain("synthetic")
    } finally {
      if (server) await close(server)
      await rm(root, { recursive: true, force: true })
    }
  })
})
