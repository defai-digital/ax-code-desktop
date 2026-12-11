import { afterEach, describe, expect, test, vi } from "vitest"

import type { RuntimeAPIs } from "../api/types"
import {
  axCodeClient,
  formatPromptSendError,
  isStreamingSdkRequestUrl,
  pruneExpiredListDirectoryEntries,
  resolveDesktopBaseUrl,
} from "./client"

afterEach(() => {
  axCodeClient.setDirectory(undefined)
  if (typeof window !== "undefined") {
    const runtimeWindow = window as typeof window & {
      __AX_CODE_DESKTOP_DESKTOP_SERVER__?: unknown
      __AX_CODE_DESKTOP_ELECTRON__?: unknown
      __AX_CODE_DESKTOP_RUNTIME_APIS__?: unknown
    }
    delete runtimeWindow.__AX_CODE_DESKTOP_DESKTOP_SERVER__
    delete runtimeWindow.__AX_CODE_DESKTOP_ELECTRON__
    delete runtimeWindow.__AX_CODE_DESKTOP_RUNTIME_APIS__
  }
})

describe("resolveDesktopBaseUrl", () => {
  test("uses the preload loopback bridge when the Electron renderer uses web runtime APIs", () => {
    const runtimeWindow = window as typeof window & {
      __AX_CODE_DESKTOP_DESKTOP_SERVER__?: { origin: string }
      __AX_CODE_DESKTOP_ELECTRON__?: { runtime: string }
      __AX_CODE_DESKTOP_RUNTIME_APIS__?: RuntimeAPIs
    }
    runtimeWindow.__AX_CODE_DESKTOP_DESKTOP_SERVER__ = {
      origin: "http://127.0.0.1:54321",
      axCodePort: null,
      apiPrefix: "/api",
      cliAvailable: true,
    }
    runtimeWindow.__AX_CODE_DESKTOP_ELECTRON__ = { runtime: "electron" }
    runtimeWindow.__AX_CODE_DESKTOP_RUNTIME_APIS__ = {
      runtime: { platform: "web", isDesktop: false },
    } as RuntimeAPIs

    expect(resolveDesktopBaseUrl()).toBe("http://127.0.0.1:54321/api")
  })

  test("ignores an untrusted desktop-server global without a desktop runtime", () => {
    const runtimeWindow = window as typeof window & {
      __AX_CODE_DESKTOP_DESKTOP_SERVER__?: { origin: string }
      __AX_CODE_DESKTOP_RUNTIME_APIS__?: RuntimeAPIs
    }
    runtimeWindow.__AX_CODE_DESKTOP_DESKTOP_SERVER__ = {
      origin: "http://127.0.0.1:54321",
      axCodePort: null,
      apiPrefix: "/api",
      cliAvailable: true,
    }
    runtimeWindow.__AX_CODE_DESKTOP_RUNTIME_APIS__ = {
      runtime: { platform: "web", isDesktop: false },
    } as RuntimeAPIs

    expect(resolveDesktopBaseUrl()).toBeNull()
  })
})

describe("formatPromptSendError", () => {
  test("maps ProviderModelNotFoundError to an actionable message", () => {
    const body = JSON.stringify({
      status: 400,
      errorName: "InvalidRequestError",
      error: {
        data: { providerID: "alibaba-token-plan", modelID: "qwen3.7-plus", suggestions: [] },
        name: "ProviderModelNotFoundError",
      },
    })
    expect(formatPromptSendError(400, body)).toBe(
      "The selected model is no longer available. Please choose another model.",
    )
  })

  test("maps ProviderModelNotFoundError when the error name is at the top level", () => {
    const body = JSON.stringify({ name: "ProviderModelNotFoundError" })
    expect(formatPromptSendError(400, body)).toBe(
      "The selected model is no longer available. Please choose another model.",
    )
  })

  test("maps the real stale-model envelope (details.resource = providerModel)", () => {
    // This is the actual shape ax-code returns for a stale provider/model:
    // Provider.ModelNotFoundError is normalized to InvalidRequestError with
    // details.resource = "providerModel" (server/error.ts), NOT a
    // ProviderModelNotFoundError name.
    const body = JSON.stringify({
      name: "InvalidRequestError",
      message: "Provider model not found",
      status: 400,
      details: { resource: "providerModel" },
    })
    expect(formatPromptSendError(400, body)).toBe(
      "The selected model is no longer available. Please choose another model.",
    )
  })

  test("maps the stale-model envelope by message when details are absent", () => {
    const body = JSON.stringify({ name: "InvalidRequestError", message: "Provider model not found" })
    expect(formatPromptSendError(400, body)).toBe(
      "The selected model is no longer available. Please choose another model.",
    )
  })

  test("falls back to the generic suffix form for other structured 400s", () => {
    const body = JSON.stringify({ name: "InvalidRequestError", message: "Invalid request" })
    expect(formatPromptSendError(400, body)).toBe(`Failed to send message (400): ${body}`)
  })

  test("falls back to the generic suffix form for non-JSON bodies", () => {
    expect(formatPromptSendError(500, "upstream down")).toBe("Failed to send message (500): upstream down")
  })

  test("returns a bare status message when the body is empty", () => {
    expect(formatPromptSendError(400, "")).toBe("Failed to send message (400)")
    expect(formatPromptSendError(400, "   ")).toBe("Failed to send message (400)")
  })
})

describe("axCodeClient directory normalization", () => {
  test("routes prompts and slash commands to the explicit Windows session directory", async () => {
    axCodeClient.setDirectory("C:/projects/other")
    const request = { id: "ses_target", providerID: "provider", modelID: "model", directory: "c:/projects/owner" }
    const urls: URL[] = []
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (url, options) => {
      if (options?.method !== "POST") return Response.json({ status: "ready" })
      urls.push(new URL(String(url)))
      return new Response(null, { status: 204 })
    })

    try {
      await axCodeClient.sendMessage({ ...request, text: "Follow up" })
      await axCodeClient.sendCommand({ ...request, command: "review" })

      expect(urls.map((url) => url.searchParams.get("directory"))).toEqual([
        "C:/projects/owner",
        "C:/projects/owner",
      ])
      expect(axCodeClient.getDirectory()).toBe("C:/projects/other")
    } finally {
      fetchSpy.mockRestore()
    }
  })

  test("preserves Windows drive roots as absolute paths", () => {
    axCodeClient.setDirectory("c:/")

    expect(axCodeClient.getDirectory()).toBe("C:/")

    axCodeClient.setDirectory("C:")

    expect(axCodeClient.getDirectory()).toBe("C:/")
  })

  test("reports Windows drive-root homes as absolute paths", async () => {
    const originalFetch = globalThis.fetch
    globalThis.fetch = async () => new Response("{}", { status: 500 })

    try {
      axCodeClient.setDirectory("c:/")

      await expect(axCodeClient.getSystemInfo()).resolves.toMatchObject({ homeDirectory: "C:/" })
    } finally {
      globalThis.fetch = originalFetch
    }
  })
})

describe("axCodeClient desktop file operations", () => {
  test("passes outside-workspace authorization options to the desktop files API", async () => {
    const createDirectory = vi.fn(async () => ({ success: true, path: "/tmp/approved/project" }))
    const runtimeWindow = window as typeof window & { __AX_CODE_DESKTOP_RUNTIME_APIS__?: RuntimeAPIs }
    runtimeWindow.__AX_CODE_DESKTOP_RUNTIME_APIS__ = {
      runtime: { platform: "desktop", isDesktop: true },
      files: {
        listDirectory: vi.fn(),
        search: vi.fn(),
        createDirectory,
      },
    } as unknown as RuntimeAPIs

    await expect(
      axCodeClient.createDirectory("/tmp/approved/project", { allowOutsideWorkspace: true }),
    ).resolves.toEqual({ success: true, path: "/tmp/approved/project" })

    expect(createDirectory).toHaveBeenCalledWith("/tmp/approved/project", { allowOutsideWorkspace: true })
  })

  test("invalidates cached directory listings after creating a directory", async () => {
    const listDirectory = vi
      .fn()
      .mockResolvedValueOnce({ directory: "/repo", entries: [] })
      .mockResolvedValueOnce({
        directory: "/repo",
        entries: [{ name: "new-folder", path: "/repo/new-folder", isDirectory: true }],
      })
    const createDirectory = vi.fn(async () => ({ success: true, path: "/repo/new-folder" }))
    const runtimeWindow = window as typeof window & { __AX_CODE_DESKTOP_RUNTIME_APIS__?: RuntimeAPIs }
    runtimeWindow.__AX_CODE_DESKTOP_RUNTIME_APIS__ = {
      runtime: { platform: "desktop", isDesktop: true },
      files: {
        listDirectory,
        search: vi.fn(),
        createDirectory,
      },
    } as unknown as RuntimeAPIs

    await expect(axCodeClient.listLocalDirectory("/repo")).resolves.toEqual([])
    await expect(axCodeClient.listLocalDirectory("/repo")).resolves.toEqual([])
    expect(listDirectory).toHaveBeenCalledTimes(1)

    await expect(axCodeClient.createDirectory("/repo/new-folder")).resolves.toEqual({
      success: true,
      path: "/repo/new-folder",
    })

    await expect(axCodeClient.listLocalDirectory("/repo")).resolves.toEqual([
      { name: "new-folder", path: "/repo/new-folder", isDirectory: true, isFile: false, isSymbolicLink: false },
    ])
    expect(listDirectory).toHaveBeenCalledTimes(2)
  })
})

describe("sdk request deadlines", () => {
  test("classifies only the event feed as a stream", () => {
    expect(isStreamingSdkRequestUrl("http://127.0.0.1:4096/global/event")).toBe(true)
    expect(isStreamingSdkRequestUrl("http://127.0.0.1:4096/api/global/event?directory=%2Frepo")).toBe(true)
    expect(isStreamingSdkRequestUrl("http://127.0.0.1:4096/session/ses_1")).toBe(false)
    expect(isStreamingSdkRequestUrl("http://127.0.0.1:4096/app/agents")).toBe(false)
  })

  test("hands every non-streaming SDK request an abort signal", async () => {
    // Without a deadline a stalled connection left permission replies and list
    // refreshes pending forever.
    const originalFetch = globalThis.fetch
    const signals: Array<AbortSignal | undefined> = []
    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      signals.push(init?.signal ?? undefined)
      return new Response(JSON.stringify([]), { status: 200, headers: { "content-type": "application/json" } })
    }) as typeof fetch

    try {
      await axCodeClient.listAgents()

      expect(signals).toHaveLength(1)
      expect(signals[0]).toBeInstanceOf(AbortSignal)
    } finally {
      globalThis.fetch = originalFetch
    }
  })
})

describe("scoped client cache", () => {
  test("evicts the oldest scoped client instead of keeping one per directory forever", () => {
    // Every worktree directory the app ever touched used to keep its client for
    // the whole process lifetime.
    const first = axCodeClient.getScopedApiClient("/tmp/scoped-cache-0")
    expect(axCodeClient.getScopedApiClient("/tmp/scoped-cache-0")).toBe(first)

    for (let index = 1; index <= 120; index += 1) {
      axCodeClient.getScopedApiClient(`/tmp/scoped-cache-${index}`)
    }

    expect(axCodeClient.getScopedApiClient("/tmp/scoped-cache-0")).not.toBe(first)
    // The most recent one is still cached.
    const latest = axCodeClient.getScopedApiClient("/tmp/scoped-cache-120")
    expect(axCodeClient.getScopedApiClient("/tmp/scoped-cache-120")).toBe(latest)
  })
})

describe("withDirectory queue resilience", () => {
  test("keeps the scoped project when the user selects it during an in-flight operation", async () => {
    const previousDirectory = axCodeClient.getDirectory()
    const entered = Promise.withResolvers<void>()
    const release = Promise.withResolvers<void>()
    axCodeClient.setDirectory("/old-project")
    const scoped = axCodeClient.withDirectory("/scoped-project", async () => {
      entered.resolve()
      await release.promise
    })

    try {
      await entered.promise
      axCodeClient.setDirectory("/scoped-project")
      release.resolve()
      await scoped
      expect(axCodeClient.getDirectory()).toBe("/scoped-project")
    } finally {
      axCodeClient.setDirectory(previousDirectory)
    }
  })

  test("a project switch made while a scoped call runs is not rolled back", async () => {
    axCodeClient.setDirectory("/old-project")
    let release = () => {}
    const gate = new Promise<void>((resolve) => {
      release = () => resolve()
    })

    const scoped = axCodeClient.withDirectory("/scoped-project", async () => {
      expect(axCodeClient.getDirectory()).toBe("/scoped-project")
      await gate
      return "done"
    })

    // The user switches project while the scoped call is still in flight.
    axCodeClient.setDirectory("/new-project")
    release()
    await expect(scoped).resolves.toBe("done")

    expect(axCodeClient.getDirectory()).toBe("/new-project")
    axCodeClient.setDirectory(undefined)
  })

  test("serializes three concurrent callers instead of letting two waiters run side by side", async () => {
    // A, B and C overlap: B and C both wait on A's entry. The slot must chain
    // (C queues behind B), otherwise B and C resume together, overwrite each
    // other's directory, and restore stale values.
    const executionOrder: string[] = []
    let concurrent = 0
    let maxConcurrent = 0
    const run = (name: string, directory: string, gate?: Promise<void>) =>
      axCodeClient.withDirectory(directory, async () => {
        concurrent += 1
        maxConcurrent = Math.max(maxConcurrent, concurrent)
        try {
          expect(axCodeClient.getDirectory()).toBe(directory)
          if (gate) await gate
          await new Promise((resolve) => setTimeout(resolve, 0))
          expect(axCodeClient.getDirectory()).toBe(directory)
          executionOrder.push(name)
          return name
        } finally {
          concurrent -= 1
        }
      })

    let releaseA = () => {}
    const gateA = new Promise<void>((resolve) => {
      releaseA = () => resolve()
    })
    try {
      const a = run("a", "/proj-a", gateA)
      const b = run("b", "/proj-b")
      const c = run("c", "/proj-c")
      releaseA()

      await expect(Promise.all([a, b, c])).resolves.toEqual(["a", "b", "c"])
      expect(executionOrder).toEqual(["a", "b", "c"])
      expect(maxConcurrent).toBe(1)
    } finally {
      releaseA()
      axCodeClient.setDirectory(undefined)
    }
  })

  test("a hung directory-scoped call fails its waiter instead of running beside it", async () => {
    // Two contexts must never run at once: `fn` reads the shared current
    // directory, so a second run would send the first run's remaining requests
    // to the wrong project. The waiter fails fast instead.
    vi.useFakeTimers()
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    try {
      let resolveHung = () => {}
      const hung = axCodeClient.withDirectory(
        "/a",
        () =>
          new Promise<string>((resolve) => {
            resolveHung = () => resolve("first")
          }),
      )
      let secondRan = false
      const second = axCodeClient.withDirectory("/b", async () => {
        secondRan = true
        return "second"
      })
      // Attach the rejection expectation before the timer fires so the refusal is
      // never an unhandled rejection.
      const secondRejected = expect(second).rejects.toThrow(/Timed out waiting for another directory-scoped request/)

      // Before the safety timeout the second call is still queued behind the hang.
      await Promise.resolve()
      expect(secondRan).toBe(false)

      await vi.advanceTimersByTimeAsync(60_001)

      await secondRejected
      expect(secondRan).toBe(false)

      // Once the stalled call finally settles the context is free again.
      resolveHung()
      await hung
      await expect(axCodeClient.withDirectory("/c", async () => "third")).resolves.toBe("third")
    } finally {
      warn.mockRestore()
      vi.useRealTimers()
      axCodeClient.setDirectory(undefined)
    }
  })

  test("a timed-out waiter does not free the context for the next caller while the owner runs", async () => {
    vi.useFakeTimers()
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    try {
      let releaseOwner = () => {}
      let ownerFinished = false
      const owner = axCodeClient.withDirectory(
        "/a",
        () =>
          new Promise<string>((resolve) => {
            releaseOwner = () => {
              ownerFinished = true
              resolve("owner")
            }
          }),
      )
      const second = axCodeClient.withDirectory("/b", async () => "second")
      const secondRejected = expect(second).rejects.toThrow(/Timed out waiting for another directory-scoped request/)
      await vi.advanceTimersByTimeAsync(60_001)
      await secondRejected

      // The owner is still executing; the next caller must queue behind it. The timed-out
      // waiter used to clear the slot it never held, so this call ran beside the owner and
      // could overwrite its directory context.
      let thirdRan = false
      const third = axCodeClient.withDirectory("/c", async () => {
        thirdRan = true
        return "third"
      })
      await Promise.resolve()
      expect(thirdRan).toBe(false)
      expect(ownerFinished).toBe(false)

      releaseOwner()
      await expect(owner).resolves.toBe("owner")
      await expect(third).resolves.toBe("third")
      expect(thirdRan).toBe(true)
    } finally {
      warn.mockRestore()
      vi.useRealTimers()
      axCodeClient.setDirectory(undefined)
    }
  })
})

describe("directory listing cache", () => {
  test("drops expired listings so browsing does not keep every directory in memory", () => {
    const cache = new Map([
      ["/repo/src|false", { entries: [], expiresAt: 1_000 }],
      ["/repo/app|false", { entries: [], expiresAt: 5_000 }],
    ])

    pruneExpiredListDirectoryEntries(cache, 2_000)

    expect(Array.from(cache.keys())).toEqual(["/repo/app|false"])
    // An entry expiring exactly at the cutoff counts as expired, matching the cache read.
    pruneExpiredListDirectoryEntries(cache, 5_000)
    expect(cache.size).toBe(0)
  })
})

describe("archived-history deletion transport", () => {
  afterEach(() => vi.unstubAllGlobals())

  test("uses a directory-independent route with the standard request deadline", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response("true", { status: 200, headers: { "content-type": "application/json" } }))
    vi.stubGlobal("fetch", fetchMock)
    axCodeClient.setDirectory("/retired/project")
    await expect(axCodeClient.deleteArchivedSession("ses_history")).resolves.toMatchObject({ data: true })
    const [request, options] = fetchMock.mock.calls[0]
    expect(request.url).toContain("/global/session/ses_history/archived")
    expect(request.url).not.toContain("directory=")
    expect(request.method).toBe("DELETE")
    expect(options).toMatchObject({ signal: expect.any(AbortSignal) })
  })

  test("preserves a conflict response instead of turning it into success", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response(JSON.stringify({ message: "Active descendant" }), { status: 409 })),
    )
    await expect(axCodeClient.deleteArchivedSession("ses_history")).resolves.toMatchObject({
      error: { message: "Active descendant" },
      response: { status: 409 },
    })
  })

  test("preserves transport failure as a rejected operation", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Network unavailable")))
    await expect(axCodeClient.deleteArchivedSession("ses_history")).rejects.toThrow("Network unavailable")
  })

  test("rejects a malformed success acknowledgement", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("{}", { status: 200 })))
    await expect(axCodeClient.deleteArchivedSession("ses_history")).rejects.toThrow("no success acknowledgement")
  })
})

describe("explicit isolation scope and write ordering", () => {
  afterEach(() => vi.restoreAllMocks())

  test("missing directory cannot inherit a temporary directory context", async () => {
    const write = vi.spyOn(axCodeClient.getSdkClient().isolation, "set")
    axCodeClient.setDirectory("/other-project")
    await expect(axCodeClient.setIsolation("full-access", null)).resolves.toBeNull()
    await expect(axCodeClient.setIsolation("full-access", "  ")).resolves.toBeNull()
    expect(write).not.toHaveBeenCalled()
  })

  test("same-directory writes serialize while other directories proceed", async () => {
    let release = () => {}
    const gate = new Promise<void>((resolve) => { release = resolve })
    const calls: string[] = []
    const sdk = axCodeClient.getSdkClient()
    const write = vi.spyOn(sdk.isolation, "set").mockImplementation((async (input: Parameters<typeof sdk.isolation.set>[0]) => {
      calls.push(`${input?.directory}:${input?.mode}`)
      if (input?.directory === "/a" && input.mode === "full-access") await gate
      return { data: { mode: input?.mode ?? "workspace-write", network: true } } as Awaited<ReturnType<typeof sdk.isolation.set>>
    }) as typeof sdk.isolation.set)
    const first = axCodeClient.setIsolation("full-access", "/a")
    const second = axCodeClient.setIsolation("read-only", "/a")
    await axCodeClient.setIsolation("workspace-write", "/b")
    const beforeRelease = [...calls]
    release()
    await Promise.all([first, second])
    expect(beforeRelease).toEqual(["/a:full-access", "/b:workspace-write"])
    expect(write).toHaveBeenCalledTimes(3)
    expect(calls.at(-1)).toBe("/a:read-only")
  })
})


test("directory listing cache keeps literal roots and returned POSIX backslashes distinct", async () => {
  const listDirectory = vi.fn(async (directory: string) => ({
    entries: [{ name: "back\\slash.txt", path: `${directory}/back\\slash.txt`, isDirectory: false }],
  }))
  window.__AX_CODE_DESKTOP_RUNTIME_APIS__ = {
    runtime: { platform: "desktop", isDesktop: true }, files: { listDirectory },
  } as unknown as RuntimeAPIs
  const plain = "/literal-cache/repo"
  const spaced = `${plain} `
  expect((await axCodeClient.listLocalDirectory(plain))[0].path).toBe(`${plain}/back\\slash.txt`)
  expect((await axCodeClient.listLocalDirectory(spaced))[0].path).toBe(`${spaced}/back\\slash.txt`)
  await axCodeClient.listLocalDirectory(plain)
  expect(listDirectory.mock.calls.map(([directory]) => directory)).toEqual([plain, spaced])
})

describe("explicit-directory requests", () => {
  test("name the same normalized directory in the query or body as in the scoped client's header", async () => {
    // withDirectory used to normalize; a raw trailing slash in the query while the header carried the normalized path
    // could make the runtime answer for another directory key than the header names.
    const originalFetch = globalThis.fetch
    const perRequest: string[][] = []
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = input instanceof Request ? input : new Request(String(input), init)
      const url = new URL(request.url)
      const seen: string[] = []
      const queryDirectory = url.searchParams.get("directory")
      if (queryDirectory) seen.push(queryDirectory)
      request.headers.forEach((value, name) => {
        if (name.toLowerCase().includes("directory")) seen.push(decodeURIComponent(value))
      })
      if (request.method === "POST") {
        const body = (await request.clone().json().catch(() => ({}))) as { directory?: string }
        if (body.directory) seen.push(body.directory)
        perRequest.push(seen)
        return new Response(JSON.stringify({ id: "ses_1" }), { status: 200, headers: { "content-type": "application/json" } })
      }
      perRequest.push(seen)
      const payload = url.pathname.endsWith("/config/providers") ? { providers: [], default: {} } : []
      return new Response(JSON.stringify(payload), { status: 200, headers: { "content-type": "application/json" } })
    }) as typeof fetch

    try {
      // An explicit directory wins over the shared current one, which it must neither use nor move.
      axCodeClient.setDirectory("/repo/active")
      await axCodeClient.listAgents("/repo/explicit/")
      await axCodeClient.getProviders("/repo/explicit/")
      await axCodeClient.createSessionInDirectory("/repo/explicit/")
      await axCodeClient.listCommands("/repo/explicit/")

      expect(perRequest).toHaveLength(4)
      for (const seen of perRequest) {
        expect(seen.length).toBeGreaterThan(0)
        expect(new Set(seen)).toEqual(new Set(["/repo/explicit"]))
      }
      expect(axCodeClient.getDirectory()).toBe("/repo/active")
    } finally {
      globalThis.fetch = originalFetch
    }
  })
})
