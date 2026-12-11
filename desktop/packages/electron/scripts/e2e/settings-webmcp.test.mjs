import { expect, test, vi } from "vitest"
import { SettingsWebMcpAudit } from "./settings-webmcp.mjs"

function createAudit() {
  const audit = new SettingsWebMcpAudit({ on: vi.fn() })
  let currentOffset
  audit.read = vi.fn(async (offset = 0) => {
    currentOffset = offset
    return {
      controls: [{ name: "Open project", role: "button", ref: `snapshot:${offset}` }],
      nextOffset: offset === 0 ? 100 : null,
    }
  })
  audit.client.call = vi.fn(async (_tool, { ref }) => {
    if (ref !== `snapshot:${currentOffset}`) throw new Error("Stale control ref")
  })
  return audit
}

test("find counts matching controls across snapshot pages", async () => {
  const audit = createAudit()
  await expect(audit.find("Open project", { role: "button", index: 1 })).resolves.toMatchObject({ ref: "snapshot:100" })
})

test("clicking by predicate uses the live ref and does not read later pages", async () => {
  const audit = createAudit()
  await audit.click((control) => control.name.startsWith("Open "), { role: "button" })
  expect(audit.read).toHaveBeenCalledTimes(1)
  expect(audit.client.call).toHaveBeenCalledWith("ax_desktop_click", { ref: "snapshot:0" })
})

test("restoring a checkbox checks its own state when other controls change", async () => {
  const audit = new SettingsWebMcpAudit({ on: vi.fn() })
  let checked = false
  let clicks = 0
  audit.read = vi.fn(async () => ({
    controls: [
      { name: "Show reasoning traces", role: "checkbox", checked: String(checked), ref: "target" },
      { name: "Unrelated preference", role: "checkbox", checked: String(clicks > 0), ref: "other" },
    ],
    nextOffset: null,
  }))
  audit.client.call = vi.fn(async (_tool, { ref }) => {
    expect(ref).toBe("target")
    clicks += 1
    checked = !checked
  })

  await audit.exerciseToggle("Show reasoning traces")
  expect(clicks).toBe(2)
  expect(checked).toBe(false)
})
