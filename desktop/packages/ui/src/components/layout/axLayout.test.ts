import { readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, test } from "vitest"
import { iconSpriteData } from "@/components/icon/sprite"
import { EXECUTION_MODES } from "@/components/chat/executionModes"

const source = (relativePath: string) =>
  readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", relativePath), "utf8")

describe("AX Code layout", () => {
  test("the sidebar leads with a labeled New session button that shows the effective shortcut", () => {
    const header = source("session/sidebar/SidebarHeader.tsx")
    expect(header).toContain("data-sidebar-new-session")
    expect(header).toContain('getEffectiveShortcutCombo("new_chat", shortcutOverrides)')
    // The icon-only duplicate is gone from the tool row.
    expect(header.match(/onClick=\{openNewSessionDraft\}/g)).toHaveLength(1)
  })

  test("the sidebar footer is a brand row whose mark opens About", () => {
    const footer = source("session/sidebar/SidebarFooter.tsx")
    expect(footer).toContain("data-sidebar-brand")
    expect(footer).toMatch(/onClick=\{onOpenAbout\}[\s\S]*?name="ax-mark"[\s\S]*?PRODUCT_DISPLAY_NAME/)
  })

  test("the header repeats no tool that the Tools rail already offers", () => {
    const header = source("layout/Header.tsx")
    const group = header.slice(
      header.indexOf("data-header-panels"),
      header.indexOf("</div>", header.indexOf("data-header-panels")),
    )
    // What stays up here is the browser panel and the unified right inspector toggle.
    expect(group).toContain("<WebMcpHeaderButton")
    expect(group).toContain("toggleBesideChat()")
    // Terminal, split pane and plan each had a second button beside the rail's. Two buttons for one feature made
    // people wonder which to press; the rail keeps them and their shortcuts still work.
    for (const duplicate of ["toggleBottomTerminal", "toggleSplitPane", "isBottomTerminalOpen", "showPlanTab"]) {
      expect(header).not.toContain(duplicate)
    }
    const rail = source("layout/InspectorRail.tsx")
    for (const view of ['view: "terminal"', 'view: "plan"', 'view: "context"']) expect(rail).toContain(view)
  })

  test("context usage tracks the configured model and the header keeps the directory key", () => {
    const header = source("layout/Header.tsx")
    const usage = source("chat/UsageIndicator.tsx")

    // Subscribing to the store's stable getter did not re-render on a model switch, so the
    // context limits and usage percentage stayed on the previous model. The composer indicator
    // owns that subscription now.
    expect(usage).toContain("const currentModel = useConfigStore((s) => s.getCurrentModel())")
    expect(header).not.toContain("state.getCurrentModel)")
    expect(usage).not.toContain("state.getCurrentModel)")
    // Header and ContextPanel must read the same keys the store writes.
    expect(header).toContain("normalizeContextPanelDirectoryKey as normalize")
  })

  test("the composer frames its run controls and sends with a filled brand disc", () => {
    const input = source("chat/ChatInput-impl.tsx")
    expect(input).toMatch(
      /data-composer-run-group[\s\S]*?<WorkModeSelector[\s\S]*?<ExecutionModeSelector[\s\S]*?<SandboxToggle/,
    )
    expect(input).toContain("data-composer-send")
    expect(input).toContain('"bg-primary text-primary-foreground')
  })

  test("AX concepts render AX glyphs", () => {
    for (const name of ["ax-agent", "ax-auto", "ax-browser", "ax-mark"] as const) {
      expect(iconSpriteData[name]).toBeTruthy()
    }
    expect(source("chat/WorkModeSelector.tsx")).toContain('agent: "ax-agent"')
    expect(EXECUTION_MODES.find((mode) => mode.value === "autonomous")?.icon).toBe("ax-auto")
    expect(source("mcp/WebMcpHeaderButton.tsx")).toContain('name="ax-browser"')
  })

  test("the WebMCP header toggle shows the browser panel's open state, separate from agent access", () => {
    const button = source("mcp/WebMcpHeaderButton.tsx")
    expect(button).toContain("aria-pressed={panelOpen}")
    expect(button).toContain('panelOpen && "bg-interactive-selection text-primary')
    expect(button).toContain("panelOpen ? closeContextBrowser() : openProjectBrowser()")
    // The dot still reports agent access.
    expect(button).toMatch(/<WebMcpStatusDot tone=\{summary\.tone\}/)
  })

  test("the needs-you queue is its own bounded, ranked section", () => {
    const queue = source("projects/NeedsYouQueue.tsx")
    expect(queue).toContain("rankNeedsYouEntries(listNeedsYouSessions(inputs), deadlines)")
    expect(queue).toContain("queue.slice(0, NEEDS_YOU_VISIBLE_ROWS)")
    expect(queue).toContain("useEnsureDirectoriesGitStatus(directories)")
    const home = source("projects/ProjectsHome.tsx")
    expect(home.indexOf("<NeedsYouQueue")).toBeLessThan(home.indexOf('t("projects.home.title")'))
  })
})
