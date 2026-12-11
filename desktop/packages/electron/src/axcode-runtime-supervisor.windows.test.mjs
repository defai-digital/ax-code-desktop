import { spawnSync } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import os from "node:os"
import path from "node:path"
import { expect, test } from "vitest"

const { resolveSpawnInvocation } = createRequire(import.meta.url)("./axcode-runtime-supervisor.js")

test.skipIf(process.platform !== "win32")("runs a real batch launcher under a literal percent/ampersand path", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "ax-launch-%OS% & !-"))
  try {
    const binary = path.join(root, "ax-code.cmd")
    writeFileSync(binary, "@echo off\r\necho launcher-ok\r\n")
    const oldResult = spawnSync(
      process.env.ComSpec || "cmd.exe",
      ["/d", "/s", "/c", `""${binary}" --version"`],
      {
        env: { ...process.env, OS: "AX_MISSING_EXPANDED_DIRECTORY" },
        windowsVerbatimArguments: true,
        encoding: "utf8",
        windowsHide: true,
      },
    )
    expect(oldResult.status).not.toBe(0)
    const invocation = resolveSpawnInvocation(binary, ["--version"], "win32", process.env)
    const result = spawnSync(invocation.command, invocation.args, {
      env: invocation.env,
      windowsVerbatimArguments: true,
      encoding: "utf8",
      windowsHide: true,
    })
    expect(result.status, result.stderr).toBe(0)
    expect(result.stdout.trim()).toBe("launcher-ok")
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
