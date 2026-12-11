/**
 * Utilities for creating worktrees and, when needed, sessions bound to them.
 * This is a standalone entrypoint for keyboard shortcuts, menu actions,
 * and other non-hook contexts.
 */

import { toast } from "@/components/ui"
import { useI18nStore, formatMessage, type I18nKey, type I18nParams } from "@/lib/i18n/store"
import { getNewSessionDraftRevision, useSessionUIStore } from "@/sync/session-ui-store"
import { createSession as createBackgroundSession } from "@/sync/session-actions"
import { useProjectsStore } from "@/stores/useProjectsStore"
import { useConfigStore } from "@/stores/useConfigStore"
import { useAgentsStore } from "@/stores/useAgentsStore"
import { useSelectionStore } from "@/sync/selection-store"
import { useDirectoryStore } from "@/stores/useDirectoryStore"
import { checkIsGitRepository, previewGitWorktree } from "@/lib/gitApi"
import { generateBranchName } from "@/lib/git/branchNameGenerator"
import { parseModelIdentifier } from "@/lib/modelIdentifier"
import { normalizeProjectPath, projectPathMatchesRoot } from "@/lib/projectResolution"
import { getRootBranch } from "@/lib/worktrees/worktreeStatus"
import { getWorktreeSetupCommands } from "@/lib/openchamberConfig"
import { removeProjectWorktree, type ProjectRef } from "@/lib/worktrees/worktreeManager"
import { createWorktreeWithDefaults } from "@/lib/worktrees/worktreeCreate"
import {
  createPendingDraftWorktreeRequest,
  rejectPendingDraftWorktreeRequest,
  resolvePendingDraftWorktreeRequest,
} from "@/lib/worktrees/pendingDraftWorktree"

const tr = (key: I18nKey, params?: I18nParams): string => formatMessage(useI18nStore.getState().dictionary, key, params)

const resolveProjectRef = (directory: string): ProjectRef | null => {
  const normalized = normalizeProjectPath(directory)
  if (!normalized) {
    return null
  }
  const projects = useProjectsStore.getState().projects
  if (projects.length === 0) {
    return null
  }

  const activeProject = useProjectsStore.getState().getActiveProject()
  if (activeProject?.path) {
    const activePath = normalizeProjectPath(activeProject.path)
    if (activePath && projectPathMatchesRoot(normalized, activePath)) {
      return { id: activeProject.id, path: activeProject.path }
    }
  }

  const matches = projects.filter((project) => {
    const projectPath = normalizeProjectPath(project.path)
    return projectPath ? projectPathMatchesRoot(normalized, projectPath) : false
  })

  const match = matches.sort(
    (a, b) => (normalizeProjectPath(b.path)?.length ?? 0) - (normalizeProjectPath(a.path)?.length ?? 0),
  )[0]

  return match ? { id: match.id, path: match.path } : null
}

// Track if a worktree creation flow is already running
let isCreatingWorktreeSession = false

const readWorktreeSessionDefaults = () => {
  try {
    const configState = useConfigStore.getState()
    const visibleAgents = useAgentsStore.getState().getVisibleAgents()
    const agentName =
      visibleAgents.find((agent) => agent.name === configState.settingsDefaultAgent)?.name ||
      visibleAgents.find((agent) => agent.name === "build")?.name ||
      visibleAgents[0]?.name
    if (!agentName) return null

    const model = parseModelIdentifier(configState.settingsDefaultModel)
    if (!model || !configState.getModelMetadata(model.providerId, model.modelId)) {
      return { agentName, model: null, variant: undefined }
    }

    const provider = configState.providers.find((provider) => provider.id === model.providerId)
    const providerModel = provider?.models.find((entry: Record<string, unknown>) => entry.id === model.modelId) as
      | { variants?: Record<string, unknown> }
      | undefined
    const preferredVariant = configState.settingsDefaultVariant
    const variants = providerModel?.variants
    const variant = preferredVariant && variants && Object.hasOwn(variants, preferredVariant) ? preferredVariant : undefined
    return { agentName, model, variant }
  } catch {
    return null
  }
}

const applyWorktreeSessionDefaults = (
  sessionId: string,
  defaults: ReturnType<typeof readWorktreeSessionDefaults>,
  selected: boolean,
) => {
  if (!defaults) return
  try {
    const { agentName, model, variant } = defaults
    const selection = useSelectionStore.getState()
    if (selected) useConfigStore.getState().setAgent(agentName)
    selection.saveSessionAgentSelection(sessionId, agentName)
    if (!model) return

    const { providerId, modelId } = model
    selection.saveSessionModelSelection(sessionId, providerId, modelId)
    selection.saveAgentModelForSession(sessionId, agentName, providerId, modelId)
    if (variant) {
      if (selected) useConfigStore.getState().setCurrentVariant(variant)
      selection.saveAgentModelVariantForSession(sessionId, agentName, providerId, modelId, variant)
    }
  } catch {
    // Ignore errors setting default agent
  }
}

const createInstantWorktreeDraft = async (options?: {
  initialPrompt?: string
  title?: string
}): Promise<string | null> => {
  if (isCreatingWorktreeSession) {
    return null
  }

  const activeProject = useProjectsStore.getState().getActiveProject()
  if (!activeProject?.path) {
    toast.error(tr("worktreeSessionCreator.error.noActiveProject"), {
      description: tr("worktreeSessionCreator.error.noActiveProjectDescription"),
    })
    return null
  }

  const projectDirectory = activeProject.path
  const sessionAtLaunch = useSessionUIStore.getState().currentSessionId
  const draftRevisionAtLaunch = getNewSessionDraftRevision()
  const directoryAtLaunch = useDirectoryStore.getState().currentDirectory

  // Claimed before the first await, which is what closes the race, and after the checks that can return without
  // doing anything: taking it above them meant a throw from the store or the toast left this module-level flag
  // claimed for the life of the renderer, and every later attempt answered `null` from the guard above. Every
  // early return between here and the body's own `try`/`finally` releases it.
  isCreatingWorktreeSession = true

  let isGitRepo = false
  try {
    isGitRepo = await checkIsGitRepository(projectDirectory)
  } catch {
    // Ignore errors, treat as not a git repo
  }

  if (!isGitRepo) {
    try {
      toast.error(tr("worktreeSessionCreator.error.notGitRepository"), {
        description: tr("worktreeSessionCreator.error.notGitRepositoryDescription"),
      })
    } finally {
      isCreatingWorktreeSession = false
    }
    return null
  }

  // The preview path is set as the working directory before the worktree exists, so
  // a failed creation has to undo it (the value is also persisted as lastDirectory).
  let previewDirectory: string | null = null
  let directoryBeforePreview: string | null = null
  let pendingRequestId: string | null = null
  let previousDraft: ReturnType<typeof useSessionUIStore.getState>["newSessionDraft"] | undefined

  try {
    if (
      getNewSessionDraftRevision() !== draftRevisionAtLaunch ||
      useSessionUIStore.getState().currentSessionId !== sessionAtLaunch ||
      useDirectoryStore.getState().currentDirectory !== directoryAtLaunch ||
      useProjectsStore.getState().getActiveProject()?.id !== activeProject.id
    ) {
      return null
    }
    const projectRef: ProjectRef = { id: activeProject.id, path: projectDirectory }
    const requestId = createPendingDraftWorktreeRequest()
    pendingRequestId = requestId

    // Lock the draft immediately so no React effect can reset it to the project
    // root while we await the preview / worktree creation below.
    const sessionStore = useSessionUIStore.getState()
    if (sessionStore.newSessionDraft?.open) {
      previousDraft = sessionStore.newSessionDraft
      sessionStore.overrideNewSessionDraftTarget({
        selectedProjectId: projectRef.id,
        directoryOverride: sessionStore.newSessionDraft.directoryOverride ?? projectRef.path,
        pendingWorktreeRequestId: requestId,
        preserveDirectoryOverride: true,
        title: options?.title,
        initialPrompt: options?.initialPrompt,
      })
    } else {
      sessionStore.openNewSessionDraft({
        selectedProjectId: projectRef.id,
        directoryOverride: projectRef.path,
        pendingWorktreeRequestId: requestId,
        preserveDirectoryOverride: true,
        title: options?.title,
        initialPrompt: options?.initialPrompt,
      })
    }

    const preferredName = generateBranchName()

    const preview = await previewGitWorktree(projectRef.path, {
      mode: "new",
      branchName: preferredName,
      worktreeName: preferredName,
    }).catch(() => null)

    // Refine draft target once we know the actual worktree path from the preview, unless the draft moved on meanwhile.
    if (preview?.path && useSessionUIStore.getState().newSessionDraft?.pendingWorktreeRequestId === requestId) {
      previewDirectory = preview.path
      directoryBeforePreview = useDirectoryStore.getState().currentDirectory
      useSessionUIStore.getState().overrideNewSessionDraftTarget({
        selectedProjectId: projectRef.id,
        directoryOverride: preview.path,
        pendingWorktreeRequestId: requestId,
        bootstrapPendingDirectory: preview.path,
        preserveDirectoryOverride: true,
        title: options?.title,
        initialPrompt: options?.initialPrompt,
      })
      useDirectoryStore.getState().setDirectory(preview.path)
    }

    const setupCommands = await getWorktreeSetupCommands(projectRef)
    const metadata = await createWorktreeWithDefaults(projectRef, {
      preferredName,
      mode: "new",
      branchName: preferredName,
      worktreeName: preferredName,
      setupCommands,
    })

    // Only a draft still waiting on this request is pointed at the worktree. One that was closed or moved to another
    // request has left it: writing the target back would undo that, and a send waiting on this request would then
    // read the old worktree as its own target and create its session there.
    const ownsRequest = useSessionUIStore.getState().newSessionDraft?.pendingWorktreeRequestId === requestId
    resolvePendingDraftWorktreeRequest(requestId, metadata.path)
    if (ownsRequest) {
      useSessionUIStore.getState().overrideNewSessionDraftTarget({
        selectedProjectId: projectRef.id,
        directoryOverride: metadata.path,
        pendingWorktreeRequestId: null,
        bootstrapPendingDirectory: metadata.path,
        preserveDirectoryOverride: true,
        title: options?.title,
        initialPrompt: options?.initialPrompt,
      })
      useDirectoryStore.getState().setDirectory(metadata.path)
    }

    return metadata.path
  } catch (error) {
    const message = error instanceof Error ? error.message : tr("worktreeSessionCreator.error.createWorktreeFailed")
    const sessionStore = useSessionUIStore.getState()
    const draft = sessionStore.newSessionDraft
    const ownsRequest = draft?.open && pendingRequestId !== null && draft.pendingWorktreeRequestId === pendingRequestId
    // Our own request always fails, so a send waiting on it is released even after its draft closed or moved on; the
    // draft itself is only cleared while it still waits on this request, not on another one it moved to.
    if (pendingRequestId) {
      rejectPendingDraftWorktreeRequest(pendingRequestId, error instanceof Error ? error : new Error(message))
      if (ownsRequest) {
        sessionStore.overrideNewSessionDraftTarget({
          selectedProjectId: previousDraft ? previousDraft.selectedProjectId : activeProject.id,
          directoryOverride: previousDraft ? previousDraft.directoryOverride : projectDirectory,
          pendingWorktreeRequestId: null,
          bootstrapPendingDirectory: previousDraft?.bootstrapPendingDirectory ?? null,
          preserveDirectoryOverride: previousDraft?.preserveDirectoryOverride ?? false,
        })
      }
    }
    // Undo our own preview target: the worktree was never created, so Git/Files/
    // Terminal (and the persisted lastDirectory) must not point at the ghost path.
    if (previewDirectory && (ownsRequest || draft?.directoryOverride !== previewDirectory)) {
      const directoryStore = useDirectoryStore.getState()
      if (directoryStore.currentDirectory === previewDirectory) {
        directoryStore.setDirectory(directoryBeforePreview ?? projectDirectory)
      }
    }
    toast.error(tr("worktreeSessionCreator.error.createWorktreeFailed"), {
      description: message,
    })
    return null
  } finally {
    isCreatingWorktreeSession = false
  }
}

/**
 * Create a new worktree and open a draft scoped to it.
 *
 * @returns The worktree path, or null if creation failed
 */
export async function createWorktreeSession(): Promise<string | null> {
  return createInstantWorktreeDraft()
}

export async function createWorktreeDraft(options?: {
  initialPrompt?: string
  title?: string
}): Promise<string | null> {
  return createInstantWorktreeDraft(options)
}

/**
 * Create a worktree session for a new branch name.
 * Callers can still use startPoint for metadata or follow-up git operations.
 */
export async function createWorktreeSessionForNewBranch(
  projectDirectory: string,
  preferredBranchName: string,
  startPoint?: string,
  options?: {
    kind?: "pr" | "standard"
    worktreeName?: string
    setUpstream?: boolean
    upstreamRemote?: string
    upstreamBranch?: string
    ensureRemoteName?: string
    ensureRemoteUrl?: string
    createdFromBranch?: string
  },
): Promise<{ id: string; branch: string } | null> {
  if (isCreatingWorktreeSession) {
    return null
  }

  isCreatingWorktreeSession = true

  try {
    const draftRevisionAtLaunch = getNewSessionDraftRevision()
    const sessionAtLaunch = useSessionUIStore.getState().currentSessionId
    const directoryAtLaunch = useDirectoryStore.getState().currentDirectory
    const projectAtLaunch = useProjectsStore.getState().getActiveProject()?.id
    const start = startPoint?.trim() || "HEAD"
    const base = preferredBranchName?.trim()
    if (!base) {
      throw new Error(tr("worktreeSessionCreator.error.branchNameRequired"))
    }

    const kind = options?.kind ?? "standard"

    const projectRef = resolveProjectRef(projectDirectory)
    if (!projectRef) {
      throw new Error(tr("worktreeSessionCreator.error.projectNotRegistered"))
    }
    const defaultsAtLaunch = readWorktreeSessionDefaults()

    let isGitRepo = false
    try {
      isGitRepo = await checkIsGitRepository(projectRef.path)
    } catch {
      // ignore
    }

    if (!isGitRepo) {
      toast.error(tr("worktreeSessionCreator.error.notGitRepository"), {
        description: tr("worktreeSessionCreator.error.notGitRepositoryDescription"),
      })
      return null
    }

    const setupCommands = await getWorktreeSetupCommands(projectRef)
    const rootBranch = await getRootBranch(projectRef.path)
    try {
      const metadata = await createWorktreeWithDefaults(projectRef, {
        preferredName: base,
        mode: "new",
        branchName: base,
        worktreeName: options?.worktreeName || base,
        startRef: start,
        setUpstream: options?.setUpstream,
        upstreamRemote: options?.upstreamRemote,
        upstreamBranch: options?.upstreamBranch,
        ensureRemoteName: options?.ensureRemoteName,
        ensureRemoteUrl: options?.ensureRemoteUrl,
        setupCommands,
      })
      const createdMetadata = {
        ...metadata,
        createdFromBranch: options?.createdFromBranch || rootBranch || start,
        kind,
      }

      // The branch and session still belong to the original request after a
      // navigation. Only the old foreground flow may replace the current draft.
      const sessionStore = useSessionUIStore.getState()
      const stillAtLaunchTarget =
        getNewSessionDraftRevision() === draftRevisionAtLaunch &&
        sessionStore.currentSessionId === sessionAtLaunch &&
        useDirectoryStore.getState().currentDirectory === directoryAtLaunch &&
        useProjectsStore.getState().getActiveProject()?.id === projectAtLaunch
      let session: Awaited<ReturnType<typeof createBackgroundSession>> = null
      try {
        session = stillAtLaunchTarget
          ? await sessionStore.createSession(undefined, metadata.path)
          : await createBackgroundSession(undefined, metadata.path, null, () => false)
      } finally {
        if (!session) await removeProjectWorktree(projectRef, metadata, { deleteLocalBranch: true }).catch(() => undefined)
      }
      if (!session) {
        throw new Error(tr("worktreeSessionCreator.error.createSessionFailedDescription"))
      }

      const currentSessionStore = useSessionUIStore.getState()
      currentSessionStore.setWorktreeMetadata(session.id, createdMetadata)
      const selected = currentSessionStore.currentSessionId === session.id
      applyWorktreeSessionDefaults(session.id, selected ? readWorktreeSessionDefaults() : defaultsAtLaunch, selected)

      return { id: session.id, branch: metadata.branch || base }
    } catch (error) {
      const message =
        error instanceof Error ? error.message : tr("worktreeSessionCreator.error.createWorktreeSessionFailed")
      toast.error(tr("worktreeSessionCreator.error.createWorktreeFailed"), { description: message })
      return null
    }
  } finally {
    isCreatingWorktreeSession = false
  }
}
