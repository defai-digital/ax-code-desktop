import { describe, expect, test } from "vitest"

import {
  compareWikiPages,
  orderWikiPages,
  resolveWikiPageLink,
  searchWikiPages,
  wikiPageBody,
  wikiPageFreshness,
  wikiSourceFile,
  wikiSourcePrefix,
  type WikiPage,
} from "./pages"

const page = (path: string, overrides: Partial<WikiPage> = {}): WikiPage => ({
  id: `page:${path}`,
  path,
  title: path,
  purpose: "",
  summary: "",
  generatedAt: "2026-12-01T00:00:00.000Z",
  sources: ["src/a.ts"],
  stale: 0,
  unknown: 0,
  changed: [],
  omitted: { sources: 0, stale: 0, unknown: 0 },
  related: [],
  markdown: "",
  truncated: false,
  ...overrides,
})

test("reads the quickstart first, then top-level pages, then folders", () => {
  const pages = [page("modules/b.md"), page("architecture/a.md"), page("notes.md"), page("quickstart.md")]
  expect(orderWikiPages(pages).map((item) => item.path)).toEqual([
    "quickstart.md",
    "notes.md",
    "architecture/a.md",
    "modules/b.md",
  ])
})

describe("wikiPageFreshness", () => {
  test("a page is current only when all of its sources were compared", () => {
    expect(wikiPageFreshness(page("a.md"))).toBe("fresh")
    expect(wikiPageFreshness(page("a.md", { sources: [] }))).toBe("unknown")
    expect(wikiPageFreshness(page("a.md", { unverified: ["src/a.ts"] }))).toBe("unknown")
  })

  test("sources left out of the list still count", () => {
    expect(wikiPageFreshness(page("a.md", { omitted: { sources: 3, stale: 1, unknown: 1 } }))).toBe("stale")
    expect(wikiPageFreshness(page("a.md", { omitted: { sources: 3, stale: 0, unknown: 1 } }))).toBe("unknown")
  })
})

test("search needs every word and puts pages named by the query first", () => {
  const pages = [
    page("a.md", { title: "Overview", markdown: "How the runtime starts" }),
    page("runtime.md", { title: "Runtime" }),
  ]
  expect(searchWikiPages(pages, "RUNTIME").map((item) => item.path)).toEqual(["runtime.md", "a.md"])
  expect(searchWikiPages(pages, "runtime starts").map((item) => item.path)).toEqual(["a.md"])
  expect(searchWikiPages(pages, "nothing")).toEqual([])
  expect(searchWikiPages(pages, "  ")).toHaveLength(2)
})

test("links resolve relative to the page they are on and never leave the wiki", () => {
  const pages = [page("quickstart.md"), page("modules/ui.md"), page("modules/web.md")]
  const from = (href: string) => resolveWikiPageLink(pages, "modules/ui.md", href)?.path ?? null
  expect(from("web.md")).toBe("modules/web.md")
  expect(from("../quickstart.md#start")).toBe("quickstart.md")
  expect(from("../../quickstart.md")).toBeNull()
  expect(from("https://example.com/web.md")).toBeNull()
  expect(from("missing.md")).toBeNull()
  expect(from("%E0%A4%A")).toBeNull()
})

test("drops only a first heading that repeats the title", () => {
  expect(wikiPageBody(page("a.md", { title: "Guide", markdown: "# Guide\n\nText" }))).toBe("\nText")
  expect(wikiPageBody(page("a.md", { title: "Guide", markdown: "# Other\nText" }))).toBe("# Other\nText")
})

test("counts a page as updated when its text changed, not when it was rewritten", () => {
  const before = [page("a.md", { markdown: "1" }), page("b.md", { markdown: "1" }), page("gone.md")]
  const after = [
    page("a.md", { markdown: "2" }),
    page("b.md", { markdown: "1", generatedAt: "2026-12-02T00:00:00.000Z" }),
    page("new.md"),
  ]
  expect(compareWikiPages(before, after)).toEqual({ added: 1, updated: 1, removed: 1 })
})

describe("wikiSourceFile", () => {
  const open = (directory: string, resolved: string, gitRoot: string | null, source: string) =>
    wikiSourceFile(directory, wikiSourcePrefix(resolved, gitRoot), source)

  test("opens sources from the worktree root", () => {
    expect(open("/repo/app", "/repo/app", "/repo/app", "src/a.ts")).toBe("/repo/app/src/a.ts")
    expect(open("/repo/app", "/repo/app", null, "src/a.ts")).toBe("/repo/app/src/a.ts")
    expect(open("/", "/", "/", "src/a.ts")).toBe("/src/a.ts")
  })

  test("a session in a subdirectory opens only files inside it", () => {
    const ui = "/repo/app/packages/ui"
    expect(open(ui, ui, "/repo/app", "packages/ui/src/a.ts")).toBe("/repo/app/packages/ui/src/a.ts")
    expect(open(ui, ui, "/repo/app", "packages/web/a.ts")).toBeNull()
    expect(open(ui, ui, "/repo/app", "packages/ui2/a.ts")).toBeNull()
  })

  test("keeps the session's own path when the project is opened through a symlink", () => {
    expect(open("/tmp/app", "/private/tmp/app", "/private/tmp/app", "a.ts")).toBe("/tmp/app/a.ts")
    expect(open("/tmp/app/ui", "/private/tmp/app/ui", "/private/tmp/app", "ui/a.ts")).toBe("/tmp/app/ui/a.ts")
    expect(open("/link", "/data/repo/pkg", "/data/repo", "pkg/a.ts")).toBe("/link/a.ts")
  })

  test("refuses traversal", () => {
    expect(open("/repo/app", "/repo/app", "/repo/app", "../secret")).toBeNull()
  })
})
