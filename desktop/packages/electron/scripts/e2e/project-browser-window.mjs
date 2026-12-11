import { waitForCondition } from "./cdp.mjs"

// A fully covered macOS window reports a hidden document even when CDP can
// focus it. Keep the isolated test window visible for single-window checks.
// Release it before testing the second window's real ownership and focus.
export async function setProjectBrowserWindowPinned(session, pinned) {
  if (process.platform !== "darwin") return
  await session.evaluate(`window.__AX_CODE_DESKTOP__.invoke("desktop_set_window_pinned", { pinned: ${pinned} })`)
  if (!pinned) return
  await session.evaluate('window.__AX_CODE_DESKTOP__.invoke("desktop_focus_main_window", {})')
  await session.send("Page.bringToFront")
  await waitForCondition(() => session.evaluate('document.visibilityState === "visible"'), {
    timeoutMs: 10_000,
    label: "visible Project Browser test window",
  })
}
