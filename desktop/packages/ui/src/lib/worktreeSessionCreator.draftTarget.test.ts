import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"

type Draft = {
  open: boolean
  directoryOverride: string | null
  pendingWorktreeRequestId?: string | null
  bootstrapPendingDirectory?: string | null
  preserveDirectoryOverride?: boolean
  selectedProjectId?: string | null
}

const h = vi.hoisted(() => {
  const state = {
    draft: null as unknown as Draft,
    directory: "/repo",
    activeProject: { id: "proj_1", path: "/repo" },
    draftRevision: 0,
    currentSessionId: null as string | null,
  }
  const worktree: { resolve: (value: { path: string }) => void; reject: (error: Error) => void } = {
    resolve: () => {},
    reject: () => {},
  }
  return {
    state,
    worktree,
    checkIsGitRepository: vi.fn(async () => true),
    createForegroundSession: vi.fn<(title: undefined, directory: string) => Promise<{ id: string } | null>>(),
    createBackgroundSession:
      vi.fn<(title: undefined, directory: string, parent: null, shouldSelect: () => boolean) => Promise<{ id: string } | null>>(),
    setWorktreeMetadata: vi.fn(),
    setAgent: vi.fn(),
    setCurrentVariant: vi.fn(),
    saveSessionAgentSelection: vi.fn(),
    saveSessionModelSelection: vi.fn(),
    saveAgentModelForSession: vi.fn(),
    saveAgentModelVariantForSession: vi.fn(),
    overrideNewSessionDraftTarget: vi.fn((options: Partial<Draft>) => {
      state.draft = { ...state.draft, ...options }
    }),
    openNewSessionDraft: vi.fn((options: Partial<Draft>) => {
      state.draft = { open: true, directoryOverride: null, ...options }
    }),
    setDirectory: vi.fn((directory: string) => {
      state.directory = directory
    }),
    resolvePendingDraftWorktreeRequest: vi.fn<(id: string, directory: string) => void>(),
    rejectPendingDraftWorktreeRequest: vi.fn<(id: string, error: Error) => void>(),
    resolvePendingDraftWorktreeTarget: vi.fn((requestId: string, directory: string | null) => {
      if (state.draft.pendingWorktreeRequestId !== requestId) return
      state.draft = { ...state.draft, pendingWorktreeRequestId: null, directoryOverride: directory }
    }),
    setDraftBootstrapPendingDirectory: vi.fn((directory: string | null) => {
      state.draft = { ...state.draft, bootstrapPendingDirectory: directory }
    }),
    createWorktreeWithDefaults: vi.fn(
      () =>
        new Promise<{ path: string }>((resolve, reject) => {
          worktree.resolve = resolve
          worktree.reject = reject
        }),
    ),
  }
})

vi.mock("@/components/ui", () => ({
  toast: { error: vi.fn(), success: vi.fn(), warning: vi.fn(), message: vi.fn() },
}))
vi.mock("@/lib/gitApi", () => ({
  checkIsGitRepository: h.checkIsGitRepository,
  previewGitWorktree: async () => ({ path: "/repo/.worktrees/preview" }),
}))
vi.mock("@/stores/useProjectsStore", () => ({
  useProjectsStore: {
    getState: () => ({
      getActiveProject: () => h.state.activeProject,
      projects: [h.state.activeProject, { id: "proj_1", path: "/repo" }],
    }),
  },
}))
vi.mock("@/sync/session-ui-store", () => ({
  getNewSessionDraftRevision: () => h.state.draftRevision,
  useSessionUIStore: {
    getState: () => ({
      newSessionDraft: h.state.draft,
      currentSessionId: h.state.currentSessionId,
      createSession: h.createForegroundSession,
      setWorktreeMetadata: h.setWorktreeMetadata,
      overrideNewSessionDraftTarget: h.overrideNewSessionDraftTarget,
      openNewSessionDraft: h.openNewSessionDraft,
      resolvePendingDraftWorktreeTarget: h.resolvePendingDraftWorktreeTarget,
      setDraftBootstrapPendingDirectory: h.setDraftBootstrapPendingDirectory,
    }),
  },
}))
vi.mock("@/sync/session-actions", () => ({ createSession: h.createBackgroundSession }))
vi.mock("@/stores/useConfigStore", () => ({
  useConfigStore: {
    getState: () => ({
      settingsDefaultAgent: h.state.activeProject.id === "proj_1" ? "plan" : "build",
      settingsDefaultModel: "provider/model",
      settingsDefaultVariant: "high",
      providers: [{ id: "provider", models: [{ id: "model", variants: { high: {} } }] }],
      getModelMetadata: () => ({}),
      setAgent: h.setAgent,
      setCurrentVariant: h.setCurrentVariant,
    }),
  },
}))
vi.mock("@/stores/useAgentsStore", () => ({
  useAgentsStore: { getState: () => ({ getVisibleAgents: () => [{ name: "plan" }, { name: "build" }] }) },
}))
vi.mock("@/sync/selection-store", () => ({
  useSelectionStore: {
    getState: () => ({
      saveSessionAgentSelection: h.saveSessionAgentSelection,
      saveSessionModelSelection: h.saveSessionModelSelection,
      saveAgentModelForSession: h.saveAgentModelForSession,
      saveAgentModelVariantForSession: h.saveAgentModelVariantForSession,
    }),
  },
}))
vi.mock("@/stores/useDirectoryStore", () => ({
  useDirectoryStore: { getState: () => ({ setDirectory: h.setDirectory, currentDirectory: h.state.directory }) },
}))
vi.mock("@/lib/git/branchNameGenerator", () => ({ generateBranchName: () => "calm-river" }))
vi.mock("@/lib/worktrees/worktreeStatus", () => ({ getRootBranch: vi.fn() }))
vi.mock("@/lib/openchamberConfig", () => ({ getWorktreeSetupCommands: async () => [] }))
vi.mock("@/lib/worktrees/worktreeManager", () => ({ removeProjectWorktree: vi.fn() }))
vi.mock("@/lib/worktrees/worktreeCreate", () => ({ createWorktreeWithDefaults: h.createWorktreeWithDefaults }))
vi.mock("@/lib/worktrees/pendingDraftWorktree", () => ({
  createPendingDraftWorktreeRequest: () => "worktree_req_1",
  rejectPendingDraftWorktreeRequest: h.rejectPendingDraftWorktreeRequest,
  resolvePendingDraftWorktreeRequest: h.resolvePendingDraftWorktreeRequest,
}))

const { createWorktreeDraft, createWorktreeSessionForNewBranch } = await import("./worktreeSessionCreator")

const CREATED = "/repo/.worktrees/calm-river"

const startDraftAndWaitForCreate = async () => {
  const pending = createWorktreeDraft()
  await vi.waitFor(() => expect(h.createWorktreeWithDefaults).toHaveBeenCalledOnce())
  // Wrapped: an async function returning the promise itself would make the caller wait for the creation to finish.
  return { pending }
}

describe("instant worktree draft target", () => {
  beforeEach(() => {
    h.state.directory = "/repo"
    h.state.activeProject = { id: "proj_1", path: "/repo" }
    h.state.draftRevision = 0
    h.state.currentSessionId = null
    h.state.draft = { open: true, directoryOverride: "/repo", pendingWorktreeRequestId: null }
    h.overrideNewSessionDraftTarget.mockClear()
    h.openNewSessionDraft.mockClear()
    h.setDirectory.mockClear()
    h.resolvePendingDraftWorktreeRequest.mockClear()
    h.createWorktreeWithDefaults.mockReset()
  })

  afterEach(() => {
    vi.clearAllMocks()
  })

  test("points the draft that still waits on the request at the created worktree", async () => {
    const { pending } = await startDraftAndWaitForCreate()
    h.worktree.resolve({ path: CREATED })

    await expect(pending).resolves.toBe(CREATED)
    expect(h.resolvePendingDraftWorktreeRequest).toHaveBeenCalledWith("worktree_req_1", CREATED)
    expect(h.state.draft).toMatchObject({ directoryOverride: CREATED, pendingWorktreeRequestId: null })
    expect(h.setDirectory).toHaveBeenLastCalledWith(CREATED)
  })

  test("does not replace a new draft opened while the repository check was pending", async () => {
    const repoCheck = Promise.withResolvers<boolean>()
    h.checkIsGitRepository.mockReturnValueOnce(repoCheck.promise)
    const pending = createWorktreeDraft()

    h.state.draft = { open: true, directoryOverride: "/repo", pendingWorktreeRequestId: null }
    h.state.draftRevision += 1
    repoCheck.resolve(true)
    // A stale start would otherwise wait on the queued create mock before the assertion.
    h.createWorktreeWithDefaults.mockRejectedValueOnce(new Error("unexpected worktree create"))

    await expect(pending).resolves.toBeNull()
    expect(h.createWorktreeWithDefaults).not.toHaveBeenCalled()
    expect(h.overrideNewSessionDraftTarget).not.toHaveBeenCalled()
  })

  test("leaves a draft that moved to another request where it now points", async () => {
    // Writing the old worktree back undid the move, and a send waiting on the old request then took that worktree as
    // its own target and created its session there.
    const { pending } = await startDraftAndWaitForCreate()
    h.state.draft = { open: true, directoryOverride: "/repo/other", pendingWorktreeRequestId: "worktree_req_2" }
    h.worktree.resolve({ path: CREATED })

    await expect(pending).resolves.toBe(CREATED)
    // The waiting send is still released; it decides for itself that its target changed.
    expect(h.resolvePendingDraftWorktreeRequest).toHaveBeenCalledWith("worktree_req_1", CREATED)
    expect(h.state.draft).toMatchObject({ directoryOverride: "/repo/other", pendingWorktreeRequestId: "worktree_req_2" })
    expect(h.setDirectory).not.toHaveBeenCalledWith(CREATED)
  })

  test("leaves a closed draft closed", async () => {
    const { pending } = await startDraftAndWaitForCreate()
    h.state.draft = { open: false, directoryOverride: null, pendingWorktreeRequestId: null }
    h.worktree.resolve({ path: CREATED })

    await pending
    expect(h.state.draft).toMatchObject({ open: false, directoryOverride: null })
    expect(h.setDirectory).not.toHaveBeenCalledWith(CREATED)
  })

  test("a failed create releases a send waiting on its request even after the draft closed", async () => {
    // The draft no longer names the request, so reading it off the draft left that send waiting forever.
    const { pending } = await startDraftAndWaitForCreate()
    h.state.draft = { open: false, directoryOverride: null, pendingWorktreeRequestId: null }
    h.worktree.reject(new Error("git worktree add failed"))

    await expect(pending).resolves.toBeNull()
    expect(h.rejectPendingDraftWorktreeRequest).toHaveBeenCalledWith("worktree_req_1", expect.any(Error))
  })

  test("a failed create leaves the request a draft moved to alone", async () => {
    const { pending } = await startDraftAndWaitForCreate()
    h.state.draft = {
      open: true,
      directoryOverride: "/repo/other",
      pendingWorktreeRequestId: "worktree_req_2",
      bootstrapPendingDirectory: "/repo/.worktrees/other",
    }
    h.worktree.reject(new Error("git worktree add failed"))

    await expect(pending).resolves.toBeNull()
    expect(h.rejectPendingDraftWorktreeRequest).toHaveBeenCalledWith("worktree_req_1", expect.any(Error))
    expect(h.rejectPendingDraftWorktreeRequest).not.toHaveBeenCalledWith("worktree_req_2", expect.anything())
    expect(h.state.draft).toMatchObject({
      pendingWorktreeRequestId: "worktree_req_2",
      bootstrapPendingDirectory: "/repo/.worktrees/other",
    })
  })

  test("a failed create restores the draft's prior target and unlocks its pickers", async () => {
    h.state.directory = "/repo/previous"
    h.state.draft = { open: true, directoryOverride: "/repo/previous", selectedProjectId: "proj_1" }
    const { pending } = await startDraftAndWaitForCreate()

    h.worktree.reject(new Error("git worktree add failed"))

    await expect(pending).resolves.toBeNull()
    expect(h.state.draft).toMatchObject({
      directoryOverride: "/repo/previous",
      selectedProjectId: "proj_1",
      pendingWorktreeRequestId: null,
      bootstrapPendingDirectory: null,
      preserveDirectoryOverride: false,
    })
    expect(h.state.directory).toBe("/repo/previous")
  })

  test("a failed create keeps a newer request that uses the same preview path", async () => {
    const { pending } = await startDraftAndWaitForCreate()
    const preview = "/repo/.worktrees/preview"
    const newerDraft = { ...h.state.draft, pendingWorktreeRequestId: "worktree_req_2" }
    h.state.draft = newerDraft

    h.worktree.reject(new Error("git worktree add failed"))

    await expect(pending).resolves.toBeNull()
    expect(h.state.draft).toBe(newerDraft)
    expect(h.state.directory).toBe(preview)
  })

  test("creates the branch session in the background if the user leaves during worktree creation", async () => {
    h.createBackgroundSession.mockResolvedValueOnce({ id: "ses_created" })
    const pending = createWorktreeSessionForNewBranch("/repo", "calm-river")
    await vi.waitFor(() => expect(h.createWorktreeWithDefaults).toHaveBeenCalledOnce())
    h.state.activeProject = { id: "proj_2", path: "/other" }
    h.state.directory = "/other"
    h.state.currentSessionId = "ses_other"
    h.worktree.resolve({ path: CREATED })

    await expect(pending).resolves.toEqual({ id: "ses_created", branch: "calm-river" })
    expect(h.createBackgroundSession).toHaveBeenCalledWith(undefined, CREATED, null, expect.any(Function))
    expect(h.createBackgroundSession.mock.calls[0][3]()).toBe(false)
    expect(h.createForegroundSession).not.toHaveBeenCalled()
    expect(h.setWorktreeMetadata).toHaveBeenCalledWith("ses_created", expect.objectContaining({ path: CREATED }))
    expect(h.saveSessionAgentSelection).toHaveBeenCalledWith("ses_created", "plan")
    expect(h.saveSessionModelSelection).toHaveBeenCalledWith("ses_created", "provider", "model")
    expect(h.saveAgentModelVariantForSession).toHaveBeenCalledWith("ses_created", "plan", "provider", "model", "high")
    expect(h.setAgent).not.toHaveBeenCalled()
    expect(h.setCurrentVariant).not.toHaveBeenCalled()
    expect(h.setDirectory).not.toHaveBeenCalled()
    expect(h.state.directory).toBe("/other")
  })

  test("keeps the new project selected if the user leaves while the branch session is being created", async () => {
    const request = Promise.withResolvers<{ id: string }>()
    h.createForegroundSession.mockReturnValueOnce(request.promise)
    const pending = createWorktreeSessionForNewBranch("/repo", "calm-river")
    await vi.waitFor(() => expect(h.createWorktreeWithDefaults).toHaveBeenCalledOnce())
    h.worktree.resolve({ path: CREATED })
    await vi.waitFor(() => expect(h.createForegroundSession).toHaveBeenCalledWith(undefined, CREATED))
    h.state.activeProject = { id: "proj_2", path: "/other" }
    h.state.directory = "/other"
    h.state.currentSessionId = "ses_other"
    request.resolve({ id: "ses_created" })

    await expect(pending).resolves.toEqual({ id: "ses_created", branch: "calm-river" })
    expect(h.setWorktreeMetadata).toHaveBeenCalledWith("ses_created", expect.objectContaining({ path: CREATED }))
    expect(h.setDirectory).not.toHaveBeenCalled()
    expect(h.state.directory).toBe("/other")
  })
})
