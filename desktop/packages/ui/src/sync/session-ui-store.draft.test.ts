import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"

const createSessionAction = vi.fn()

vi.mock("./session-actions", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./session-actions")>()
  return {
    ...actual,
    createSession: (...args: unknown[]) => createSessionAction(...args),
    optimisticSend: (input: { send: (messageId: string) => Promise<void> }) => input.send("msg_optimistic"),
  }
})

const { useSessionUIStore, getNewSessionDraftRevision } = await import("./session-ui-store")
const { useCommandsStore } = await import("@/stores/useCommandsStore")
const { useConfigStore } = await import("@/stores/useConfigStore")
const { axCodeClient } = await import("@/lib/ax-code/client")
const { useSessionFoldersStore } = await import("@/stores/useSessionFoldersStore")
const { useDirectoryStore } = await import("@/stores/useDirectoryStore")

// The composer's submit: the mode its chip showed travels with the send.
const composerSend = (content: string, workMode?: "agent" | "council" | "arena") =>
  useSessionUIStore
    .getState()
    .sendMessage(
      content,
      "claude-code",
      "claude-fable-5-2",
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      { workMode },
    )

const draft = () => ({
  open: true,
  title: "compose",
  directoryOverride: "/proj-b",
  bootstrapPendingDirectory: "/proj-b",
  selectedProjectId: "proj-b",
  targetFolderId: "folder-1",
  parentID: "session-parent",
  syntheticParts: [],
})

describe("createSession draft rollback", () => {
  beforeEach(() => {
    createSessionAction.mockReset()
    useSessionUIStore.setState({
      newSessionDraft: draft() as never,
      currentSessionId: null,
      draftCreateInFlight: false,
      error: null,
    })
  })
  afterEach(() => vi.restoreAllMocks())

  test("puts the draft back when the session could not be created", async () => {
    // The draft carries the project, parent session and folder the user chose and is closed before
    // the request, so losing it sent the retry to whatever directory the app was on instead.
    createSessionAction.mockRejectedValueOnce(new Error("runtime unavailable"))

    await expect(useSessionUIStore.getState().createSession("compose", "/proj-b", "session-parent")).resolves.toBeNull()

    const restored = useSessionUIStore.getState().newSessionDraft
    expect(restored?.open).toBe(true)
    expect(restored?.directoryOverride).toBe("/proj-b")
    expect(restored?.targetFolderId).toBe("folder-1")
    expect(restored?.parentID).toBe("session-parent")
  })

  test("puts the draft back when the create answered without a session", async () => {
    createSessionAction.mockResolvedValueOnce(null)

    await expect(useSessionUIStore.getState().createSession("compose", "/proj-b", "session-parent")).resolves.toBeNull()

    expect(useSessionUIStore.getState().newSessionDraft?.open).toBe(true)
  })

  test("leaves the draft closed once the session exists", async () => {
    createSessionAction.mockResolvedValueOnce({ id: "session-1", directory: "/proj-b" })

    const created = await useSessionUIStore.getState().createSession("compose", "/proj-b", null)

    expect(created?.id).toBe("session-1")
    expect(useSessionUIStore.getState().newSessionDraft?.open).toBeFalsy()
  })

  test("restores the original draft after the chat container auto-opened one during the create", async () => {
    // createSession closes the draft before the request. ChatContainer keeps a generic draft
    // open during the flight so the composer stays mounted, but that auto-open must not move
    // the lifecycle revision: restoreDraft compares against the close's revisionAtStart + 1.
    let rejectCreate!: (error: Error) => void
    createSessionAction.mockReturnValueOnce(
      new Promise((_, reject) => {
        rejectCreate = reject
      }),
    )
    const revisionBefore = getNewSessionDraftRevision()
    const unsubscribe = useSessionUIStore.subscribe((state) => {
      if (!state.draftCreateInFlight) return
      if (!state.currentSessionId && !state.newSessionDraft?.open) {
        useSessionUIStore.getState().openNewSessionDraft({ preserveLifecycleRevision: true })
      }
    })

    try {
      const create = useSessionUIStore.getState().createSession("compose", "/proj-b", "session-parent")
      // The generic draft is open while the request is pending, which keeps the composer
      // available, and the close's +1 is still the current revision.
      expect(useSessionUIStore.getState().newSessionDraft?.open).toBe(true)
      expect(getNewSessionDraftRevision()).toBe(revisionBefore + 1)

      rejectCreate(new Error("runtime unavailable"))
      await expect(create).resolves.toBeNull()
    } finally {
      unsubscribe()
    }

    const restored = useSessionUIStore.getState().newSessionDraft
    expect(restored?.open).toBe(true)
    expect(restored?.directoryOverride).toBe("/proj-b")
    expect(restored?.targetFolderId).toBe("folder-1")
    expect(restored?.parentID).toBe("session-parent")
    expect(restored?.title).toBe("compose")
    expect(getNewSessionDraftRevision()).toBe(revisionBefore + 1)
  })

  test("selecting the created session closes the draft opened during the flight", async () => {
    let resolveCreate!: (value: { id: string; directory: string }) => void
    createSessionAction.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveCreate = resolve
      }),
    )

    const create = useSessionUIStore.getState().createSession("compose", "/proj-b", null)
    useSessionUIStore.getState().openNewSessionDraft({ preserveLifecycleRevision: true })
    expect(useSessionUIStore.getState().newSessionDraft?.open).toBe(true)

    resolveCreate({ id: "session-1", directory: "/proj-b" })
    await expect(create).resolves.toMatchObject({ id: "session-1" })

    useSessionUIStore.getState().setCurrentSession("session-1", "/proj-b")
    expect(useSessionUIStore.getState().newSessionDraft?.open).toBe(false)
  })

  test("does not restore the old draft over one opened while the create was in flight", async () => {
    let resolveCreate!: (value: null) => void
    createSessionAction.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveCreate = resolve
      }),
    )

    const create = useSessionUIStore.getState().createSession("compose", "/proj-b", "session-parent")
    // The user opened another draft while the create was in flight.
    useSessionUIStore.getState().openNewSessionDraft({ directoryOverride: "/proj-c" })
    resolveCreate(null)

    await expect(create).resolves.toBeNull()
    const current = useSessionUIStore.getState().newSessionDraft
    expect(current?.open).toBe(true)
    expect(current?.directoryOverride).toBe("/proj-c")
  })

  test("keeps an explicitly retargeted draft when the original create fails", async () => {
    let resolveCreate!: (value: null) => void
    createSessionAction.mockReturnValueOnce(new Promise((resolve) => {
      resolveCreate = resolve
    }))
    const create = useSessionUIStore.getState().createSession("compose", "/proj-b")
    useSessionUIStore.getState().openNewSessionDraft({ preserveLifecycleRevision: true })
    useSessionUIStore.getState().setNewSessionDraftTarget({ directoryOverride: "/proj-c" }, { force: true })

    resolveCreate(null)
    await expect(create).resolves.toBeNull()
    expect(useSessionUIStore.getState().newSessionDraft).toMatchObject({ open: true, directoryOverride: "/proj-c" })
  })

  test("keeps the newer create in flight when an older one finishes", async () => {
    const firstResponse = Promise.withResolvers<null>()
    const secondResponse = Promise.withResolvers<null>()
    createSessionAction.mockReturnValueOnce(firstResponse.promise).mockReturnValueOnce(secondResponse.promise)
    const first = useSessionUIStore.getState().createSession("first", "/proj-b")
    useSessionUIStore.getState().openNewSessionDraft({ directoryOverride: "/proj-c" })
    const second = useSessionUIStore.getState().createSession("second", "/proj-c")

    firstResponse.resolve(null)
    await first
    expect(useSessionUIStore.getState().draftCreateInFlight).toBe(true)

    secondResponse.resolve(null)
    await second
    expect(useSessionUIStore.getState().draftCreateInFlight).toBe(false)
    expect(useSessionUIStore.getState().newSessionDraft).toMatchObject({ open: true, directoryOverride: "/proj-c" })
  })

  test.each(["/proj-c", "/proj-b"])(
    "switching projects and ending on %s supersedes the pending create's selection",
    async (finalDirectory) => {
      const previousDirectory = useDirectoryStore.getState().currentDirectory
      const response = Promise.withResolvers<void>()
      const select = vi.fn()
      createSessionAction.mockImplementationOnce(async (_title, _directory, _parent, shouldSelect: () => boolean) => {
        await response.promise
        if (shouldSelect()) select()
        return { id: "ses_created", directory: "/proj-b" }
      })
      useDirectoryStore.setState({ currentDirectory: "/proj-b" })

      try {
        const create = useSessionUIStore.getState().createSession("compose", "/proj-b")
        useDirectoryStore.setState({ currentDirectory: "/proj-c" })
        useDirectoryStore.setState({ currentDirectory: finalDirectory })
        response.resolve()
        await expect(create).resolves.toMatchObject({ id: "ses_created" })
        expect(select).not.toHaveBeenCalled()
      } finally {
        useDirectoryStore.setState({ currentDirectory: previousDirectory })
      }
    },
  )

  test("files the created session under its own directory when the draft has no directory override", async () => {
    const add = vi.spyOn(useSessionFoldersStore.getState(), "addSessionToFolder").mockImplementation(() => {})
    const previousDirectory = axCodeClient.getDirectory()
    axCodeClient.setDirectory("/proj-b")
    useSessionUIStore.setState({ lastLoadedDirectory: "/proj-c" })
    createSessionAction.mockResolvedValueOnce({ id: "ses_created", directory: "/proj-b" })

    try {
      await useSessionUIStore.getState().createSession("compose")
      expect(add).toHaveBeenCalledExactlyOnceWith("/proj-b", "folder-1", "ses_created")
    } finally {
      axCodeClient.setDirectory(previousDirectory)
      useSessionUIStore.setState({ lastLoadedDirectory: null })
    }
  })

  test("sends to the created session without replacing a newer draft or taking its agent", async () => {
    let resolveCreate!: (value: { id: string; directory: string }) => void
    createSessionAction.mockReturnValueOnce(new Promise((resolve) => {
      resolveCreate = resolve
    }))
    const activate = vi.spyOn(useConfigStore.getState(), "activateDirectory").mockResolvedValue(undefined)
    const config = useConfigStore.getState()
    const send = vi.spyOn(axCodeClient, "sendMessage").mockResolvedValue("msg_created")
    vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
      Response.json({ status: "ready", error: null }),
    )
    useConfigStore.setState({ activeDirectoryKey: "/proj-b", currentAgentName: "build" })

    try {
      const submit = composerSend("hello", "agent")
      await vi.waitFor(() => expect(createSessionAction).toHaveBeenCalledOnce())
      useSessionUIStore.getState().openNewSessionDraft({ directoryOverride: "/proj-c" })
      useConfigStore.setState({ activeDirectoryKey: "/proj-c", currentAgentName: "plan" })
      activate.mockClear()
      resolveCreate({ id: "ses_created", directory: "/proj-b" })

      await submit
      expect(send).toHaveBeenCalledWith(expect.objectContaining({ id: "ses_created", directory: "/proj-b", agent: "build" }))
      expect(useSessionUIStore.getState().currentSessionId).toBeNull()
      expect(useSessionUIStore.getState().newSessionDraft).toMatchObject({ open: true, directoryOverride: "/proj-c" })
      expect(activate).not.toHaveBeenCalled()
    } finally {
      activate.mockRestore()
      send.mockRestore()
      useConfigStore.setState({ activeDirectoryKey: config.activeDirectoryKey, currentAgentName: config.currentAgentName })
    }
  })

  test("sendMessage rejects a stale draft revision instead of sending to the new draft's target", async () => {
    const revision = getNewSessionDraftRevision()
    useSessionUIStore.getState().openNewSessionDraft({ directoryOverride: "/proj-c" })

    await expect(
      useSessionUIStore
        .getState()
        .sendMessage("hello", "provider", "model", undefined, undefined, undefined, undefined, undefined, undefined, {
          fromNewSessionDraft: true,
          draftRevision: revision,
        }),
    ).rejects.toThrow("Cannot send message without an active session or draft")
    expect(createSessionAction).not.toHaveBeenCalled()
  })

  test("a Council send the model cannot run is refused before the session is created", async () => {
    // The refusal used to come after the create: the draft was gone and an empty session was left.
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null))

    try {
      await expect(composerSend("rate this module", "council")).rejects.toThrow("Council needs a non-CLI model")

      expect(createSessionAction).not.toHaveBeenCalled()
      expect(fetchSpy).not.toHaveBeenCalled()
      expect(useSessionUIStore.getState().newSessionDraft?.open).toBe(true)
      expect(useSessionUIStore.getState().currentSessionId).toBeNull()
      expect(useSessionUIStore.getState().error).toContain("Council needs a non-CLI model")
    } finally {
      fetchSpy.mockRestore()
    }
  })

  test("an explicit /council waits for the command catalog and is refused before the session is created", async () => {
    // With the catalog not loaded yet the refusal used to be left to routeMessage, after the create.
    const listCommands = vi.spyOn(axCodeClient, "listCommands").mockResolvedValue([{ name: "council" }])

    await expect(composerSend("/council rate the API", "agent")).rejects.toThrow("Council needs a non-CLI model")

    expect(listCommands).toHaveBeenCalledExactlyOnceWith("/proj-b")
    expect(createSessionAction).not.toHaveBeenCalled()
    expect(useSessionUIStore.getState().newSessionDraft?.open).toBe(true)
  })

  test("refuses a draft command offered by its target even when the active catalog lacks it", async () => {
    useCommandsStore.setState({ commands: [{ name: "review" }] })
    const list = vi.spyOn(axCodeClient, "listCommands").mockResolvedValue([{ name: "council" }])
    try {
      await expect(composerSend("/council rate the API", "agent")).rejects.toThrow("Council needs a non-CLI model")
      expect(list).toHaveBeenCalledExactlyOnceWith("/proj-b")
      expect(createSessionAction).not.toHaveBeenCalled()
    } finally {
      list.mockRestore()
    }
  })

  test("routes an admitted draft using the catalog that admitted it", async () => {
    const list = vi.spyOn(axCodeClient, "listCommands")
      .mockResolvedValueOnce([{ name: "review" }])
      .mockResolvedValue([{ name: "council" }])
    const send = vi.spyOn(axCodeClient, "sendMessage").mockResolvedValue("msg_created")
    const sendCommand = vi.spyOn(axCodeClient, "sendCommand").mockResolvedValue("msg_created")
    vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
      Response.json({ status: "ready", error: null }),
    )
    createSessionAction.mockResolvedValueOnce({ id: "ses_created", directory: "/proj-b" })

    await composerSend("/council rate the API", "agent")

    expect(list).toHaveBeenCalledExactlyOnceWith("/proj-b")
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ id: "ses_created", text: "/council rate the API" }))
    expect(sendCommand).not.toHaveBeenCalled()
  })

  // A CLI model makes /council wait for the catalog; a catalog without it lets the send go on as plain text.
  const sendWhileCatalogLoads = (duringWait: () => void, options: Record<string, unknown> = {}) => {
    vi.spyOn(axCodeClient, "listCommands").mockImplementation(async () => {
      duringWait()
      return [{ name: "review" }]
    })
    return useSessionUIStore
      .getState()
      .sendMessage(
        "/council rate the API",
        "claude-code",
        "claude-fable-5-2",
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        { workMode: "agent", ...options },
      )
  }

  test("a draft retargeted while the send waited for the command catalog is refused before the create", async () => {
    // No bootstrap directory: it would win over the retargeted directory and keep the send where it was.
    useSessionUIStore.setState({ newSessionDraft: { ...draft(), bootstrapPendingDirectory: null } as never })

    await expect(
      sendWhileCatalogLoads(() =>
        useSessionUIStore.getState().setNewSessionDraftTarget({ directoryOverride: "/proj-c" }, { preserveWorkMode: true }),
      ),
    ).rejects.toThrow("The draft's target changed before the message was sent")

    expect(createSessionAction).not.toHaveBeenCalled()
    // The draft is still open, so "no active draft" would be wrong: the message names what happened.
    expect(useSessionUIStore.getState().error).toBe("The draft's target changed before the message was sent")
  })

  test("a retarget during the catalog wait is reported instead of the old target's work-mode refusal", async () => {
    useSessionUIStore.setState({ newSessionDraft: { ...draft(), bootstrapPendingDirectory: null } as never })
    vi.spyOn(axCodeClient, "listCommands").mockImplementation(async () => {
      useSessionUIStore.getState().setNewSessionDraftTarget({ directoryOverride: "/proj-c" }, { preserveWorkMode: true })
      return [{ name: "council" }]
    })

    await expect(composerSend("/council rate the API", "agent")).rejects.toThrow("The draft's target changed before the message was sent")
    expect(createSessionAction).not.toHaveBeenCalled()
  })

  test("the project filled in for an unchanged directory during the catalog wait is no retarget", async () => {
    useSessionUIStore.setState({
      newSessionDraft: { ...draft(), bootstrapPendingDirectory: null, selectedProjectId: null } as never,
    })
    createSessionAction.mockResolvedValue(null)

    await expect(
      sendWhileCatalogLoads(() =>
        useSessionUIStore.getState().setNewSessionDraftTarget({ projectId: "proj-b" }, { preserveWorkMode: true }),
      ),
    ).rejects.toThrow("Failed to create session")
    expect(createSessionAction).toHaveBeenCalledOnce()
  })

  test("a worktree confirmed gone while the send waited is refused before the create (C UX-03)", async () => {
    useSessionUIStore.setState({
      newSessionDraft: { ...draft(), bootstrapPendingDirectory: null, directoryOverride: "/proj-b/.wt/feature" } as never,
    })

    await expect(
      sendWhileCatalogLoads(() => useSessionUIStore.getState().markDraftTargetLost("/proj-b/.wt/feature")),
    ).rejects.toThrow("Worktree feature is no longer available. Choose where to send.")
    expect(createSessionAction).not.toHaveBeenCalled()
    // Still the same target: the draft was not moved to the root.
    expect(useSessionUIStore.getState().newSessionDraft?.directoryOverride).toBe("/proj-b/.wt/feature")
  })

  test("a draft closed while the send waited for the command catalog is refused as having no target", async () => {
    await expect(
      sendWhileCatalogLoads(() => useSessionUIStore.getState().closeNewSessionDraft()),
    ).rejects.toThrow("Cannot send message without an active session or draft")
    expect(createSessionAction).not.toHaveBeenCalled()
  })

  test("an existing session refuses the same send before the message-sent notification goes out", async () => {
    useSessionUIStore.setState({ newSessionDraft: { open: false } as never, currentSessionId: "session-1" })
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null))

    try {
      await expect(composerSend("compare two plans", "arena")).rejects.toThrow("Arena needs a non-CLI model")

      expect(fetchSpy).not.toHaveBeenCalled()
    } finally {
      fetchSpy.mockRestore()
    }
  })
})

describe("a draft's lost target (C UX-03)", () => {
  const worktree = "/proj-b/.wt/feature"
  beforeEach(() => {
    useSessionUIStore.setState({
      newSessionDraft: { ...draft(), bootstrapPendingDirectory: null, directoryOverride: worktree } as never,
    })
  })
  const lost = () => useSessionUIStore.getState().newSessionDraft?.lostTargetDirectory ?? null

  test("is recorded only for the directory the open draft points at", () => {
    useSessionUIStore.getState().markDraftTargetLost("/proj-b/.wt/other")
    expect(lost()).toBeNull()
    useSessionUIStore.getState().markDraftTargetLost(`${worktree}/`)
    expect(lost()).toBe(worktree)
  })

  test("stays through automatic updates that keep the directory, and clears on an explicit choice", () => {
    const { markDraftTargetLost, setNewSessionDraftTarget } = useSessionUIStore.getState()
    markDraftTargetLost(worktree)
    setNewSessionDraftTarget({ projectId: "proj-b" }, { preserveWorkMode: true })
    expect(lost()).toBe(worktree)
    // Choosing the same worktree again, once it is back, is a person's explicit choice.
    setNewSessionDraftTarget({ directoryOverride: worktree }, { force: true, preserveWorkMode: true })
    expect(lost()).toBeNull()
  })

  test("clears when the draft moves to another directory", () => {
    useSessionUIStore.getState().markDraftTargetLost(worktree)
    useSessionUIStore.getState().setNewSessionDraftTarget({ directoryOverride: "/proj-b" }, { preserveWorkMode: true })
    expect(lost()).toBeNull()
  })

  test("a closed draft records nothing", () => {
    useSessionUIStore.setState({ newSessionDraft: { ...draft(), open: false, directoryOverride: worktree } as never })
    useSessionUIStore.getState().markDraftTargetLost(worktree)
    expect(lost()).toBeNull()
  })
})
