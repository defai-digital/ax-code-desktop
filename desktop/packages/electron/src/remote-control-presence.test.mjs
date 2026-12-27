import { expect, test, vi } from "vitest"
import { createRequire } from "node:module"

const require = createRequire(import.meta.url)
const { createRemoteControlPresence } = require("./remote-control-presence.js")

const createWindow = (destroyed = false) => ({
  isDestroyed: () => destroyed,
  webContents: { setBackgroundThrottling: vi.fn() },
})

test("keeps the computer and hidden windows running only while a phone share is active", () => {
  const powerSaveBlocker = { start: vi.fn(() => 0), stop: vi.fn() }
  const open = createWindow()
  const destroyed = createWindow(true)
  const presence = createRemoteControlPresence({ powerSaveBlocker, getWindows: () => [open, destroyed] })

  presence.setActive(false)
  expect(powerSaveBlocker.stop).not.toHaveBeenCalled()

  presence.setActive(true)
  presence.setActive(true)
  expect(powerSaveBlocker.start.mock.calls).toEqual([["prevent-app-suspension"]])
  expect(open.webContents.setBackgroundThrottling.mock.calls).toEqual([[false]])
  expect(destroyed.webContents.setBackgroundThrottling).not.toHaveBeenCalled()

  const later = createWindow()
  presence.applyTo(later)
  expect(later.webContents.setBackgroundThrottling).toHaveBeenCalledWith(false)

  presence.setActive(false)
  expect(powerSaveBlocker.stop.mock.calls).toEqual([[0]])
  expect(open.webContents.setBackgroundThrottling).toHaveBeenLastCalledWith(true)

  const afterwards = createWindow()
  presence.applyTo(afterwards)
  expect(afterwards.webContents.setBackgroundThrottling).not.toHaveBeenCalled()
})
