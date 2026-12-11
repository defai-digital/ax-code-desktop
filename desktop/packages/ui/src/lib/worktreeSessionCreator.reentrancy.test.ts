import { afterEach, describe, expect, test, vi } from "vitest"

const { checkIsGitRepositoryMock, getActiveProjectMock, toastErrorMock } = vi.hoisted(() => ({
  checkIsGitRepositoryMock: vi.fn(),
  getActiveProjectMock: vi.fn(),
  toastErrorMock: vi.fn(),
}))

vi.mock("@/components/ui", () => ({
  toast: { error: (...args: unknown[]) => toastErrorMock(...args), success: vi.fn(), warning: vi.fn(), message: vi.fn() },
}))

vi.mock("@/lib/gitApi", () => ({
  checkIsGitRepository: (...args: unknown[]) => checkIsGitRepositoryMock(...args),
  previewGitWorktree: vi.fn(),
}))

vi.mock("@/stores/useProjectsStore", () => ({
  useProjectsStore: {
    getState: () => ({ getActiveProject: (...args: unknown[]) => getActiveProjectMock(...args) }),
  },
}))

// These cases stop at repository validation. Keep unrelated store hydration,
// provider initialization and worktree execution out of the module import.
vi.mock("@/sync/session-ui-store", () => ({
  getNewSessionDraftRevision: () => 0,
  useSessionUIStore: { getState: () => ({ currentSessionId: null }) },
}))
vi.mock("@/sync/session-actions", () => ({ createSession: vi.fn() }))
vi.mock("@/stores/useConfigStore", () => ({ useConfigStore: { getState: vi.fn() } }))
vi.mock("@/stores/useAgentsStore", () => ({ useAgentsStore: { getState: vi.fn() } }))
vi.mock("@/sync/selection-store", () => ({ useSelectionStore: { getState: vi.fn() } }))
vi.mock("@/stores/useDirectoryStore", () => ({ useDirectoryStore: { getState: () => ({ currentDirectory: "/repo" }) } }))
vi.mock("@/lib/git/branchNameGenerator", () => ({ generateBranchName: vi.fn() }))
vi.mock("@/lib/worktrees/worktreeStatus", () => ({ getRootBranch: vi.fn() }))
vi.mock("@/lib/openchamberConfig", () => ({ getWorktreeSetupCommands: vi.fn() }))
vi.mock("@/lib/worktrees/worktreeManager", () => ({ removeProjectWorktree: vi.fn() }))
vi.mock("@/lib/worktrees/worktreeCreate", () => ({ createWorktreeWithDefaults: vi.fn() }))
vi.mock("@/lib/worktrees/pendingDraftWorktree", () => ({
  createPendingDraftWorktreeRequest: vi.fn(),
  rejectPendingDraftWorktreeRequest: vi.fn(),
  resolvePendingDraftWorktreeRequest: vi.fn(),
}))

afterEach(() => {
  vi.resetModules()
  checkIsGitRepositoryMock.mockReset()
  getActiveProjectMock.mockReset()
  toastErrorMock.mockReset()
})

describe("createWorktreeSession re-entrancy", () => {
  test("does not stay claimed when the project lookup throws", async () => {
    // The flag is module-level and has no other owner. Claiming it before the store call meant a throw from there
    // left every later attempt answering `null` from the guard — the feature was dead for the life of the
    // renderer — where the same throw before the claim costs only the attempt that failed.
    getActiveProjectMock.mockImplementationOnce(() => {
      throw new Error("the projects store is not loaded")
    })
    getActiveProjectMock.mockReturnValue({ id: "proj_1", path: "/repo" })
    // Resolves so the attempt that follows settles: a pending one would leave the claim behind and the next test
    // in this file would start from it.
    checkIsGitRepositoryMock.mockResolvedValue(false)
    const { createWorktreeSession } = await import("./worktreeSessionCreator")

    await expect(createWorktreeSession()).rejects.toThrow("the projects store is not loaded")

    // The next attempt reaches the repository check rather than the guard.
    await expect(createWorktreeSession()).resolves.toBeNull()
    expect(checkIsGitRepositoryMock).toHaveBeenCalledTimes(1)
  })

  test("does not stay claimed when the not-a-repository toast throws", async () => {
    // The claim is taken before the repository check to close the re-entrancy window, and the comment says every
    // early return releases it. This early return announced itself with a toast while still holding the claim, so a
    // throw from that announcement — the same store-and-toast throw the comment cites — left every later attempt
    // answered `null` from the guard.
    getActiveProjectMock.mockReturnValue({ id: "proj_1", path: "/repo" })
    checkIsGitRepositoryMock.mockResolvedValue(false)
    toastErrorMock.mockImplementationOnce(() => {
      throw new Error("the toast store is not loaded")
    })
    const { createWorktreeSession } = await import("./worktreeSessionCreator")

    await expect(createWorktreeSession()).rejects.toThrow("the toast store is not loaded")

    await expect(createWorktreeSession()).resolves.toBeNull()
    expect(checkIsGitRepositoryMock).toHaveBeenCalledTimes(2)
  })

  test("refuses a second press while the first is still checking the repository", async () => {
    // The guard was read at the top of the function and set after `await checkIsGitRepository`, and both the
    // keyboard shortcut and the menu item call this without awaiting: two presses in the same tick both passed it
    // and each went on to create a worktree and a branch, with one draft target between them. The second press is
    // now answered immediately.
    let releaseGitCheck = () => {}
    checkIsGitRepositoryMock.mockImplementation(
      () =>
        new Promise((resolve) => {
          releaseGitCheck = () => resolve(false)
        }),
    )
    getActiveProjectMock.mockReturnValue({ id: "proj_1", path: "/repo" })
    const { createWorktreeSession } = await import("./worktreeSessionCreator")

    const first = createWorktreeSession()
    const second = createWorktreeSession()

    // The second answered from the guard, without a second repository check.
    await expect(second).resolves.toBeNull()
    expect(checkIsGitRepositoryMock).toHaveBeenCalledTimes(1)

    // Let the first finish so the module's claim is released for whatever runs next.
    releaseGitCheck()
    await expect(first).resolves.toBeNull()
  })
})
