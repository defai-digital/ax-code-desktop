import { execFileSync } from "node:child_process"
import { appendFileSync, realpathSync } from "node:fs"
import { fileURLToPath } from "node:url"

export const FULL_SCOPE = { verify: true, build: true, native: true, native_runtime: true, packaged: true }

// These files are also run by the Windows native job. Their test fixtures do
// not need a renderer build, native Electron smoke, or macOS package.
const WINDOWS_TESTS = new Set([
  "script/desktop-windows-bootstrap.test.mjs",
  "script/windows-minisign-acl.test.mjs",
  "desktop/packages/electron/src/axcode-runtime-supervisor.windows.test.mjs",
  "desktop/packages/electron/src/wiki-viewer.test.mjs",
  "desktop/packages/electron/scripts/verify-packaged-electron.test.mjs",
])

function isDocumentation(file) {
  // Markdown inside application source/assets can be bundled product content.
  if (/^desktop\/packages\/(ui|web|electron)\/(src|public|resources)\//.test(file)) return false
  if (file.startsWith("desktop/packages/electron/scripts/e2e/")) return false
  return /\.(md|mdx)$/.test(file) || [".gitignore", "LICENSE", "NOTICE"].includes(file)
}

function isUnitTest(file) {
  if (/\.(test|spec)\.[cm]?[jt]sx?$/.test(file)) return true
  // E2E data and executable journeys are inputs to the desktop harness.
  return !file.startsWith("desktop/packages/electron/scripts/e2e/") && /\/(?:__tests__|tests?)\//.test(file)
}

function isRenderer(file) {
  return (
    /^(desktop\/packages\/ui\/src\/|desktop\/packages\/web\/(src|public)\/)/.test(file) ||
    /^desktop\/packages\/web\/[^/]+\.html$/.test(file)
  )
}

export function classifyChanges(files) {
  const code = files.filter((file) => !isDocumentation(file))
  const application = code.filter((file) => !isUnitTest(file))
  const nativeRuntime = application.some((file) => !isRenderer(file))
  return {
    verify: code.length > 0,
    build: application.length > 0,
    native: nativeRuntime || code.some((file) => WINDOWS_TESTS.has(file)),
    native_runtime: nativeRuntime,
    packaged: application.length > 0,
  }
}

export function resolveScope({ event, base, head, cwd = process.cwd(), git = execFileSync }) {
  // Unknown events, missing history, and initial pushes must run all checks.
  if (!["push", "pull_request"].includes(event)) return { ...FULL_SCOPE }
  if (![base, head].every((sha) => /^[a-f0-9]{40}$/.test(sha ?? "") && !/^0+$/.test(sha))) {
    return { ...FULL_SCOPE }
  }
  const run = (args) => git("git", args, { cwd, encoding: "utf8", timeout: 60_000, stdio: ["ignore", "pipe", "pipe"] })
  try {
    try {
      run(["cat-file", "-e", `${base}^{commit}`])
    } catch {
      run(["fetch", "--no-tags", "--depth=1", "origin", base])
    }
    // Include both names of a rename so moving native code to a renderer path
    // cannot suppress the native matrix. NUL separators preserve odd filenames.
    const files = run(["diff", "--no-renames", "--name-only", "-z", base, head, "--"]).split("\0").filter(Boolean)
    return classifyChanges(files)
  } catch {
    console.warn("Could not determine changed files; running the complete CI suite.")
    return { ...FULL_SCOPE }
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  const scope = resolveScope({ event: process.env.CI_EVENT, base: process.env.CI_BASE, head: process.env.GITHUB_SHA })
  const outputs =
    Object.entries(scope)
      .map(([name, enabled]) => `${name}=${enabled}`)
      .join("\n") + "\n"
  appendFileSync(process.env.GITHUB_OUTPUT, outputs)
  console.log(outputs.trim())
}
