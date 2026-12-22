import React, { act } from "react"
import { afterEach, beforeEach, expect, test, vi } from "vitest"

vi.mock("@/hooks/useRuntimeAPIs", () => ({ useRuntimeAPIs: () => ({ editor: undefined }) }))
vi.mock("@/hooks/useEffectiveDirectory", () => ({ useEffectiveDirectory: () => "/repo" }))

import { cleanup, render } from "@/test/dom"
import { SimpleMarkdownRenderer } from "./MarkdownRendererImpl-impl"

afterEach(cleanup)

beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({ matches: false }))
})

test("a link its owner resolves is opened by the owner; other relative links stay inert", async () => {
  const open = vi.fn()
  const resolve = (href: string) => (href === "../guide.md" ? open : null)
  const { container } = render(
    <SimpleMarkdownRenderer
      content={"[Guide](../guide.md) [Other](other.md) [Site](https://example.com/)"}
      enableFileReferences={false}
      resolveInternalLink={resolve}
    />,
  )
  await act(async () => {
    await new Promise((done) => setTimeout(done, 50))
  })
  const [guide, other, site] = Array.from(container.querySelectorAll("a"))
  const click = new MouseEvent("click", { bubbles: true, cancelable: true })
  act(() => void guide.dispatchEvent(click))
  expect(open).toHaveBeenCalledOnce()
  expect(click.defaultPrevented).toBe(true)
  // A middle click would otherwise open a window for the placeholder address.
  const middle = new MouseEvent("auxclick", { bubbles: true, cancelable: true, button: 1 })
  act(() => void guide.dispatchEvent(middle))
  expect(middle.defaultPrevented).toBe(true)
  expect(open).toHaveBeenCalledOnce()
  expect(other.getAttribute("href")).toBeNull()
  expect(site.getAttribute("href")).toBe("https://example.com/")
})
