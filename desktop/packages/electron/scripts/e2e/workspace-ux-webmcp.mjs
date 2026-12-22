#!/usr/bin/env node
// Isolated native layout journeys. No provider execution or real project writes.
import { openInspectorChanges, waitForChatSession } from "./workspace-controls.mjs"
import fs from "node:fs/promises"
import path from "node:path"
import { execFile } from "node:child_process"
import { promisify } from "node:util"
import { assertPathInsideDirectory } from "./scenario.mjs"
import { journeyBoot } from "./journeys.mjs"
import { waitForCondition } from "./cdp.mjs"
import { parseArgs, runHarness } from "./run.mjs"
import { SettingsWebMcpAudit } from "./settings-webmcp.mjs"
import { setDesktopViewport, waitForCollapsedDesktopSidebar } from "./desktop-viewport.mjs"

const args = parseArgs(process.argv.slice(2))
const outcome = await runHarness({
  ...args,
  uiWebMcp: true,
  portfolio: true,
  journeys: [
    journeyBoot,
    async function workspaceUx({ session, e2e }) {
      const exec = promisify(execFile)
      const directory = e2e.scenario.session.directory
      assertPathInsideDirectory(directory, path.dirname(e2e.stubOriginPath), "UX fixture repository")
      await exec("git", ["init", "--quiet", directory])
      await fs.writeFile(path.join(directory, "layout.txt"), "Original layout fixture\n")
      await exec("git", ["-C", directory, "add", "--", "layout.txt"])
      await exec("git", [
        "-C",
        directory,
        "-c",
        "core.hooksPath=/dev/null",
        "-c",
        "commit.gpgsign=false",
        "-c",
        "user.name=E2E",
        "-c",
        "user.email=e2e@example.invalid",
        "commit",
        "--quiet",
        "-m",
        "Seed workspace layout fixture",
      ])
      await fs.writeFile(path.join(directory, "layout.txt"), "Improved layout fixture\n")
      const origin = (await fs.readFile(e2e.stubOriginPath, "utf8")).trim()
      const response = await fetch(`${origin}/__e2e__/step`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ step: "portfolio-goals" }),
      })
      if (!response.ok) throw new Error("Could not prepare portfolio fixture")
      await session.send("Page.reload", { ignoreCache: true })
      await journeyBoot({ session })
      const audit = new SettingsWebMcpAudit(session)
      await audit.client.enable()
      const visible = (selector) =>
        `Array.from(document.querySelectorAll(${JSON.stringify(selector)})).some(e => e.checkVisibility({ opacityProperty: true }) && !e.closest('[aria-hidden="true"], [inert], [data-ending-style]'))`
      const capture = async (name) => {
        const state = await audit.all()
        const layout = await session.evaluate(`(() => {
        const visible = e => e.checkVisibility({ opacityProperty: true }) && !e.closest('[aria-hidden="true"], [inert], [data-ending-style]')
        return { width:innerWidth, height:innerHeight,
          panes:Array.from(document.querySelectorAll('[data-split-chat],[data-split-inspector],aside,[data-inspector-rail]')).filter(visible).map(e=>{
            const r=e.getBoundingClientRect();return {kind:e.hasAttribute('data-split-inspector')?'inspector':e.hasAttribute('data-split-chat')?'chat':e.tagName.toLowerCase(),width:r.width,left:r.left,right:r.right}
          }),
          projects:Array.from(document.querySelectorAll('[data-project-row]')).map(e=>({name:e.getAttribute('aria-label'),text:e.innerText})),
          sessionMarkers:Array.from(document.querySelectorAll('[data-session-row]')).filter(visible).map(row=>({
            id:row.dataset.sessionRow, review:row.querySelector('[data-status-mark="review"]')?.parentElement?.getAttribute('aria-label'),
            unread:Boolean(row.querySelector('[aria-label="Unread updates"]'))
          })),
          liveContext:Array.from(document.querySelectorAll('[data-session-project-context]')).filter(visible).map(e=>e.innerText)
        }
      })()`)
        if (layout.panes.some((pane) => pane.right > layout.width + 1 || pane.left < -1))
          throw new Error(`${name}: pane overflows`)
        if (args.artifacts) {
          await fs.mkdir(args.artifacts, { recursive: true })
          await fs.writeFile(path.join(args.artifacts, `${name}.json`), JSON.stringify({ state, layout }, null, 2))
          const { data } = await session.send("Page.captureScreenshot", { format: "png" })
          await fs.writeFile(path.join(args.artifacts, `${name}.png`), Buffer.from(data, "base64"))
        }
        return layout
      }
      const viewport = async (width) => {
        await setDesktopViewport(session, { width, height: 800 })
        if (width === 800) await waitForCollapsedDesktopSidebar(session)
      }
      await viewport(1280)
      await audit.wait(`matchMedia('(prefers-reduced-motion: reduce)').matches &&
        Array.from(document.querySelectorAll('aside[aria-hidden]')).every(e => getComputedStyle(e).transitionProperty === 'none')`, "panels respect reduced motion")
      await audit.wait('document.querySelectorAll("[data-needs-you-reason]").length === 2', "two decisions")
      await audit.wait(
        `(() => {
          const composer = document.querySelector('[data-chat-input]')
          const projects = document.querySelector('[data-projects-home-header]')
          return composer && projects && projects.getBoundingClientRect().top < innerHeight &&
            Boolean(composer.compareDocumentPosition(projects) & Node.DOCUMENT_POSITION_FOLLOWING)
        })()`,
        "composer and projects in the first viewport",
      )
      const agentTeam = `Array.from(document.querySelectorAll('button[aria-controls]')).find(button => button.textContent.trim() === 'Agent team')`
      await audit.wait(`${agentTeam}?.getAttribute('aria-expanded') === 'false'`, "agent team starts collapsed")
      await capture("home-dark-1280")
      await audit.click("Agent team", { role: "button" })
      await audit.wait(
        `document.getElementById(${agentTeam}?.getAttribute('aria-controls'))?.checkVisibility()`,
        "agent team controls are visible",
      )
      await audit.click("Agent team", { role: "button" })
      await audit.wait(`${agentTeam}?.getAttribute('aria-expanded') === 'false'`, "agent team collapsed again")
      await audit.fill("Message input", "Keep this unsent layout-review draft")
      await session.evaluate(
        `window.__uxDraftNode = document.querySelector('textarea[aria-label="Message input"]'); true`,
      )
      const checkDraft = () =>
        audit.wait(
          `window.__uxDraftNode === document.querySelector('textarea[aria-label="Message input"]') && window.__uxDraftNode?.value === 'Keep this unsent layout-review draft'`,
          "same composer and unsent draft",
        )
      await checkDraft()
      await audit.click("Files", { role: "button" })
      await audit.wait(visible("[data-split-inspector]"), "Files inspector")
      await audit.wait(
        'getComputedStyle(document.querySelector("[data-split-chat]")).display === "none"',
        "Files receives a usable editor width",
      )
      await capture("files-dark-1280")
      await audit.click("Toggle right sidebar", { role: "button" })
      await audit.wait(
        `!(${visible("[data-split-inspector]")}) && ${visible("[data-split-chat]")}`,
        "header toggle closes the inspector and keeps the chat",
      )
      await checkDraft()
      await capture("sidebar-handoff-dark-1280")
      await audit.click("Files", { role: "button" })
      await audit.wait(
        visible("[data-split-inspector]"),
        "tool restores the inspector",
      )
      await checkDraft()
      await audit.click("Back to conversation")
      await audit.wait(`!(${visible("[data-split-inspector]")})`, "return from Files")
      await checkDraft()
      await viewport(1600)
      await openInspectorChanges(audit)
      await audit.wait(visible("[data-split-inspector]"), "review inspector")
      await audit.wait(`document.querySelector('[data-review-directory]')?.dataset.reviewDirectory === ${JSON.stringify(directory)}`, "restored project directory in Review")
      await audit.click("Focus panel")
      await audit.wait(
        'document.querySelector("[data-panel-focused=true]") && getComputedStyle(document.querySelector("[data-split-chat]")).display === "none"',
        "focused review",
      )
      await checkDraft()
      // Read a presented frame while observing visibility-gated diff content, even on an occluded host desktop.
      await waitForCondition(async () => {
        await session.send("Page.captureScreenshot", { format: "png" })
        return session.evaluate(`Array.from(document.querySelectorAll('[data-review-changes] diffs-container')).some(host =>
          host.checkVisibility() && host.shadowRoot?.querySelector('pre')?.textContent?.includes('Improved')) ||
          document.querySelector('[data-review-changes]')?.innerText.includes('Improved layout fixture')`)
      }, { timeoutMs: 10_000, label: "populated review content" })
      await capture("review-focused-dark-1600")
      await audit.click("Restore split view")
      await audit.wait(
        'getComputedStyle(document.querySelector("[data-split-chat]")).display !== "none"',
        "split restored",
      )
      await audit.click("Back to conversation")
      await checkDraft()
      await audit.click("Workspace", { role: "button" })
      await checkDraft()
      await audit.click("Portfolio", { role: "button" })
      await audit.wait('document.querySelectorAll(".mission-control-row").length === 2', "existing portfolio board")
      await viewport(1280)
      await capture("portfolio-dark-1280")
      await audit.click("Settings")
      await audit.page("Appearance")
      await audit.click("Light")
      await audit.wait('document.documentElement.classList.contains("light")', "light theme")
      await audit.click("Close settings")
      await audit.wait(`!(${visible("[data-settings-view]")})`, "settings visually closed")
      await capture("portfolio-light-1280")
      await viewport(800)
      await capture("portfolio-light-800")
      await audit.click("Workspace", { role: "button" })
      await audit.click("Files", { role: "button" })
      await audit.wait(
        'getComputedStyle(document.querySelector("[data-split-chat]")).display === "none"',
        "single inspector at 800",
      )
      const narrow = await capture("files-light-800")
      if (narrow.panes.filter((pane) => pane.kind === "inspector").some((pane) => pane.width < 700))
        throw new Error("Narrow inspector must have the workspace width")
      await session.evaluate(`document.querySelector('[aria-label="Back to conversation"]').focus(); true`)
      await audit.click("Back to conversation")
      await audit.wait('document.activeElement === window.__uxDraftNode', "keyboard focus returns to the preserved composer")
      await checkDraft()
      await capture("draft-return-light-800")

      await viewport(1280)
      const selectSession = async ({ id, title }) => {
        const row = `document.querySelector('[data-session-row="${id}"]')`
        await audit.wait(`Boolean(${row}?.checkVisibility())`, `visible session row ${id}`)
        await session.evaluate(
          `Array.from(${row}.querySelectorAll('button')).find(button => button.textContent.trim().startsWith(${JSON.stringify(title)})).click()`,
        )
        await waitForChatSession(audit, id, `open session ${id}`)
        return row
      }
      const currentRow = await selectSession(e2e.scenario.session)
      const backgroundSession = e2e.scenario.portfolio[0].session
      const backgroundRow = `document.querySelector('[data-session-row="${backgroundSession.id}"]')`
      const completed = await fetch(`${origin}/__e2e__/step`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ step: "session-completions" }),
      })
      if (!completed.ok) throw new Error("Could not deliver the fixture session completions")
      const unread = '[aria-label="Unread updates"]'
      await audit.wait(`Boolean(${backgroundRow}?.querySelector(${JSON.stringify(unread)}))`, "unread background session")
      await audit.wait(
        `Boolean(${currentRow}.querySelector('[aria-label="Finished with uncommitted changes"] [data-status-mark="review"]')) && !${currentRow}.querySelector(${JSON.stringify(unread)})`,
        "active session has a review mark and no unread dot",
      )
      await capture("sidebar-review-and-unread")
      await selectSession(backgroundSession)
      await audit.wait(`!${backgroundRow}.querySelector(${JSON.stringify(unread)})`, "opened session is read")
      await capture("sidebar-read-after-opening")

      // Both sessions now have a tab. The strip keeps their order, and closing a tab leaves the session itself alone.
      const tab = (id) => `[data-session-tab="${id}"]`
      const tabIds = `JSON.stringify(Array.from(document.querySelectorAll("[data-session-tab]")).map(e => e.dataset.sessionTab))`
      const openedTabs = JSON.parse(await session.evaluate(tabIds))
      if (!openedTabs.includes(e2e.scenario.session.id) || !openedTabs.includes(backgroundSession.id))
        throw new Error(`Session tabs are missing an opened session: ${openedTabs}`)
      await session.evaluate(`document.querySelector('${tab(e2e.scenario.session.id)} [data-session-tab-open]').click(); true`)
      await waitForChatSession(audit, e2e.scenario.session.id, "tab opens its session")
      if ((await session.evaluate(tabIds)) !== JSON.stringify(openedTabs)) throw new Error("Opening a tab reordered the strip")
      await capture("session-tabs-light-1280")
      await viewport(1600)
      await capture("session-tabs-light-1600")
      await viewport(1280)

      await audit.click("Wiki", { role: "button" })
      await audit.wait('document.querySelectorAll("[data-wiki-page]").length === 2', "wiki page list")
      await capture("wiki-light-1280")
      await session.evaluate(`document.querySelector('[data-wiki-page="modules/layout.md"]').click(); true`)
      await audit.wait(
        `document.querySelector('[data-wiki-article="modules/layout.md"]')?.checkVisibility() && document.activeElement?.textContent === "Layout module"`,
        "wiki page opened with focus on its title",
      )
      await audit.wait(`Boolean(document.querySelector('[data-wiki-source="layout.txt"] button'))`, "wiki source can be opened")
      await capture("wiki-page-light-1280")
      await session.evaluate(`document.querySelector('[data-internal-link="../quickstart.md"]').click(); true`)
      await audit.wait(`Boolean(document.querySelector('[data-wiki-article="quickstart.md"]')?.checkVisibility())`, "wiki link stays in the reader")
      await audit.click("Ask about this page", { role: "button" })
      await audit.wait(
        `document.querySelector('textarea[aria-label="Message input"]')?.value.includes(".ax-wiki/quickstart.md")`,
        "wiki question is drafted, not sent",
      )
      await viewport(1600)
      await capture("wiki-light-1600")

      await session.evaluate(`document.querySelector('${tab(backgroundSession.id)} button:not([data-session-tab-open])').click(); true`)
      await audit.wait(`!document.querySelector('${tab(backgroundSession.id)}')`, "tab closed")
      await audit.wait(`Boolean(${backgroundRow}?.checkVisibility())`, "the session outlives its tab")
      await audit.click("Settings")
      await audit.page("Appearance")
      await audit.click("Dark")
      await audit.wait('document.documentElement.classList.contains("dark")', "dark theme")
      await audit.click("Close settings")
      await audit.wait(`!(${visible("[data-settings-view]")})`, "settings visually closed")
      await viewport(1280)
      await capture("wiki-dark-1280")
      return {
        name: "workspace-ux",
        ok: true,
        detail:
          "Panel handoffs preserve the draft, session rows distinguish review from unread activity, tabs keep their order, and the wiki drafts a question",
      }
    },
  ],
})
for (const line of outcome.lines) console.log(line)
process.exitCode = outcome.ok ? 0 : 1
