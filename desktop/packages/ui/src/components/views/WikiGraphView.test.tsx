import React, { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import type { WikiMaintenanceStatus } from "@defai-digital/ax-code-sdk/v2"
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"
import type { WikiLoadState } from "@/lib/wiki/snapshot"

const view = vi.hoisted(() => ({
  load: null as WikiLoadState | null,
  maintenance: null as WikiMaintenanceStatus | null,
  refreshing: false,
  settledRevision: null as number | null,
  requestRefresh: vi.fn(),
  invoke: vi.fn(),
  localDesktop: true,
  inspect: vi.fn(),
  version: 0,
  listeners: new Set<() => void>(),
  subscribe: (listener: () => void) => {
    view.listeners.add(listener)
    return () => view.listeners.delete(listener)
  },
}))

vi.mock("@/lib/i18n", () => ({
  useI18n: () => ({
    t: (key: string, params?: Record<string, unknown>) => (params ? `${key} ${JSON.stringify(params)}` : key),
    date: (value: number) => new Date(value).toISOString().slice(0, 10),
  }),
}))
vi.mock("@/hooks/useEffectiveDirectory", () => ({ useEffectiveDirectory: () => "/project" }))
vi.mock("@/lib/desktop", () => ({
  invokeDesktop: view.invoke,
  canUseLocalElectronDesktopIPC: () => view.localDesktop,
}))
vi.mock("@/lib/gitApi", () => ({ inspectGitRepositories: view.inspect }))
// The real renderer needs the runtime and theme providers; its link hook has its own test.
vi.mock("@/components/chat/MarkdownRenderer", () => ({
  SimpleMarkdownRenderer: ({
    content,
    resolveInternalLink,
  }: {
    content: string
    resolveInternalLink?: (href: string) => (() => void) | null
  }) => (
    <div data-markdown>
      {content}
      <button type="button" onClick={() => resolveInternalLink?.("modules/ui.md")?.()}>
        follow
      </button>
    </div>
  ),
}))
vi.mock("./wiki/useWikiGraph", () => ({
  useWikiGraph: () => {
    // Subscribed like the real hook's state, so a changed fixture re-renders the panel.
    React.useSyncExternalStore(view.subscribe, () => view.version)
    return {
      load: view.load,
      maintenance: view.maintenance,
      refreshing: view.refreshing,
      settledRevision: view.settledRevision,
      requestRefresh: view.requestRefresh,
    }
  },
}))

import type { WikiPage } from "@/lib/wiki/pages"
import { useUIStore } from "@/stores/useUIStore"
import { useInputStore } from "@/sync/input-store"
import { useSessionUIStore } from "@/sync/session-ui-store"
import { WikiGraphView } from "./WikiGraphView"

const status = (overrides: Partial<WikiMaintenanceStatus> = {}): WikiMaintenanceStatus => ({
  phase: "ready",
  reason: "complete",
  completed: 0,
  total: 0,
  revision: 2,
  ...overrides,
})

const graph = {
  schemaVersion: 1 as const,
  snapshot: "snap-1",
  scope: "wiki-manifest" as const,
  codeRelationships: "unavailable" as const,
  nodes: [],
  edges: [],
  omitted: { nodes: 0, edges: 0 },
}

let root: Root
let container: HTMLDivElement

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  vi.clearAllMocks()
  view.load = { status: "graph", graph }
  view.maintenance = null
  view.refreshing = false
  view.settledRevision = null
  view.localDesktop = true
  view.inspect.mockResolvedValue({ directory: "/project", gitRoot: "/project", childRepositories: [] })
  useSessionUIStore.setState({ currentSessionId: "ses_1" })
  useInputStore.setState({ pendingInputText: null, pendingInputMode: "replace", pendingInputSessionId: null })
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => {
    root.unmount()
  })
  container.remove()
})

const render = async () => {
  await act(async () => {
    root.render(<WikiGraphView />)
  })
  await act(async () => {})
}

/** Apply a fixture change the way a poll result would arrive. */
const update = () =>
  act(async () => {
    view.version += 1
    view.listeners.forEach((listener) => listener())
  })

const text = () => container.textContent ?? ""

const click = async (label: string) => {
  const target = Array.from(container.querySelectorAll("button")).find((item) => item.textContent === label)
  if (!target) throw new Error(`missing button ${label}`)
  await act(async () => {
    target.dispatchEvent(new MouseEvent("click", { bubbles: true }))
  })
  await act(async () => {})
}

const refreshLabel = "wiki.graph.refresh"

describe("WikiGraphView status and failure text", () => {
  test("shows the reported disabled reason instead of the raw reason code", async () => {
    view.maintenance = status({ phase: "disabled", reason: "non_git", revision: 0 })
    await render()
    expect(text()).toContain("wiki.graph.maintenance.nonGit")
    expect(text()).not.toContain("non_git")
  })

  test("treats the unattached disabled fallback as not started, not as unavailable", async () => {
    view.maintenance = status({ phase: "disabled", reason: "disabled", revision: 0 })
    await render()
    expect(text()).toContain("wiki.graph.maintenance.disabled")
    expect(text()).not.toContain("wiki.graph.maintenance.permissions")
    expect(text()).not.toContain("wiki.graph.maintenance.nonGit")
  })

  test("shows one failure message instead of repeating the failed phase", async () => {
    view.maintenance = status({ phase: "failed", reason: "failed", revision: 0 })
    await render()
    expect(text()).toContain("wiki.graph.maintenance.failed")
    expect(text()).not.toContain("wiki.graph.phase.failed")
  })

  test("renders the viewer failure class the main process reported", async () => {
    view.invoke.mockResolvedValue({ opened: false, failure: "wiki_missing" })
    await render()
    await click("wiki.graph.openViewer")
    expect(text()).toContain("wiki.graph.viewerMissingWiki")
  })

  test("keeps an unexpected viewer result generic and never renders its text", async () => {
    view.invoke.mockResolvedValue({ opened: false, failure: "/private/project" })
    await render()
    await click("wiki.graph.openViewer")
    expect(text()).toContain("wiki.graph.viewerFailed")
    expect(text()).not.toContain("/private/project")
  })

  test("reports a disabled refresh instead of a generic refresh failure", async () => {
    const disabled = status({ phase: "disabled", reason: "permissions", revision: 0 })
    view.requestRefresh.mockResolvedValue({ status: "disabled", maintenance: disabled, reason: "permissions" })
    await render()
    await click(refreshLabel)
    expect(text()).toContain("wiki.graph.maintenance.permissions")
    expect(text()).not.toContain("wiki.graph.refreshFailed")
  })

  test("keeps the neutral message when a refresh hits the unattached fallback", async () => {
    const disabled = status({ phase: "disabled", reason: "disabled", revision: 0 })
    view.requestRefresh.mockResolvedValue({ status: "disabled", maintenance: disabled, reason: "disabled" })
    await render()
    await click(refreshLabel)
    expect(text()).toContain("wiki.graph.maintenance.disabled")
    expect(text()).not.toContain("wiki.graph.refreshFailed")
  })

  test("reports a failed refresh through the refresh failure text", async () => {
    view.requestRefresh.mockResolvedValue({ status: "failed" })
    await render()
    await click(refreshLabel)
    expect(text()).toContain("wiki.graph.refreshFailed")
  })
})

const page = (path: string, title: string, overrides: Partial<WikiPage> = {}): WikiPage => ({
  id: `page:${path}`,
  path,
  title,
  purpose: `About ${title}`,
  summary: "",
  generatedAt: "2026-12-01T10:00:00.000Z",
  sources: ["src/a.ts"],
  stale: 0,
  unknown: 0,
  changed: [],
  omitted: { sources: 0, stale: 0, unknown: 0 },
  related: [],
  markdown: `# ${title}\n\nText of ${title}`,
  truncated: false,
  ...overrides,
})
const withPages = (pages: WikiPage[], snapshot = "snap-1"): WikiLoadState => ({
  status: "graph",
  graph: { ...graph, snapshot, pages },
})
const listed = () =>
  Array.from(container.querySelectorAll<HTMLElement>("[data-wiki-page]")).map((item) => item.dataset.wikiPage)
const open = (path: string) =>
  act(async () => container.querySelector<HTMLButtonElement>(`[data-wiki-page="${path}"]`)!.click())
const article = () => container.querySelector<HTMLElement>("[data-wiki-article]")!

describe("reading the wiki", () => {
  const pages = [
    page("modules/ui.md", "UI", {
      stale: 1,
      changed: ["src/b.ts"],
      sources: ["src/a.ts", "src/b.ts"],
      truncated: true,
    }),
    page("quickstart.md", "Quickstart", { related: [{ id: "page:modules/ui.md", shared: 1 }] }),
  ]

  test("lists pages with their freshness and opens one without repeating its title", async () => {
    view.load = withPages(pages)
    await render()
    expect(listed()).toEqual(["quickstart.md", "modules/ui.md"])
    expect(
      Array.from(container.querySelectorAll<HTMLElement>("[data-wiki-pages] [data-wiki-freshness]")).map(
        (item) => item.dataset.wikiFreshness,
      ),
    ).toEqual(["fresh", "stale"])

    await open("modules/ui.md")
    expect(article().querySelector("h2")?.textContent).toBe("UI")
    expect(article().querySelector("[data-markdown]")?.textContent).not.toContain("# UI")
    expect(article().querySelector("[data-wiki-notice]")?.textContent).toContain("wiki.reader.staleNotice")
    expect(article().querySelector("[data-wiki-truncated]")).not.toBeNull()
    expect(document.activeElement).toBe(article().querySelector("h2"))
  })

  test("moves focus to the first page when it is explicitly opened and reopened", async () => {
    view.load = withPages(pages)
    await render()

    await open("quickstart.md")
    expect(document.activeElement).toBe(article().querySelector("h2"))

    await click("wiki.reader.back")
    await open("quickstart.md")
    expect(document.activeElement).toBe(article().querySelector("h2"))
  })

  test("filters the list by what pages say", async () => {
    view.load = withPages(pages)
    await render()
    const input = container.querySelector<HTMLInputElement>('input[type="search"]')!
    const type = (value: string) =>
      act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value)
        input.dispatchEvent(new Event("input", { bubbles: true }))
      })
    await type("src/b.ts")
    expect(listed()).toEqual(["modules/ui.md"])
    await type("absent")
    expect(text()).toContain("wiki.reader.noResults")
  })

  test("shows changed sources first and opens them in Files", async () => {
    const openContextFile = vi.fn()
    useUIStore.setState({ openContextFile } as never)
    view.load = withPages(pages)
    await render()
    await open("modules/ui.md")
    const sources = Array.from(article().querySelectorAll<HTMLElement>("[data-wiki-source]"))
    expect(sources.map((item) => item.dataset.wikiSource)).toEqual(["src/b.ts", "src/a.ts"])
    expect(sources[0].textContent).toContain("wiki.reader.sourceChanged")
    await act(async () => sources[0].querySelector("button")!.click())
    expect(openContextFile).toHaveBeenCalledWith("/project", "/project/src/b.ts")
  })

  test("sources stay text while the repository root is unknown", async () => {
    view.inspect.mockRejectedValue(new Error("offline"))
    view.load = withPages(pages)
    await render()
    expect(article().querySelector("[data-wiki-source]")).not.toBeNull()
    expect(article().querySelector("[data-wiki-source] button")).toBeNull()
  })

  test("follows a link to another page inside the reader", async () => {
    view.load = withPages(pages)
    await render()
    await open("quickstart.md")
    await click("follow")
    expect(article().dataset.wikiArticle).toBe("modules/ui.md")
  })

  test("asking about a page appends a draft for this session and sends nothing", async () => {
    view.load = withPages(pages)
    await render()
    await open("modules/ui.md")
    await click("wiki.reader.ask")
    const { pendingInputText, pendingInputMode, pendingInputSessionId, pendingPresetSubmit } = useInputStore.getState()
    expect(pendingInputText).toContain("wiki.reader.askDraftStale")
    expect(pendingInputText).toContain(".ax-wiki/modules/ui.md")
    expect(pendingInputMode).toBe("append")
    expect(pendingInputSessionId).toBe("ses_1")
    expect(pendingPresetSubmit).toBeNull()
  })

  test("does not offer to ask when there is no composer to write into", async () => {
    useSessionUIStore.setState((state) => ({
      currentSessionId: null,
      newSessionDraft: { ...state.newSessionDraft, open: false },
    }))
    view.load = withPages(pages)
    await render()
    expect(text()).not.toContain("wiki.reader.ask")
  })

  test("says so when the runtime sends no pages", async () => {
    await render()
    expect(text()).toContain("wiki.reader.noPages")
  })

  test("offers the map only where the desktop shell can open it", async () => {
    view.localDesktop = false
    view.load = withPages(pages)
    await render()
    expect(text()).not.toContain("wiki.graph.openViewer")
  })
})

describe("refresh summary", () => {
  const before = [page("a.md", "A"), page("b.md", "B")]
  const start = async () => {
    view.load = withPages(before)
    view.maintenance = status({ revision: 2 })
    view.settledRevision = 2
    const queued = status({ phase: "queued", reason: "idle", revision: 2 })
    view.requestRefresh.mockImplementation(async () => {
      view.maintenance = queued
      return { status: "started", maintenance: queued }
    })
    await render()
    await click(refreshLabel)
    await update()
  }

  test("reports what changed only once the new pages have been read", async () => {
    await start()
    expect(container.querySelector("[data-wiki-refresh-summary]")).toBeNull()

    // Ready is announced before the pages of that revision arrive.
    view.maintenance = status({ revision: 3 })
    await update()
    expect(container.querySelector("[data-wiki-refresh-summary]")).toBeNull()

    view.load = withPages([page("a.md", "A", { markdown: "new" }), page("c.md", "C")], "snap-2")
    view.settledRevision = 3
    await update()
    expect(container.querySelector("[data-wiki-refresh-summary]")?.textContent).toBe(
      'wiki.reader.refreshDone {"added":1,"updated":1,"removed":1}',
    )
  })

  test("the status from before the run settles nothing", async () => {
    // The runtime answers a refresh with the status it had: still ready, still at the old revision.
    const previous = status({ revision: 2 })
    view.load = withPages(before)
    view.maintenance = previous
    view.settledRevision = 2
    view.requestRefresh.mockResolvedValue({ status: "started", maintenance: previous })
    await render()
    await click(refreshLabel)
    await update()
    expect(container.querySelector("[data-wiki-refresh-summary]")).toBeNull()

    view.maintenance = status({ phase: "running", reason: "building", revision: 2 })
    await update()
    view.load = withPages([...before, page("c.md", "C")], "snap-2")
    view.maintenance = status({ revision: 3 })
    view.settledRevision = 3
    await update()
    expect(text()).toContain('wiki.reader.refreshDone {"added":1,"updated":0,"removed":0}')
  })

  test("a failure from before the run does not end it", async () => {
    const previous = status({ phase: "failed", reason: "failed", revision: 2 })
    view.load = withPages(before)
    view.maintenance = previous
    view.settledRevision = 2
    view.requestRefresh.mockResolvedValue({ status: "started", maintenance: previous })
    await render()
    await click(refreshLabel)
    // A poll that lands before the run starts reports the same failure again.
    view.maintenance = { ...previous }
    await update()
    view.maintenance = status({ revision: 3 })
    view.settledRevision = 3
    await update()
    expect(text()).toContain("wiki.reader.refreshNoChanges")
  })

  test("says when nothing changed", async () => {
    await start()
    view.maintenance = status({ revision: 3 })
    view.settledRevision = 3
    await update()
    expect(text()).toContain("wiki.reader.refreshNoChanges")
  })

  test("a failed run reports the failure, and a later run is not credited to it", async () => {
    await start()
    view.maintenance = status({ phase: "failed", reason: "failed", revision: 2 })
    await update()
    expect(text()).toContain("wiki.graph.maintenance.failed")
    view.maintenance = status({ revision: 3 })
    view.settledRevision = 3
    await update()
    expect(container.querySelector("[data-wiki-refresh-summary]")).toBeNull()
  })
})
