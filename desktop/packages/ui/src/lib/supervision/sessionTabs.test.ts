import { describe, expect, test } from "vitest"

import type { SupervisionRow } from "./rows"
import { addOpenTab, isSessionTabActive, neighbourTab, resolveSessionTabs } from "./sessionTabs"

const row = (sessionId: string, treeSessionIds = [sessionId]) => ({ sessionId, treeSessionIds }) as SupervisionRow

describe("addOpenTab", () => {
  test("an open session keeps its place", () => {
    const open = ["a", "b"]
    expect(addOpenTab(open, "a", ["b"], 5)).toBe(open)
  })

  test("a full strip drops the tab visited longest ago, not the first one", () => {
    expect(addOpenTab(["a", "b", "c"], "d", ["d", "a", "c", "b"], 3)).toEqual(["a", "c", "d"])
  })

  test("a tab missing from the visit order is older than any visited one", () => {
    expect(addOpenTab(["a", "lost", "c"], "d", ["a", "c"], 3)).toEqual(["a", "c", "d"])
  })
})

describe("resolveSessionTabs", () => {
  test("a subagent session shares its root's tab", () => {
    const tabs = resolveSessionTabs(["child", "b", "root"], [row("root", ["root", "child"]), row("b")])
    expect(tabs.map((tab) => [tab.row.sessionId, tab.ids])).toEqual([
      ["root", ["child", "root"]],
      ["b", ["b"]],
    ])
    expect(isSessionTabActive(tabs[0], "child")).toBe(true)
    expect(isSessionTabActive(tabs[1], null)).toBe(false)
  })

  test("a session that is gone or still loading has no tab", () => {
    expect(resolveSessionTabs(["gone", "b"], [row("b")]).map((tab) => tab.row.sessionId)).toEqual(["b"])
  })
})

test("closing hands over to the next tab, or the previous at the end", () => {
  const tabs = resolveSessionTabs(["a", "b"], [row("a"), row("b")])
  expect(neighbourTab(tabs, 0)?.row.sessionId).toBe("b")
  expect(neighbourTab(tabs, 1)?.row.sessionId).toBe("a")
  expect(neighbourTab(tabs.slice(0, 1), 0)).toBeNull()
})
