import React from "react"
import { afterEach, beforeEach, expect, test, vi } from "vitest"

vi.mock("@/lib/i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }))
vi.mock("@/components/ui/dropdown-menu", () => {
  const Pass = ({ children }: { children: React.ReactNode }) => <>{children}</>
  return {
    DropdownMenu: Pass,
    DropdownMenuTrigger: Pass,
    DropdownMenuContent: Pass,
    DropdownMenuLabel: Pass,
    DropdownMenuSeparator: () => <hr />,
    DropdownMenuRadioGroup: ({
      children,
      onValueChange,
    }: {
      children: React.ReactNode
      onValueChange: (value: string) => void
    }) => (
      <div
        onClick={(event) => {
          const item = (event.target as HTMLElement).closest<HTMLElement>("[data-execution-mode]")
          if (item) onValueChange(item.dataset.executionMode!)
        }}
      >
        {children}
      </div>
    ),
    DropdownMenuRadioItem: ({ children, ...rest }: { children: React.ReactNode; value: string }) => (
      <button role="menuitemradio" {...rest}>
        {children}
      </button>
    ),
    DropdownMenuItem: ({ children, onSelect, ...rest }: { children: React.ReactNode; onSelect: () => void }) => (
      <button role="menuitem" onClick={onSelect} {...rest}>
        {children}
      </button>
    ),
    DropdownMenuCheckboxItem: ({
      children,
      checked,
      onCheckedChange,
      ...rest
    }: { children: React.ReactNode; checked: boolean; onCheckedChange: (checked: boolean) => void } & Record<
      string,
      unknown
    >) => (
      <button role="menuitemcheckbox" aria-checked={checked} onClick={() => onCheckedChange(!checked)} {...rest}>
        {children}
      </button>
    ),
  }
})

import { useDirectoryStore } from "@/stores/useDirectoryStore"
import { useExecutionModeStore } from "@/stores/useExecutionModeStore"
import { useSandboxStore } from "@/stores/useSandboxStore"
import { cleanup, fireEvent, render } from "@/test/dom"
import { ComposerRunSettings } from "./ComposerRunSettings"

const setSandbox = vi.fn(async () => {})
const setMode = vi.fn(async () => {})
const toggle = vi.fn()

beforeEach(() => {
  vi.clearAllMocks()
  useDirectoryStore.setState({ currentDirectory: "/repo" })
  useExecutionModeStore.setState({ modeByDirectory: { "/repo": "manual" }, loadMode: vi.fn(async () => {}), setMode } as never)
  useSandboxStore.setState({ sandboxByDirectory: {}, loadSandbox: vi.fn(async () => {}), setSandbox } as never)
})
afterEach(cleanup)

const show = (autoAccept: boolean) =>
  render(<ComposerRunSettings iconSizeClass="h-4 w-4" autoAccept={autoAccept} onToggleAutoAccept={toggle} />).container
const marks = (container: HTMLElement) =>
  Array.from(container.querySelectorAll<HTMLElement>("[data-run-mark]")).map((mark) => mark.dataset.runMark)

test("the closed control names all three states and marks a removed safeguard", () => {
  useSandboxStore.setState({ sandboxByDirectory: { "/repo": false } })
  const container = show(true)
  expect(container.querySelector("[data-composer-run-settings]")?.getAttribute("aria-label")).toBe(
    "chat.chatInput.executionMode.title: chat.chatInput.executionMode.manual, chat.chatInput.sandbox.off, chat.chatInput.permissionAutoAccept.on",
  )
  expect(marks(container)).toEqual(["sandbox-off", "auto-accept"])
})

test("an unread sandbox state is not reported as off", () => {
  const container = show(false)
  expect(container.querySelector("[data-composer-run-settings]")?.getAttribute("aria-label")).toContain(
    "chat.chatInput.sandbox.title",
  )
  expect(marks(container)).toEqual([])
  const item = container.querySelector('[data-run-setting="sandbox"]')!
  expect(item.hasAttribute("aria-checked")).toBe(false)
  fireEvent.click(item)
  expect(setSandbox).toHaveBeenCalledWith("/repo", true)
})

test("each setting changes on its own", () => {
  useSandboxStore.setState({ sandboxByDirectory: { "/repo": true } })
  const container = show(false)
  fireEvent.click(container.querySelector('[data-run-setting="sandbox"]')!)
  expect(setSandbox).toHaveBeenCalledWith("/repo", false)
  expect(toggle).not.toHaveBeenCalled()
  fireEvent.click(container.querySelector('[data-run-setting="auto-accept"]')!)
  expect(toggle).toHaveBeenCalledOnce()
  expect(setSandbox).toHaveBeenCalledOnce()
  expect(setMode).not.toHaveBeenCalled()
  fireEvent.click(container.querySelector('[data-execution-mode="long-run"]')!)
  expect(setMode).toHaveBeenCalledWith("/repo", "long-run")
  expect(toggle).toHaveBeenCalledOnce()
  expect(setSandbox).toHaveBeenCalledOnce()
})
