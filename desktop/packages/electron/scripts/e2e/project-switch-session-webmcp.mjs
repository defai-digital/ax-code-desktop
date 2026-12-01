#!/usr/bin/env node
// Project switch with an open session: the session belongs to exactly one
// project directory. Switching projects must drop the stale selection instead
// of polling its transcript through the new directory (runtime 409/404).
import fs from "node:fs/promises"
import path from "node:path"
import { waitForCondition } from "./cdp.mjs"
import { mentionsPath, pathForms } from "./paths.mjs"
import { journeyBoot } from "./journeys.mjs"
import { parseArgs, runHarness } from "./run.mjs"
import { SettingsWebMcpAudit } from "./settings-webmcp.mjs"
import { parseStubOrigin } from "./stub-origin.mjs"

const args = parseArgs(process.argv.slice(2))
const outcome = await runHarness({
  ...args,
  uiWebMcp: true,
  portfolio: true,
  journeys: [
    journeyBoot,
    async function journeyProjectSwitchSession({ session, e2e }) {
      const origin = parseStubOrigin(await fs.readFile(e2e.stubOriginPath, "utf8"))
      const armed = await fetch(`${origin}/__e2e__/step`, {
        redirect: "error",
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ step: "portfolio-goals" }),
      })
      if (!armed.ok) throw new Error("Could not arm portfolio goals")
      await session.send("Page.reload", { ignoreCache: true })
      await journeyBoot({ session })

      const audit = new SettingsWebMcpAudit(session, args.artifacts ? path.join(args.artifacts, "pages") : "")
      await audit.client.enable()
      await audit.wait('document.querySelectorAll("[data-project-row]").length >= 2', "project cards")
      const initialControls = await audit.all()
      if (args.artifacts) {
        await fs.mkdir(args.artifacts, { recursive: true })
        await fs.writeFile(path.join(args.artifacts, "controls-initial.json"), JSON.stringify(initialControls, null, 2))
      }

      const sessionA = e2e.scenario.session
      const sessionB = e2e.scenario.portfolio[0].session
      const markerA = "Fixture conversation for project A"
      const markerB = "Fixture conversation for project B"
      const responses = []
      const allResponses = []
      session.on("Network.responseReceived", ({ response }) => {
        if (!response.url.includes("/session")) return
        const entry = { url: response.url, status: response.status }
        responses.push(entry)
        allResponses.push(entry)
      })

      const attentionControl = async (session) => {
        const matches = (await audit.all()).controls.filter(
          (control) =>
            control.role === "button" &&
            control.name.includes(session.title) &&
            mentionsPath(control.name, session.directory),
        )
        // The same session is reachable from the Live sidebar and from its
        // Needs You card; either opens the conversation.
        if (!matches.length) {
          throw new Error(`Expected a Needs You action for ${session.directory}, found none`)
        }
        return matches.find((control) => control.name.includes("Blocked")) ?? matches[0]
      }
      const openSessionA = async () => {
        await audit.click((await attentionControl(sessionA)).name, { role: "button" })
        await audit.wait(`document.body.innerText.includes(${JSON.stringify(markerA)})`, "project A conversation")
      }
      const capture = async (name) => {
        if (!args.artifacts) return
        await fs.mkdir(args.artifacts, { recursive: true })
        const { data } = await session.send("Page.captureScreenshot", { format: "png" })
        await fs.writeFile(path.join(args.artifacts, `${name}.png`), Buffer.from(data, "base64"))
        await fs.writeFile(
          path.join(args.artifacts, `${name}.json`),
          JSON.stringify({ controls: (await audit.all()).controls, responses }, null, 2),
        )
      }

      await openSessionA()
      const actions = ["Revert to this message", "Edit this message and rerun", "Fork from this message", "Copy message text"]
      const userMessage = `[data-message-id="${e2e.scenario.portfolioMessages[sessionA.id][0].info.id}"]`
      await audit.wait(`(() => {
        const message = document.querySelector(${JSON.stringify(userMessage)})
        return Boolean(message) && ${JSON.stringify(actions)}.every((label) => {
          const button = [...message.querySelectorAll("button")].find((el) => el.getAttribute("aria-label") === label)
          if (!button || !button.checkVisibility({ opacityProperty: true })) return false
          return getComputedStyle(button).pointerEvents !== "none"
        })
      })()`, "user message actions visible without hover")
      await capture("session-open")

      const waitProjectMenu = (expanded) =>
        waitForCondition(
          async () => (await audit.find("Switch project", { role: "button" })).expanded === String(expanded),
          { timeoutMs: 10_000, label: `Settings project menu ${expanded ? "open" : "closed"}` },
        )
      // Switch the active project from Settings while the chat stays mounted.
      const switchProject = async (session) => {
        await audit.click("Settings")
        await audit.wait('Boolean(document.querySelector("[data-settings-view]"))', "Settings view")
        await audit.page("Agents")
        await waitProjectMenu(false)
        await audit.click("Switch project")
        await waitProjectMenu(true)
        const option = (await audit.all()).controls.find(
          (control) => control.role === "menuitemradio" && mentionsPath(control.name, session.directory),
        )
        if (!option) throw new Error(`Missing Settings project target for ${session.directory}`)
        await audit.click(option.name, { role: "menuitemradio" })
        await waitProjectMenu(false)
        await audit.click("Close settings")
        await audit.wait('!document.querySelector("[data-settings-view]")', "settings closed")
      }
      // Give in-flight reads time to settle, then watch longer than one external
      // session poll interval (3s) for transcript reads against the new project.
      const assertNoCrossDirectoryReads = async (session) => {
        await new Promise((resolve) => setTimeout(resolve, 1_500))
        responses.length = 0
        await new Promise((resolve) => setTimeout(resolve, 4_500))
        const crossDirectory = responses.filter((entry) => {
          const url = new URL(entry.url)
          return (
            decodeURIComponent(url.pathname).split("/").includes(session.id) &&
            !pathForms(session.directory).includes(url.searchParams.get("directory") ?? "") &&
            (entry.status === 404 || entry.status === 409)
          )
        })
        if (crossDirectory.length) {
          throw new Error(
            `Wrong project polled ${session.id} through its own directory: ${JSON.stringify(crossDirectory.slice(0, 3))}`,
          )
        }
      }

      await switchProject(sessionB)
      // The old conversation must not remain selected in the new project.
      await audit.wait(
        `!document.body.innerText.includes(${JSON.stringify(markerA)})`,
        "stale project A conversation cleared",
      )
      await capture("after-switch")
      await audit.click((await attentionControl(sessionB)).name, { role: "button" })
      await audit.wait(`document.body.innerText.includes(${JSON.stringify(markerB)})`, "project B conversation")
      await capture("project-b-open")
      await assertNoCrossDirectoryReads(sessionA)

      // Round trip: switch back while project B's conversation is selected.
      await switchProject(sessionA)
      await audit.wait(
        `!document.body.innerText.includes(${JSON.stringify(markerB)})`,
        "stale project B conversation cleared",
      )
      const markerAVisible = await session.evaluate(
        `document.body.innerText.includes(${JSON.stringify(markerA)})`,
      )
      if (!markerAVisible) await openSessionA()
      await assertNoCrossDirectoryReads(sessionB)
      await capture("session-reopened")

      const receipt = {
        sessions: { a: sessionA.id, b: sessionB.id },
        directories: { a: sessionA.directory, b: sessionB.directory },
        responses,
        allResponses,
      }
      if (args.artifacts) {
        await fs.mkdir(args.artifacts, { recursive: true })
        await fs.writeFile(path.join(args.artifacts, "receipt.json"), JSON.stringify(receipt, null, 2))
      }
      return {
        name: "project-switch-session",
        ok: true,
        detail: "Switching projects clears a session from another project and stops cross-directory transcript reads",
      }
    },
  ],
})
for (const line of outcome.lines) console.log(line)
process.exitCode = outcome.ok ? 0 : 1
