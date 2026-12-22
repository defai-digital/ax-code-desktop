import React, { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"

vi.mock("@/lib/i18n", () => ({
  useI18n: () => ({
    t: (key: string, params?: Record<string, unknown>) => (params ? `${key} ${Object.values(params).join(" ")}` : key),
  }),
}))
// Menu items are rendered inline: what is tested is what they do.
vi.mock("@/components/ui/dropdown-menu", () => ({
  DropdownMenu: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DropdownMenuTrigger: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  DropdownMenuContent: ({ children }: { children: React.ReactNode }) => <div role="menu">{children}</div>,
  DropdownMenuSeparator: () => <hr />,
  DropdownMenuItem: ({
    children,
    onSelect,
    ...rest
  }: { children: React.ReactNode; onSelect?: () => void } & Record<string, unknown>) => (
    <button type="button" role="menuitem" onClick={() => onSelect?.()} {...rest}>
      {children}
    </button>
  ),
}))

import { useSessionVisitTracking, useSupervisionShortcuts } from "@/hooks/useSupervisionShortcuts"
import type { SupervisionRow } from "@/lib/supervision/rows"
import type { SupervisionState } from "@/lib/supervision/sessionState"
import { useSupervisionStore } from "@/stores/useSupervisionStore"
import { useUIStore } from "@/stores/useUIStore"
import { useSessionUIStore } from "@/sync/session-ui-store"
import { SessionTabs } from "./SessionTabs"

const row = (sessionId: string, state: SupervisionState = "idle", projectLabel = "App") =>
  ({
    sessionId,
    title: `Session ${sessionId}`,
    state,
    treeSessionIds: [sessionId],
    projectId: null,
    projectLabel,
    directory: `/repo/${sessionId}`,
    updatedAt: 0,
  }) as SupervisionRow

function Host({ openTabs = true }: { openTabs?: boolean }) {
  useSupervisionShortcuts()
  useSessionVisitTracking({ openTabs })
  return (
    <>
      <textarea />
      <SessionTabs />
    </>
  )
}

let container: HTMLDivElement
let root: Root
const setCurrentSession = vi.fn((sessionId: string | null) => useSessionUIStore.setState({ currentSessionId: sessionId }))

/** Tabs live in the record every window shares, so the fixture goes through the store's own actions. */
const giveTabs = (...sessionIds: string[]) => {
  const { closeTabs, openTab, openTabIds } = useSupervisionStore.getState()
  closeTabs(openTabIds)
  sessionIds.forEach(openTab)
}

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  setCurrentSession.mockClear()
  useUIStore.setState({ isMobile: false, activeMainTab: "chat", mainTabGuard: null })
  useSessionUIStore.setState({ currentSessionId: "a", setCurrentSession } as never)
  useSupervisionStore.setState({
    recentSessionIds: [],
    rows: [row("c", "running"), row("b", "permission", "Other"), row("a")],
    missionControlOpen: false,
    compareRunGroupKey: null,
  })
  giveTabs("a", "b", "c")
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

const render = (props: { openTabs?: boolean } = {}) => act(() => root.render(<Host {...props} />))
const strip = () => Array.from(container.querySelectorAll<HTMLElement>("[data-session-tab]"))
const ids = () => strip().map((tab) => tab.dataset.sessionTab)
const opener = (id: string) =>
  container.querySelector<HTMLButtonElement>(`[data-session-tab="${id}"] [data-session-tab-open]`)!
const closer = (id: string) =>
  container.querySelector<HTMLButtonElement>(`[data-session-tab="${id}"] button:not([data-session-tab-open])`)!
const press = (target: Element, init: KeyboardEventInit) =>
  act(() => void target.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init })))

describe("session tabs", () => {
  test("keeps the opening order while urgency changes, and names project and state", () => {
    render()
    expect(ids()).toEqual(["a", "b", "c"])
    expect(opener("a").getAttribute("aria-current")).toBe("page")
    expect(opener("b").getAttribute("aria-label")).toBe("Session b · Other · supervision.state.permission")
    act(() => useSupervisionStore.setState({ rows: [row("a", "error"), row("b"), row("c")] }))
    expect(ids()).toEqual(["a", "b", "c"])
    expect(opener("a").dataset.sessionState).toBe("error")
  })

  test("opens the session in its own directory and leaves the board", () => {
    act(() => useSupervisionStore.setState({ missionControlOpen: true }))
    render()
    expect(container.querySelector('[data-session-tab-open][aria-current="page"]')).toBeNull()
    act(() => opener("b").click())
    expect(setCurrentSession).toHaveBeenCalledWith("b", "/repo/b")
    expect(useSupervisionStore.getState().missionControlOpen).toBe(false)
  })

  test("closing the session on screen moves to its neighbour and does not reopen the tab", () => {
    render()
    act(() => closer("a").click())
    expect(useSessionUIStore.getState().currentSessionId).toBe("b")
    expect(ids()).toEqual(["b", "c"])
  })

  test("closing another tab leaves the session on screen alone", () => {
    render()
    act(() => closer("c").click())
    expect(ids()).toEqual(["a", "b"])
    expect(setCurrentSession).not.toHaveBeenCalled()
  })

  test("closes the others from the menu, then hides a strip of one", () => {
    render()
    act(() => container.querySelector<HTMLButtonElement>("[data-close-other-tabs]")!.click())
    expect(useSupervisionStore.getState().openTabIds).toEqual(["a"])
    expect(container.querySelector("[data-session-tabs]")).toBeNull()
  })

  test("a newly visited session gets a tab at the end, but not from a window without the strip", () => {
    giveTabs("b", "c")
    render({ openTabs: false })
    expect(ids()).toEqual(["b", "c"])
    render({ openTabs: true })
    expect(ids()).toEqual(["b", "c", "a"])
  })

  test("arrow keys move focus only; Delete closes", () => {
    render()
    opener("a").focus()
    press(opener("a"), { key: "ArrowRight" })
    expect(document.activeElement).toBe(opener("b"))
    expect(setCurrentSession).not.toHaveBeenCalled()
    press(opener("b"), { key: "Delete" })
    expect(ids()).toEqual(["a", "c"])
  })

  test("the number shortcuts work from the composer and ignore a tab that is not there", () => {
    render()
    const composer = container.querySelector("textarea")!
    composer.focus()
    const mac = /mac/i.test(navigator.platform)
    const modifier = mac ? { metaKey: true } : { ctrlKey: true }
    press(composer, { key: "2", code: "Digit2", ...modifier })
    expect(useSessionUIStore.getState().currentSessionId).toBe("b")
    const missing = new KeyboardEvent("keydown", { key: "9", code: "Digit9", bubbles: true, cancelable: true, ...modifier })
    act(() => void composer.dispatchEvent(missing))
    expect(missing.defaultPrevented).toBe(false)
    expect(useSessionUIStore.getState().currentSessionId).toBe("b")
  })
})
