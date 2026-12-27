"use strict"

// A phone share is run by the renderer that started it. Chromium slows a hidden window's timers to one
// run a minute, and an idle computer goes to sleep; either would leave the phone without an answer.
function createRemoteControlPresence({ powerSaveBlocker, getWindows }) {
  let blocker

  const throttle = (window, allowed) => {
    if (!window.isDestroyed()) window.webContents.setBackgroundThrottling(allowed)
  }

  return {
    setActive(active) {
      if (active === (blocker !== undefined)) return
      if (active) {
        blocker = powerSaveBlocker.start("prevent-app-suspension")
      } else {
        powerSaveBlocker.stop(blocker)
        blocker = undefined
      }
      for (const window of getWindows()) throttle(window, !active)
    },
    applyTo(window) {
      if (blocker !== undefined) throttle(window, false)
    },
  }
}

module.exports = { createRemoteControlPresence }
