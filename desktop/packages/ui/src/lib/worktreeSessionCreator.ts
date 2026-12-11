/**
 * Utilities for creating worktrees and, when needed, sessions bound to them.
 * This is a standalone entrypoint for keyboard shortcuts, menu actions,
 * and other non-hook contexts.
 */

import { toast } from "@/components/ui"
import { useI18nStore, formatMessage, type I18nKey, type I18nParams } from "@/lib/i18n/store"
import { getNewSessionDraftRevision, useSessionUIStore } from "@/sync/session-ui-store"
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

const applyDefaultAgentAndModelSelection = (sessionId: string, configState = useConfigStore.getState()) => {
  try {
    const visibleAgents = useAgentsStore.getState().getVisibleAgents()
    let agentName: string | undefined

    if (configState.settingsDefaultAgent) {
      const settingsAgent = visibleAgents.find((a) => a.name === configState.settingsDefaultAgent)
      if (settingsAgent) {
        agentName = settingsAgent.name
      }
    }

    if (!agentName) {
      agentName = visibleAgents.find((agent) => agent.name === "build")?.name || visibleAgents[0]?.name
    }

    if (!agentName) {
      return
    }

    configState.setAgent(agentName)
    useSelectionStore.getState().saveSessionAgentSelection(sessionId, agentName)

    const settingsDefaultModel = configState.settingsDefaultModel
    if (!settingsDefaultModel) {
      return
    }

    const parsed = parseModelIdentifier(settingsDefaultModel)
    if (!parsed) {
      return
    }

    const { providerId, modelId } = parsed
    const modelMetadata = configState.getModelMetadata(providerId, modelId)
    if (!modelMetadata) {
      return
    }

    useSelectionStore.getState().saveSessionModelSelection(sessionId, providerId, modelId)
    useSelectionStore.getState().saveAgentModelForSession(sessionId, agentName, providerId, modelId)

    const settingsDefaultVariant = configState.settingsDefaultVariant
    if (!settingsDefaultVariant) {
      return
    }

    const provider = configState.providers.find((p) => p.id === providerId)
    const model = provider?.models.find((m: Record<string, unknown>) => (m as { id?: string }).id === modelId) as
      | { variants?: Record<string, unknown> }
      | undefined
    const variants = model?.variants

    if (variants && Object.prototype.hasOwnProperty.call(variants, settingsDefaultVariant)) {
      configState.setCurrentVariant(settingsDefaultVariant)
      useSelectionStore
        .getState()
        .saveAgentModelVariantForSession(sessionId, agentName, providerId, modelId, settingsDefaultVariant)
    }
  } catch {
    // Ignore errors setting default agent
  }
}

const initializeSessionForWorktree = (
  sessionId: string,
  metadata: {
    path: string
    projectDirectory: string
    branch: string
    label: string
    name?: string
    createdFromBranch?: string
    kind?: "pr" | "standard"
  },
) => {
  const sessionStore = useSessionUIStore.getState()
  const configState = useConfigStore.getState()
  sessionStore.setWorktreeMetadata(sessionId, metadata)
  applyDefaultAgentAndModelSelection(sessionId, configState)
  useDirectoryStore.getState().setDirectory(metadata.path)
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

      const sessionStore = useSessionUIStore.getState()
      const session = await sessionStore.createSession(undefined, metadata.path)
      if (!session) {
        await removeProjectWorktree(projectRef, metadata, { deleteLocalBranch: true }).catch(() => undefined)
        throw new Error(tr("worktreeSessionCreator.error.createSessionFailedDescription"))
      }

      initializeSessionForWorktree(session.id, createdMetadata)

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
