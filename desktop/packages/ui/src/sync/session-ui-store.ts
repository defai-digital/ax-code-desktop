/**
 * Session UI Store — ephemeral UI state only.
 *
 * Domain data (sessions, messages, parts, permissions, questions, status)
 * lives in sync child stores. This store owns ONLY transient UI concerns:
 * current selection, draft state, viewport anchors, model/agent preferences,
 * abort prompts, attached files, worktree metadata.
 *
 * Session↔worktree attachments are the authoritative exception: they live in
 * session-worktree-store (shared sync), and session-ui-store routes through it.
 *
 * SDK-calling actions that need domain data read it from sync-refs.
 */

import { create } from "zustand"
import type {
  FilePartInput,
  Session,
  Part,
  Message,
  TextPart,
  SessionRollbackApplyInput,
  SessionMoveValidation,
} from "@defai-digital/ax-code-sdk/v2/client"
import type { AttachedFile, SessionContextUsage, SessionWorktreeAttachment } from "@/stores/types/sessionTypes"
import type { WorktreeMetadata } from "@/types/worktree"
import type { ProviderWithModelList } from "@/types/providerModels"
import { axCodeClient, ascendingId, isValidMessageId } from "@/lib/ax-code/client"
import { formatSdkError } from "@/lib/ax-code/sdkError"
import { useConfigStore } from "@/stores/useConfigStore"
import { useProjectsStore } from "@/stores/useProjectsStore"
import { useGlobalSessionsStore, resolveGlobalSessionDirectory } from "@/stores/useGlobalSessionsStore"
import { useDirectoryStore } from "@/stores/useDirectoryStore"
import { useSessionFoldersStore } from "@/stores/useSessionFoldersStore"
import { useCommandsStore } from "@/stores/useCommandsStore"
import { useWorkModeStore } from "@/stores/useWorkModeStore"
import { useAgentTeamStore } from "@/stores/useAgentTeamStore"
import {
  agentTeamSendVariant,
  emptyAgentTeam,
  isSameAgentTeamModel,
  resolveAgentTeamSend,
  type AgentTeamState,
} from "@/lib/agentTeam"
import {
  DEFAULT_WORK_MODE,
  markWorkModeBlockedError,
  resolveWorkModeSend,
  workModeBlockedMessageKey,
  workModeBlockedReason,
  workModeEnsembleCommand,
  workModeFallbackPrompt,
  workModeLabel,
  type WorkModeBlockedReason,
  type WorkModeId,
} from "@/lib/workMode"
import { isLegacyWorkSession, WORK_SESSION_SEND_DISABLED } from "@/lib/workSession"
import { toast } from "@/components/ui"
import { getSafeStorage } from "@/stores/utils/safeStorage"
import { markPendingUserSendAnimation } from "@/lib/userSendAnimation"
import {
  buildSessionContextUsage,
  findLatestAssistantTokenUsage,
  findLatestStepTokenUsage,
} from "@/lib/messages/assistantTokens"
import { flattenAssistantTextParts } from "@/lib/messages/messageText"
import { EXECUTION_FORK_META_TEXT } from "@/lib/messages/executionMeta"
import { waitForWorktreeBootstrap } from "@/lib/worktrees/worktreeBootstrap"
import { waitForPendingDraftWorktreeRequest } from "@/lib/worktrees/pendingDraftWorktree"
import { normalizeProjectPath, resolveProjectForSessionDirectory } from "@/lib/projectResolution"
import { extractMessageModelRef } from "@/lib/messageModelRef"
import { useI18nStore, formatMessage } from "@/lib/i18n/store"
import { getSyncSessions, getAllSyncSessions, getSyncMessages, getSyncParts, getDirectoryState } from "./sync-refs"
import { markSessionViewed } from "./notification-store"
import { API_ENDPOINTS, replacePathParams } from "@/lib/http"
import { setActiveSession } from "./sync-context"
import {
  createSession as createSessionAction,
  deleteSession as deleteSessionAction,
  archiveSession as archiveSessionAction,
  unarchiveSession as unarchiveSessionAction,
  updateSessionTitle as updateSessionTitleAction,
  shareSession as shareSessionAction,
  unshareSession as unshareSessionAction,
  optimisticSend,
  refetchSessionMessages,
  revertToMessage as revertToMessageAction,
  unrevertSession,
  applyRollbackPoint as applyRollbackPointAction,
  validateSessionMoveTarget as validateSessionMoveTargetAction,
  moveSession as moveSessionAction,
  forkFromMessage as forkFromMessageAction,
  setMessageFeedback as setMessageFeedbackAction,
} from "./session-actions"
import { useInputStore, type SyntheticContextPart } from "./input-store"
import { useSelectionStore } from "./selection-store"
import { useViewportStore } from "./viewport-store"
import { useSessionWorktreeStore } from "./session-worktree-store"
import { getAttachedSessionDirectory } from "./session-worktree-contract"
import { resolveAssistantForkSendChoice } from "./assistant-fork"
import { getNextUserMessageAfter, getPreviousUserMessageBefore } from "./revert-order"

export type { AttachedFile }

type RouteFileInput = Pick<FilePartInput, "type" | "mime" | "url" | "filename" | "source">

export function attachmentToRouteFileInput(attachment: AttachedFile): RouteFileInput {
  const source =
    attachment.source === "mcp-resource" && attachment.resource
      ? {
          type: "resource" as const,
          clientName: attachment.resource.clientName,
          uri: attachment.resource.uri,
          text: {
            value: attachment.filename,
            start: 0,
            end: attachment.filename.length,
          },
        }
      : undefined

  return {
    type: "file",
    mime: attachment.mimeType,
    url: attachment.dataUrl,
    filename: attachment.filename,
    ...(source ? { source } : {}),
  }
}

// ---------------------------------------------------------------------------
// Send routing — shell mode, slash commands, or normal prompt
// ---------------------------------------------------------------------------

/**
 * Council and Arena ask the model that runs the turn to call the runtime's council/arena tools, so a
 * send on a model that cannot call them is refused: the error is stored for the composer and thrown
 * so the caller keeps the text. The two reasons are not equally certain:
 *
 * - `cliLead` is structural. A CLI provider runs its own agent loop and never receives the tools,
 *   so there is nothing to override.
 * - `noToolCalling` is catalog metadata, which can be wrong for a custom or local provider. The
 *   error carries the reason so the composer can offer to send anyway, for that one send.
 */
function workModeRefusal(
  command: "council" | "arena",
  model: { providerID: string; modelID: string },
  allowUnverifiedToolCalling: boolean | undefined,
  providers: ProviderWithModelList[] = useConfigStore.getState().providers,
): { message: string; reason: WorkModeBlockedReason } | null {
  const reason = workModeBlockedReason(command, model, providers)
  if (!reason) return null
  if (reason === "noToolCalling" && allowUnverifiedToolCalling) return null
  const message = formatMessage(useI18nStore.getState().dictionary, workModeBlockedMessageKey(reason), {
    mode: workModeLabel(command),
  })
  return { message, reason }
}

/** Refuse a composer send: the message goes to the composer's error line and the error names its reason. */
function throwWorkModeRefusal(refusal: { message: string; reason: WorkModeBlockedReason } | null): void {
  if (!refusal) return
  useSessionUIStore.setState({ error: refusal.message })
  throw markWorkModeBlockedError(new Error(refusal.message), refusal.reason)
}

/**
 * How a slash command name stands against the runtime's command catalog. Commands are single-home
 * in useCommandsStore (SPEC-2026-08-30 S4.6) — the per-directory sync `command` slice is gone. The
 * store is not boot-loaded, so it is loaded lazily on the first slash-command send (its in-flight
 * dedup + TTL cache make repeat sends cheap).
 */
async function resolveSlashCommand(
  name: string,
  preloaded?: boolean,
  directoryCatalog?: DirectoryCommandCatalog,
): Promise<{ knownCommand: boolean; commandsLoaded: boolean; catalogLoadFailed: boolean }> {
  if (directoryCatalog !== undefined) {
    // Another directory's own catalog, read for this send; null is a failed read, decided like a failed store load.
    const commands = directoryCatalog ?? []
    return {
      knownCommand: commands.some((command) => command.name === name),
      commandsLoaded: commands.length > 0,
      catalogLoadFailed: directoryCatalog === null,
    }
  }
  let storeCommands = useCommandsStore.getState().commands
  let catalogLoadFailed = false
  if (preloaded !== undefined) {
    // The caller already tried the load outside its directory lock; loading again inside it would wait on itself.
    catalogLoadFailed = !preloaded && storeCommands.length === 0
  } else if (storeCommands.length === 0) {
    const loaded = await useCommandsStore.getState().loadCommands()
    storeCommands = useCommandsStore.getState().commands
    // A FAILED load (store still empty after awaiting) must not degrade a real slash command into
    // plain text: the caller routes it through the command path anyway and lets the server
    // validate — it rejects unknown commands cleanly, while a silently mis-sent prompt is never
    // recoverable as a command.
    catalogLoadFailed = !loaded && storeCommands.length === 0
  }
  return {
    knownCommand: Boolean(storeCommands.find((command) => command.name === name)),
    // Empty lists usually mean "not synced yet"; do not treat that as "command missing".
    commandsLoaded: storeCommands.length > 0,
    catalogLoadFailed,
  }
}

/** A directory's command catalog read through its own scoped client; null when the read failed. */
type DirectoryCommandCatalog = readonly { name: string }[] | null

/**
 * The command catalog of a directory other than the active one. useCommandsStore holds the active project's only, so a
 * sender that targets another project (Quick Dispatch) would otherwise decide its slash commands by the wrong catalog.
 */
const loadDirectoryCommandCatalog = (directory: string): Promise<DirectoryCommandCatalog> =>
  axCodeClient.listCommands(directory).catch(() => null)

interface WorkModeSendCheck {
  content: string
  workMode: WorkModeId | undefined
  providerID: string
  modelID: string
  inputMode?: "normal" | "shell"
  allowUnverifiedToolCalling?: boolean
  /** The catalog of the directory the send goes to; defaults to the active directory's. */
  providers?: ProviderWithModelList[]
  /** Use the active catalog when omitted. Null means the session's directory is unresolved. */
  commandCatalogDirectory?: string | null
}

/**
 * Whether a send would be refused for its work mode, decided without sending or changing anything.
 * An explicit `/council` or `/arena` waits for the command catalog: one the runtime does not offer
 * goes out as plain text, which any model can take.
 */
async function findWorkModeSendRefusal(
  input: WorkModeSendCheck,
): Promise<{ message: string; reason: WorkModeBlockedReason } | null> {
  if (input.inputMode === "shell") return null
  const model = { providerID: input.providerID, modelID: input.modelID }
  const resolved = resolveWorkModeSend(input.workMode ?? DEFAULT_WORK_MODE, input.content)
  if (resolved.forcedCommand) {
    return workModeRefusal(resolved.forcedCommand.name, model, input.allowUnverifiedToolCalling, input.providers)
  }
  const command = workModeEnsembleCommand(resolved.content, null)
  // The catalog is only worth waiting for when this model would be refused the command.
  const refusal = command
    ? workModeRefusal(command, model, input.allowUnverifiedToolCalling, input.providers)
    : null
  if (!command || !refusal || input.commandCatalogDirectory === null) return null
  const catalog = input.commandCatalogDirectory
    ? await resolveSlashCommand(command, undefined, await loadDirectoryCommandCatalog(input.commandCatalogDirectory))
    : await resolveSlashCommand(command)
  return catalog.knownCommand || catalog.catalogLoadFailed ? refusal : null
}

/**
 * The refusal message for a send a caller is about to set up, or null when it may go ahead. For a
 * sender that creates sessions or worktrees first (Multi-Run): asking before creating anything
 * leaves no empty run behind, and the answer is the caller's to show, not the composer's.
 */
export async function workModeSendRefusalMessage(input: WorkModeSendCheck): Promise<string | null> {
  return (await findWorkModeSendRefusal(input))?.message ?? null
}

export function routeMessage(params: {
  sessionId: string
  directory?: string | null
  content: string
  providerID: string
  modelID: string
  agent?: string
  agentMentionName?: string
  variant?: string
  inputMode?: "normal" | "shell"
  files?: RouteFileInput[]
  /** Retry-stable id; forwarded so the server can deduplicate a repeated send. */
  messageId?: string
  additionalParts?: Array<{
    text: string
    synthetic?: boolean
    files?: RouteFileInput[]
  }>
  /**
   * The Coder/QA team the composer showed for this send. Only the composer passes it: every other
   * sender (plans, quick dispatch, reviews, retries, queued follow-ups) picked its own model and is
   * sent exactly as requested.
   */
  agentTeam?: AgentTeamState
  /**
   * The work mode the user committed this text under: the composer's mode at submit, or the mode a
   * queued entry was queued in. It is request data, not a live read of the directory's chip, so a
   * later mode switch cannot turn a waiting Agent prompt into a Council run, and a sender that has
   * no mode control (plans, quick dispatch, Multi-Run, reviews) sends the text it built. Omitted
   * means Agent. An explicit `/council` or `/arena` in the text is a command under any mode.
   */
  workMode?: WorkModeId
  /** The user chose to send although the catalog says this model cannot call tools. One send only. */
  allowUnverifiedToolCalling?: boolean
  /**
   * `sendMessage` already decided this send may go, before it created or announced anything. The
   * catalog can refresh in between (activating a draft's directory reloads it), and a second
   * opinion here would refuse after the session exists: the one decision stands.
   */
  workModeAdmitted?: boolean
  /**
   * The catalog of the directory the send goes to, for the work-mode check of a sender that targets a directory
   * other than the active one (Quick Dispatch). Defaults to the active directory's.
   */
  workModeProviders?: ProviderWithModelList[]
  /**
   * The directory whose command catalog decides how a slash command is routed, for a sender that targets a project
   * other than the active one (Quick Dispatch). Defaults to the active project's catalog in useCommandsStore.
   */
  commandCatalogDirectory?: string
}): Promise<void> {
  // Set when the command catalog was loaded before the directory lock was taken; see resolveSlashCommand.
  let commandCatalogPreload: boolean | undefined
  let directoryCommandCatalog: DirectoryCommandCatalog | undefined
  const run = async (): Promise<void> => {
    if (params.inputMode === "shell") {
      const dir = normalizePath(params.directory) ?? axCodeClient.getDirectory()
      const sdk = dir ? axCodeClient.getScopedSdkClient(dir) : axCodeClient.getSdkClient()
      const result = await sdk.session.shell({
        sessionID: params.sessionId,
        directory: dir,
        agent: params.agent ?? "build",
        model: { providerID: params.providerID, modelID: params.modelID },
        command: params.content,
      })
      // The generated SDK resolves with `{ error }` instead of throwing, so without this the send
      // counted as done: the composer cleared and the command never ran.
      if (result?.error) {
        throw new Error(formatSdkError(result.error))
      }
      return
    }

    // Work mode (Agent | Council | Arena) — multi-model send routing.
    // Explicit slash commands stay unchanged; free-text is remapped when mode ≠ agent.
    // Note: shell mode returns above, so this path is never shell.
    const workMode = params.workMode ?? DEFAULT_WORK_MODE
    const lead = { providerID: params.providerID, modelID: params.modelID }
    // A work-mode command carries one argument string and no extra parts. A send that merged
    // several prompts (queued entries, then the composer text) would lose all but the first, so
    // the user's own parts are folded into the text the command is built from.
    const userParts =
      workMode !== "agent" && !params.content.trimStart().startsWith("/")
        ? (params.additionalParts ?? []).filter((part) => !part.synthetic)
        : []
    const resolved = resolveWorkModeSend(
      workMode,
      [params.content, ...userParts.map((part) => part.text)].filter((text) => text.trim()).join("\n\n"),
    )
    const content = resolved.content
    const forcedCommand = resolved.forcedCommand
    const commandFiles =
      userParts.length > 0 ? [...(params.files ?? []), ...userParts.flatMap((part) => part.files ?? [])] : params.files
    // Only a sender that did not admit the send itself reaches this refusal. Those (Multi-Run, Quick Dispatch) report
    // it on their own surface, so it is thrown without touching the composer's error line.
    const refuse = (command: "council" | "arena") => {
      if (params.workModeAdmitted) return
      const refusal = workModeRefusal(command, lead, params.allowUnverifiedToolCalling, params.workModeProviders)
      if (refusal) throw markWorkModeBlockedError(new Error(refusal.message), refusal.reason)
    }

    // The work-mode remap always asks for the runtime's council/arena tool: as the slash command, or
    // as the fallback prompt when the connected runtime lacks it. Refuse before anything is loaded.
    if (forcedCommand) refuse(forcedCommand.name)

    // Slash commands — fire and forget, SSE delivers messages and status.
    // content is already trimStart-normalized for explicit slashes (fixes "  /help").
    if (content.startsWith("/") || forcedCommand) {
      const [head = "", ...tail] = content.split(" ")
      const cmdName = forcedCommand?.name ?? head.slice(1)
      const cmdArgs = forcedCommand?.arguments ?? tail.join(" ")

      const { knownCommand, commandsLoaded, catalogLoadFailed } = await resolveSlashCommand(
        cmdName,
        commandCatalogPreload,
        directoryCommandCatalog,
      )

      // An explicit `/council` or `/arena` asks for the same tool only when it is sent as that
      // command. One the runtime does not offer falls through below and is sent as plain text, which
      // any model can take, so it is not refused.
      const explicitEnsemble = forcedCommand ? null : workModeEnsembleCommand(content, null)
      if (explicitEnsemble && (knownCommand || catalogLoadFailed)) {
        refuse(explicitEnsemble)
      }

      // Known command, forced work-mode while command catalog not loaded
      // yet, or any slash command while the catalog load failed.
      if (cmdName && (knownCommand || catalogLoadFailed || (forcedCommand != null && !commandsLoaded))) {
        return optimisticSend({
          messageId: params.messageId,
          sessionId: params.sessionId,
          directory: params.directory,
          content,
          providerID: params.providerID,
          modelID: params.modelID,
          agent: params.agent,
          variant: params.variant,
          files: commandFiles,
          send: (messageID) =>
            axCodeClient
              .sendCommand({
                id: params.sessionId,
                directory: params.directory ?? undefined,
                providerID: params.providerID,
                modelID: params.modelID,
                command: cmdName,
                arguments: cmdArgs,
                agent: params.agent,
                variant: params.variant,
                files: commandFiles,
                messageId: messageID,
              })
              .then(() => {}),
        })
      }

      // Work-mode council/arena selected, but connected CLI lacks the slash command
      // (version skew). Fall back to free-text that still instructs the ensemble tool.
      if (forcedCommand && commandsLoaded && !knownCommand) {
        const fallback = workModeFallbackPrompt(forcedCommand.name, forcedCommand.arguments)
        return optimisticSend({
          messageId: params.messageId,
          sessionId: params.sessionId,
          directory: params.directory,
          content: fallback,
          providerID: params.providerID,
          modelID: params.modelID,
          agent: params.agent,
          variant: params.variant,
          files: commandFiles,
          send: (messageID) =>
            axCodeClient
              .sendMessage({
                id: params.sessionId,
                directory: params.directory ?? undefined,
                providerID: params.providerID,
                modelID: params.modelID,
                text: fallback,
                agent: params.agent,
                variant: params.variant,
                files: commandFiles,
                messageId: messageID,
              })
              .then(() => {}),
        })
      }
    }

    // Agent team (Coder / QA models picked in the composer) applies to plain prompts in Agent work
    // mode only: shell and known slash commands returned above, and Council/Arena own their fan-out.
    // The instructions go in a synthetic part so the user's own message stays exactly what they typed.
    const providers = useConfigStore.getState().providers
    const team = resolveAgentTeamSend(
      workMode === "agent" && params.agentTeam ? params.agentTeam : emptyAgentTeam(),
      lead,
      providers,
    )
    const additionalParts = team.directive
      ? [...(params.additionalParts ?? []), { text: team.directive, synthetic: true }]
      : params.additionalParts
    const runsOnCoder = !isSameAgentTeamModel(team, lead)
    const variant = runsOnCoder ? agentTeamSendVariant(providers, team, lead, params.variant) : params.variant
    // A turn a Coder ran is not the user's composer pick; record its id before the optimistic
    // message renders so the composer's model restore can skip it.
    const messageId = runsOnCoder
      ? isValidMessageId(params.messageId ?? "")
        ? params.messageId!
        : ascendingId("msg")
      : params.messageId
    if (runsOnCoder && messageId) useAgentTeamStore.getState().markCoderMessage(messageId)

    // Normal prompt — optimistic insert so message appears instantly
    return optimisticSend({
      messageId,
      sessionId: params.sessionId,
      directory: params.directory,
      content: params.content,
      providerID: team.providerID,
      modelID: team.modelID,
      agent: params.agent,
      variant,
      files: params.files,
      send: (messageID) =>
        axCodeClient
          .sendMessage({
            id: params.sessionId,
            directory: params.directory ?? undefined,
            providerID: team.providerID,
            modelID: team.modelID,
            text: params.content,
            agent: params.agent,
            agentMentions: params.agentMentionName ? [{ name: params.agentMentionName }] : undefined,
            variant,
            files: params.files,
            additionalParts,
            messageId: messageID,
          })
          .then(() => {}),
    })
  }

  // The command catalog loads under the same directory lock this send takes, so a cold catalog is loaded first:
  // loading it from inside the lock waited for the lock until it timed out.
  const mayRouteCommand =
    params.inputMode !== "shell" &&
    (params.content.trimStart().startsWith("/") || (params.workMode ?? DEFAULT_WORK_MODE) !== DEFAULT_WORK_MODE)
  const catalogDirectory = params.commandCatalogDirectory
  if (mayRouteCommand && catalogDirectory) {
    return loadDirectoryCommandCatalog(catalogDirectory).then((catalog) => {
      directoryCommandCatalog = catalog
      return params.directory !== undefined ? axCodeClient.withDirectory(params.directory, run) : run()
    })
  }

  if (params.directory !== undefined) {
    const directory = params.directory
    if (!mayRouteCommand || useCommandsStore.getState().commands.length > 0) {
      return axCodeClient.withDirectory(directory, run)
    }
    return useCommandsStore
      .getState()
      .loadCommands()
      .catch(() => false)
      .then((loaded) => {
        commandCatalogPreload = loaded
        return axCodeClient.withDirectory(directory, run)
      })
  }

  return run()
}

type SendMessageOptions = {
  sessionId?: string
  /**
   * Set when the submit started from the new-session draft. The draft can be
   * closed by a session switch while the composer awaits (style instruction,
   * expansion, attachment filtering); resolving the target at send time then
   * delivered the prompt to whatever session the user had selected.
   */
  fromNewSessionDraft?: boolean
  /**
   * Stable message id for a caller that may retry the same logical message. The
   * server uses it as the real user message id, so a retry is deduplicated instead
   * of delivering the prompt twice.
   */
  messageId?: string
  /**
   * The draft lifecycle revision the caller captured when it submitted. A mismatch
   * means the user opened another draft while the prompt was rendering, so the
   * captured text must not be delivered to the current draft's target.
   */
  draftRevision?: number
  /** The composer's Coder/QA team. Only the composer passes it; see routeMessage. */
  agentTeam?: AgentTeamState
  /** The work mode this text was committed under; see routeMessage. Omitted means Agent. */
  workMode?: WorkModeId
  /** Send although the catalog says the model cannot call tools; see routeMessage. */
  allowUnverifiedToolCalling?: boolean
}

/**
 * Stamp the session's last user message on the server. The runtime raises needs-attention when a session that is not
 * being watched goes idle only when this stamp is set, so every sender of a user prompt calls it.
 */
export function notifyMessageSent(sessionId: string): void {
  fetch(replacePathParams(API_ENDPOINTS.config.sessionsMessageSent, { sessionId }), { method: "POST" }).catch(() => {
    /* ignore */
  })
}

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type NewSessionDraftState = {
  open: boolean
  selectedProjectId?: string | null
  directoryOverride: string | null
  pendingWorktreeRequestId?: string | null
  bootstrapPendingDirectory?: string | null
  preserveDirectoryOverride?: boolean
  /**
   * A worktree this draft pointed at that is confirmed gone: deleted, or absent from a successful listing. The draft
   * keeps it as its target, so a prompt meant for it never moves to the root unasked, and refuses to send there until
   * the person chooses a target again; only that choice clears it (C UX-03).
   */
  lostTargetDirectory?: string | null
  parentID: string | null
  title?: string
  initialPrompt?: string
  syntheticParts?: SyntheticContextPart[]
  targetFolderId?: string
}
type OpenNewSessionDraftOptions = Partial<NewSessionDraftState> & {
  /**
   * The chat container's auto-open while a draft-backed create is in flight. The
   * draft was just closed for the request, so this re-open must keep the lifecycle
   * revision at the close's +1: createSession's rollback guard compares against it.
   */
  preserveLifecycleRevision?: boolean
  /**
   * Keep the directory's work mode. Quick dispatch opens a draft only to send through it and then
   * restores the previous view; resetting the chip there changed a setting the user never touched.
   */
  preserveWorkMode?: boolean
}
type SessionUIState = {
  currentSessionId: string | null
  newSessionDraft: NewSessionDraftState
  /**
   * A draft-backed session create is in flight. The chat container keeps a generic draft
   * open during that window so the composer stays available; that auto-open preserves the
   * lifecycle revision createSession's draft rollback guard compares against.
   */
  draftCreateInFlight: boolean
  abortPromptSessionId: string | null
  abortPromptExpiresAt: number | null
  error: string | null
  worktreeMetadata: Map<string, WorktreeMetadata>
  availableWorktrees: WorktreeMetadata[]
  availableWorktreesByProject: Map<string, WorktreeMetadata[]>
  /**
   * Project paths whose worktree listing succeeded (an empty one included) in the latest discovery. A project that
   * is absent was not listed yet or its listing failed, so a worktree missing from it is unknown, not gone.
   */
  worktreeListingReadyPaths: ReadonlySet<string>
  sessionAbortFlags: Map<string, { timestamp: number; acknowledged: boolean }>
  abortControllers: Map<string, AbortController>
  /** Fan-out cleanup for a hard-deleted session: per-session maps and the worktree attachment. */
  clearRemovedSessionState: (sessionIds: Iterable<string>) => void
  isLoading: boolean
  lastLoadedDirectory: string | null
  // Plan mode - per-session plan file availability (set when plan_enter tool creates a plan)
  sessionPlanAvailable: Map<string, boolean>
  markSessionPlanAvailable: (sessionId: string) => void
  isSessionPlanAvailable: (sessionId: string) => boolean

  // Non-Git mode: dismissed signature hash per session, hides bar until new turn arrives
  pendingChangesBarDismissed: Map<string, string>
  dismissPendingChangesBar: (sessionId: string, signature: string | null) => void

  // Actions — UI state management
  setCurrentSession: (id: string | null, directoryHint?: string | null) => void
  openNewSessionDraft: (options?: OpenNewSessionDraftOptions) => void
  closeNewSessionDraft: () => void
  setNewSessionDraftTarget: (
    target: { projectId?: string | null; selectedProjectId?: string | null; directoryOverride?: string | null },
    options?: {
      force?: boolean
      /**
       * Keep the target directory's work mode. A stale draft target corrected for the user is not a
       * project switch, so it must not reset the chip the user set. The mode is stored per
       * directory, so a correction that points at a different directory shows that one's saved mode.
       * Automatic or background callers MUST pass `true`: resetting is the default, and it is only
       * correct for a user's own switch.
       */
      preserveWorkMode?: boolean
    },
  ) => void
  setDraftPreserveDirectoryOverride: (value: boolean) => void
  /**
   * Mark the open draft's target as gone, when it still points at `directory`; the picker accepts a new choice
   * afterwards.
   */
  markDraftTargetLost: (directory: string) => void
  acknowledgeSessionAbort: (sessionId: string) => void
  markSessionAborted: (sessionId: string) => void
  clearSessionAbort: (sessionId: string) => void
  clearAbortPrompt: () => void
  armAbortPrompt: (durationMs?: number) => number | null
  clearError: () => void
  getContextUsage: (contextLimit: number, outputLimit: number) => SessionContextUsage | null
  setWorktreeMetadata: (sessionId: string, metadata: WorktreeMetadata | null) => void
  overrideNewSessionDraftTarget: (options: Record<string, unknown>) => void
  restorePersistedCurrentSession: () => boolean
  /**
   * Re-resolve the current session's directory once the global session index
   * is ready. A deep link can select a session before its directory is in the
   * sync slice; without this the client keeps the previous directory and the
   * runtime rejects every message request for the session (409).
   */
  reconcileCurrentSessionDirectory: () => boolean
  /**
   * Drop the current session when the active directory no longer owns it.
   * Changing projects moves the directory but leaves the previous project's
   * session selected; without this the chat keeps requesting a transcript the
   * runtime rejects with 409 ("belongs to a different project directory").
   */
  clearCurrentSessionIfOutsideDirectory: (directory: string) => boolean
  resolvePendingDraftWorktreeTarget: (
    requestId: string,
    directory: string | null,
    options?: Record<string, unknown>,
  ) => void
  setDraftBootstrapPendingDirectory: (directory: string | null) => void
  setPendingDraftWorktreeRequest: (requestId: string | null) => void
  getWorktreeMetadata: (sessionId: string) => WorktreeMetadata | undefined

  // Actions — SDK-calling operations (read domain data from sync-refs)
  sendMessage: (
    content: string,
    providerID: string,
    modelID: string,
    agent?: string,
    attachments?: AttachedFile[],
    agentMentionName?: string,
    additionalParts?: Array<{ text: string; attachments?: AttachedFile[]; synthetic?: boolean }>,
    variant?: string,
    inputMode?: "normal" | "shell",
    options?: SendMessageOptions,
  ) => Promise<void>

  createSession: (
    title?: string,
    directoryOverride?: string | null,
    parentID?: string | null,
  ) => Promise<Session | null>
  deleteSession: (id: string) => Promise<boolean>
  deleteSessions: (ids: string[]) => Promise<{ deletedIds: string[]; failedIds: string[] }>
  archiveSession: (id: string) => Promise<boolean>
  archiveSessions: (ids: string[]) => Promise<{ archivedIds: string[]; failedIds: string[] }>
  unarchiveSession: (id: string) => Promise<boolean>
  updateSessionTitle: (sessionId: string, title: string) => Promise<void>
  validateSessionMoveTarget: (sessionId: string, targetDirectory: string) => Promise<SessionMoveValidation>
  moveSession: (sessionId: string, targetDirectory: string) => Promise<Session>
  shareSession: (sessionId: string) => Promise<Session | null>
  unshareSession: (sessionId: string) => Promise<Session | null>
  revertToMessage: (sessionId: string, messageId: string) => Promise<void>
  applyRollbackPoint: (sessionId: string, input: SessionRollbackApplyInput) => Promise<void>
  forkFromMessage: (sessionId: string, messageId: string) => Promise<void>
  setMessageFeedback: (sessionId: string, messageId: string, feedback: "up" | "down" | undefined) => Promise<void>
  handleSlashUndo: (sessionId: string) => Promise<void>
  handleSlashRedo: (sessionId: string, options?: { fullUnrevert?: boolean }) => Promise<void>
  createSessionFromAssistantMessage: (sourceMessageId: string) => Promise<void>

  // Data access helpers (read from sync)
  getSessionsByDirectory: (directory: string) => Session[]
  getDirectoryForSession: (sessionId: string) => string | null
  getLastUserChoice: (
    sessionId: string,
  ) => { agent?: string; providerID?: string; modelID?: string; variant?: string } | null
  getCurrentAgent: (sessionId: string) => string | undefined
  debugSessionMessages: (sessionId: string) => Promise<void>
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const normalizePath = (value?: string | null): string | null =>
  // Child stores are keyed by normalizeProjectPath (which canonicalizes the
  // Windows drive letter and drive roots); a weaker local normalization left
  // `d:/Repo` resolving to a different key than the canonical `D:/Repo` store.
  normalizeProjectPath(value)

const resolveDirectoryKey = (session: Session): string | null => {
  const sessionRecord = session as Session & {
    directory?: string | null
    project?: { worktree?: string | null } | null
  }
  return normalizePath(sessionRecord.directory ?? null) ?? normalizePath(sessionRecord.project?.worktree ?? null)
}

const safeStorage = getSafeStorage()
const DRAFT_TARGET_STORAGE_KEY = "oc.chatInput.lastDraftTarget"
const ACTIVE_SESSION_TARGET_STORAGE_KEY = "oc.sessionUI.activeSessionTarget"

type PersistedDraftTarget = { projectId: string | null; directory: string | null }
type PersistedActiveSessionTarget = { sessionId: string; directory: string | null; updatedAt: number }

const readPersistedDraftTarget = (): PersistedDraftTarget | null => {
  try {
    const raw = safeStorage.getItem(DRAFT_TARGET_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as { projectId?: unknown; directory?: unknown }
    return {
      projectId: typeof parsed?.projectId === "string" ? parsed.projectId : null,
      directory: normalizePath(typeof parsed?.directory === "string" ? parsed.directory : null),
    }
  } catch {
    return null
  }
}

const persistDraftTarget = (target: PersistedDraftTarget): void => {
  try {
    safeStorage.setItem(DRAFT_TARGET_STORAGE_KEY, JSON.stringify(target))
  } catch {
    /* ignored */
  }
}

const readPersistedActiveSessionTarget = (): PersistedActiveSessionTarget | null => {
  try {
    const raw = safeStorage.getItem(ACTIVE_SESSION_TARGET_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as { sessionId?: unknown; directory?: unknown; updatedAt?: unknown }
    const sessionId = typeof parsed?.sessionId === "string" ? parsed.sessionId.trim() : ""
    if (!sessionId) return null
    return {
      sessionId,
      directory: normalizePath(typeof parsed?.directory === "string" ? parsed.directory : null),
      updatedAt: typeof parsed?.updatedAt === "number" && Number.isFinite(parsed.updatedAt) ? parsed.updatedAt : 0,
    }
  } catch {
    return null
  }
}

const persistActiveSessionTarget = (target: { sessionId: string; directory: string | null }): void => {
  try {
    safeStorage.setItem(
      ACTIVE_SESSION_TARGET_STORAGE_KEY,
      JSON.stringify({
        sessionId: target.sessionId,
        directory: normalizePath(target.directory),
        updatedAt: Date.now(),
      } satisfies PersistedActiveSessionTarget),
    )
  } catch {
    /* ignored */
  }
}

const clearPersistedActiveSessionTarget = (): void => {
  try {
    safeStorage.removeItem(ACTIVE_SESSION_TARGET_STORAGE_KEY)
  } catch {
    /* ignored */
  }
}

const resolveDraftProjectForDirectory = resolveProjectForSessionDirectory

const getAttachmentForSession = (sessionId: string | null | undefined): SessionWorktreeAttachment | undefined => {
  if (!sessionId) return undefined
  return useSessionWorktreeStore.getState().getAttachment(sessionId)
}

const resolveSessionDirectory = (
  sessionId: string | null | undefined,
  getWtMeta: (id: string) => WorktreeMetadata | undefined,
): string | null => {
  if (!sessionId) return null
  const attachmentDirectory = getAttachedSessionDirectory(getAttachmentForSession(sessionId))
  if (attachmentDirectory) return attachmentDirectory
  const metaPath = getWtMeta(sessionId)?.path
  if (typeof metaPath === "string" && metaPath.trim().length > 0) return normalizePath(metaPath)
  const sessions = getAllSyncSessions()
  const target = sessions.find((s) => s.id === sessionId)
  if (!target) return null
  return resolveDirectoryKey(target)
}

const activateConfigForDirectory = async (directory: string | null | undefined): Promise<void> => {
  await useConfigStore.getState().activateDirectory(normalizePath(directory))
}

/** True when the composer still belongs to the directory activation just finished. */
export const composerOwnsActivatedDirectory = (
  activeDirectoryKey: string,
  activatedDirectory: string | null,
): boolean => {
  const activatedKey =
    activatedDirectory && activatedDirectory.trim().length > 0 ? activatedDirectory : "__global__"
  return activeDirectoryKey === activatedKey
}

/**
 * Put the provider, model, and agent from a submitted prompt back after
 * directory activation. Activation can load another project's snapshot, or
 * clear the provider list while offline. A model is written only once its
 * provider is actually current, so a failed provider switch cannot leave a
 * model id with no provider.
 */
export const restoreSubmittedComposerSelection = (
  submittedProviderID: string,
  submittedModelID: string,
  submittedAgent: string | undefined,
  submittedVariant?: string,
): void => {
  if (!submittedProviderID || !submittedModelID) return

  const config = useConfigStore.getState()
  if (config.currentProviderId !== submittedProviderID) {
    config.setProvider(submittedProviderID)
  }
  const afterProvider = useConfigStore.getState()
  if (afterProvider.currentProviderId === submittedProviderID && afterProvider.currentModelId !== submittedModelID) {
    afterProvider.setModel(submittedModelID)
  }
  if (submittedAgent && useConfigStore.getState().currentAgentName !== submittedAgent) {
    useConfigStore.getState().setAgent(submittedAgent, { preserveModel: true })
  }
  const restored = useConfigStore.getState()
  if (restored.currentProviderId === submittedProviderID && restored.currentModelId === submittedModelID) {
    restored.setCurrentVariant(submittedVariant)
  }
}

const DEFAULT_DRAFT: NewSessionDraftState = {
  open: false,
  directoryOverride: null,
  parentID: null,
}

const INVALID_SEND_TARGET_MESSAGE = "Cannot send message without an active session or draft"
const draftRetargetedMessage = (): string =>
  formatMessage(useI18nStore.getState().dictionary, "chat.chatInput.draftRetargeted")

/**
 * Record the model, agent and variant a new session was started with, so opening it later shows the selection its
 * first prompt used rather than the directory's.
 */
export function saveSessionSendSelection(
  sessionId: string,
  selection: { providerID?: string; modelID?: string; agent?: string; variant?: string },
): void {
  const { providerID, modelID, agent, variant } = selection
  const selections = useSelectionStore.getState()
  if (providerID && modelID) selections.saveSessionModelSelection(sessionId, providerID, modelID)
  if (!agent) return
  selections.saveSessionAgentSelection(sessionId, agent)
  if (providerID && modelID) {
    selections.saveAgentModelForSession(sessionId, agent, providerID, modelID)
    selections.saveAgentModelVariantForSession(sessionId, agent, providerID, modelID, variant)
  }
}

/**
 * Where a draft would create its session: its effective directory and any worktree still pending. The project is left
 * out: the composer fills in the project of an unchanged directory once the registry loads, which is no retarget.
 */
const draftTargetKey = (draft: NewSessionDraftState): string =>
  JSON.stringify([
    normalizePath(draft.bootstrapPendingDirectory ?? draft.directoryOverride ?? null),
    draft.pendingWorktreeRequestId ?? null,
  ])
// Resolving a pending worktree updates the draft object without changing its
// lifetime. Opening or closing a draft invalidates sends waiting on that work.
let draftLifecycleRevision = 0

const normalizeSessionId = (sessionId?: string | null): string | null => {
  if (typeof sessionId !== "string") return null
  const trimmed = sessionId.trim()
  return trimmed.length > 0 ? trimmed : null
}

// ---------------------------------------------------------------------------
// Store
// ---------------------------------------------------------------------------

export const useSessionUIStore = create<SessionUIState>()((set, get) => ({
  currentSessionId: null,
  newSessionDraft: { ...DEFAULT_DRAFT },
  draftCreateInFlight: false,
  abortPromptSessionId: null,
  abortPromptExpiresAt: null,
  error: null,
  worktreeMetadata: new Map(),
  availableWorktrees: [],
  availableWorktreesByProject: new Map(),
  worktreeListingReadyPaths: new Set(),
  sessionAbortFlags: new Map(),
  abortControllers: new Map(),
  isLoading: false,
  lastLoadedDirectory: null,
  sessionPlanAvailable: new Map(),
  pendingChangesBarDismissed: new Map(),

  // ---------------------------------------------------------------------------
  // setCurrentSession
  // ---------------------------------------------------------------------------
  setCurrentSession: (id, directoryHint?: string | null) => {
    if (id) {
      get().closeNewSessionDraft()
    }

    const previousSessionId = get().currentSessionId

    // Set currentSessionId immediately so the skeleton renders without delay.
    set({ currentSessionId: id })

    const directoryState = useDirectoryStore.getState()

    const sessionDir =
      resolveSessionDirectory(id, (sid) => get().worktreeMetadata.get(sid)) ??
      (id ? get().getDirectoryForSession(id) : null)
    const fallbackDir = axCodeClient.getDirectory() ?? directoryState.currentDirectory ?? null
    const resolvedDir = (directoryHint ? normalizePath(directoryHint) : null) ?? sessionDir ?? fallbackDir

    try {
      if (resolvedDir && directoryState.currentDirectory !== resolvedDir) {
        directoryState.setDirectory(resolvedDir)
      } else {
        axCodeClient.setDirectory(resolvedDir ?? undefined)
      }
    } catch (e) {
      console.warn("Failed to set ax-code directory for session switch:", e)
    }

    // Defer viewport anchor save for previous session — not needed for the
    // skeleton to render and reads messages which can be expensive.
    if (previousSessionId && previousSessionId !== id) {
      const prevId = previousSessionId
      setTimeout(() => {
        const memState = useViewportStore.getState().sessionMemoryState.get(prevId)
        if (!memState?.isStreaming) {
          const prevMessages = getSyncMessages(prevId)
          if (prevMessages.length > 0) {
            useViewportStore.getState().updateViewportAnchor(prevId, prevMessages.length - 1)
          }
        }
      }, 0)
    }

    // Mark session viewed in notification store + update active session ref
    if (id) {
      persistActiveSessionTarget({ sessionId: id, directory: resolvedDir ?? null })
      markSessionViewed(id)
      setActiveSession(resolvedDir ?? "", id)
    } else {
      clearPersistedActiveSessionTarget()
      // Nothing is on screen any more. The ref above is what tells an arriving permission, question, idle or
      // error event whether its session is being watched, and leaving the previous id there silenced those
      // signals for a session the user had already left.
      setActiveSession("", "")
    }
  },

  // ---------------------------------------------------------------------------
  // openNewSessionDraft
  // ---------------------------------------------------------------------------
  openNewSessionDraft: (options) => {
    const projectsState = useProjectsStore.getState()
    const projects = projectsState.projects
    const availableWorktreesByProject = get().availableWorktreesByProject
    const activeProject = projectsState.getActiveProject()
    const currentDirectory = normalizePath(useDirectoryStore.getState().currentDirectory ?? null)
    const persistedTarget = readPersistedDraftTarget()

    const explicitDirectory = options?.directoryOverride !== undefined ? normalizePath(options.directoryOverride) : null
    const explicitProject = options?.selectedProjectId
      ? (projects.find((p) => p.id === options.selectedProjectId) ?? null)
      : null

    const inferredProjectFromDir = resolveDraftProjectForDirectory(
      projects,
      availableWorktreesByProject,
      explicitDirectory,
    )
    const fallbackProject = (() => {
      if (activeProject) return activeProject
      if (projectsState.activeProjectId) return projects.find((p) => p.id === projectsState.activeProjectId) ?? null
      return projects[0] ?? null
    })()

    const persistedProjectById = persistedTarget?.projectId
      ? (projects.find((p) => p.id === persistedTarget.projectId) ?? null)
      : null
    const persistedProjectByDir = resolveDraftProjectForDirectory(
      projects,
      availableWorktreesByProject,
      persistedTarget?.directory ?? null,
    )
    const currentDirProject = resolveDraftProjectForDirectory(projects, availableWorktreesByProject, currentDirectory)

    const selectedProject = (() => {
      if (explicitProject || explicitDirectory !== null) {
        return explicitProject ?? inferredProjectFromDir ?? fallbackProject
      }
      if (currentDirectory) return currentDirProject ?? fallbackProject
      return persistedProjectByDir ?? persistedProjectById ?? fallbackProject
    })()

    const directory = (() => {
      if (explicitDirectory !== null) return explicitDirectory
      if (explicitProject) return normalizePath(explicitProject.path ?? null)
      if (currentDirectory) return currentDirectory
      if (persistedTarget?.directory) return persistedTarget.directory
      return normalizePath(selectedProject?.path ?? null)
    })()

    persistDraftTarget({ projectId: selectedProject?.id ?? null, directory })

    // Re-opening a draft during a draft-backed create must not consume the +1 the
    // close performed: createSession's rollback guard compares against it.
    if (!options?.preserveLifecycleRevision) {
      draftLifecycleRevision += 1
    }
    set({
      newSessionDraft: {
        open: true,
        selectedProjectId: selectedProject?.id ?? null,
        directoryOverride: directory,
        pendingWorktreeRequestId: options?.pendingWorktreeRequestId ?? null,
        bootstrapPendingDirectory: normalizePath(options?.bootstrapPendingDirectory ?? null),
        preserveDirectoryOverride: options?.preserveDirectoryOverride === true,
        parentID: options?.parentID ?? null,
        title: options?.title,
        initialPrompt: options?.initialPrompt,
        syntheticParts: options?.syntheticParts,
        targetFolderId: options?.targetFolderId,
      },
      currentSessionId: null,
      error: null,
    })

    // A draft is not a session being watched either: leaving the refs on the previous session suppressed the
    // permission and question signals for it, exactly as leaving the session by any other route did.
    setActiveSession("", "")
    // New chat always starts in Agent work mode (not sticky council/arena). A draft opened on the
    // user's behalf by a sender that has no mode of its own must leave the chip as the user set it.
    if (!options?.preserveWorkMode) useWorkModeStore.getState().resetToAgent(directory)

    // Do not clear attachments here: at this point the active attachment draft is still the
    // session being left, so clearing dropped that session's stash. The composer's
    // setActiveAttachmentDraft effect switches to the new draft's own list after the render,
    // stashing this session's files instead of deleting them.

    if (options?.initialPrompt) {
      useInputStore.getState().setPendingInputText(options.initialPrompt)
    }

    void activateConfigForDirectory(directory)
  },

  // ---------------------------------------------------------------------------
  // closeNewSessionDraft
  // ---------------------------------------------------------------------------
  closeNewSessionDraft: () => {
    draftLifecycleRevision += 1
    set({
      newSessionDraft: {
        open: false,
        selectedProjectId: null,
        directoryOverride: null,
        pendingWorktreeRequestId: null,
        bootstrapPendingDirectory: null,
        preserveDirectoryOverride: false,
        parentID: null,
        title: undefined,
        initialPrompt: undefined,
        syntheticParts: undefined,
        targetFolderId: undefined,
      },
    })
  },

  setNewSessionDraftTarget: (target, options) => {
    let nextDirectory: string | null = null
    set((s) => {
      nextDirectory = normalizePath(target.directoryOverride ?? s.newSessionDraft.directoryOverride)
      const lost = normalizePath(s.newSessionDraft.lostTargetDirectory ?? null)
      return {
        newSessionDraft: {
          ...s.newSessionDraft,
          selectedProjectId: target.projectId ?? target.selectedProjectId ?? s.newSessionDraft.selectedProjectId,
          directoryOverride: target.directoryOverride ?? s.newSessionDraft.directoryOverride,
          // A person's explicit choice (force), or any move to another directory, ends the lost state.
          lostTargetDirectory: options?.force || lost !== nextDirectory ? null : s.newSessionDraft.lostTargetDirectory,
        },
      }
    })
    // Switching project on a new-chat draft should not inherit sticky council/arena. Correcting a
    // stale target for the user is not a switch: it must leave the chip as the user set it.
    if (!options?.preserveWorkMode) useWorkModeStore.getState().resetToAgent(nextDirectory)
    void activateConfigForDirectory(nextDirectory)
  },

  markDraftTargetLost: (directory) =>
    set((s) => {
      const draft = s.newSessionDraft
      const lost = normalizePath(directory)
      if (!draft?.open || !lost) return s
      const target = normalizePath(draft.bootstrapPendingDirectory ?? draft.directoryOverride ?? null)
      if (target !== lost || normalizePath(draft.lostTargetDirectory ?? null) === lost) return s
      // The target stays where it was, and the locks that make the picker ignore a choice (a pending bootstrap of
      // this directory, a preserved override) go, so the person can choose another target.
      return {
        newSessionDraft: {
          ...draft,
          directoryOverride: lost,
          bootstrapPendingDirectory: null,
          preserveDirectoryOverride: false,
          lostTargetDirectory: lost,
        },
      }
    }),

  setDraftPreserveDirectoryOverride: (value) =>
    set((s) => {
      if (!s.newSessionDraft?.open) return s
      return { newSessionDraft: { ...s.newSessionDraft, preserveDirectoryOverride: value } }
    }),

  acknowledgeSessionAbort: (sessionId) =>
    set((s) => {
      const flags = new Map(s.sessionAbortFlags)
      const existing = flags.get(sessionId)
      if (existing) flags.set(sessionId, { ...existing, acknowledged: true })
      return { sessionAbortFlags: flags }
    }),

  markSessionAborted: (sessionId) => {
    if (!sessionId) return
    set((s) => {
      const flags = new Map(s.sessionAbortFlags)
      flags.set(sessionId, { timestamp: Date.now(), acknowledged: false })
      return { sessionAbortFlags: flags }
    })
  },

  clearRemovedSessionState: (sessionIds) => {
    const idSet = sessionIds instanceof Set ? sessionIds : new Set(sessionIds)
    if (idSet.size === 0) return
    set((state) => {
      const abortFlags = new Map(state.sessionAbortFlags)
      const planAvailable = new Map(state.sessionPlanAvailable)
      const dismissedBars = new Map(state.pendingChangesBarDismissed)
      for (const id of idSet) {
        // acknowledgeSessionAbort only flips the flag and nothing removes the entry otherwise.
        abortFlags.delete(id)
        planAvailable.delete(id)
        dismissedBars.delete(id)
      }
      return {
        sessionAbortFlags: abortFlags,
        sessionPlanAvailable: planAvailable,
        pendingChangesBarDismissed: dismissedBars,
      }
    })
    for (const id of idSet) {
      // Also drops the legacy map and the authoritative worktree attachment.
      get().setWorktreeMetadata(id, null)
    }
  },

  clearSessionAbort: (sessionId) => {
    if (!sessionId) return
    set((s) => {
      if (!s.sessionAbortFlags.has(sessionId)) return s
      const flags = new Map(s.sessionAbortFlags)
      flags.delete(sessionId)
      return { sessionAbortFlags: flags }
    })
  },

  clearAbortPrompt: () => set({ abortPromptSessionId: null, abortPromptExpiresAt: null }),

  armAbortPrompt: (durationMs = 5000) => {
    const { currentSessionId } = get()
    if (!currentSessionId) return null
    const expiresAt = Date.now() + durationMs
    set({ abortPromptSessionId: currentSessionId, abortPromptExpiresAt: expiresAt })
    return expiresAt
  },

  clearError: () => set({ error: null }),

  getContextUsage: (contextLimit: number, outputLimit: number) => {
    if (get().newSessionDraft?.open) return null
    const sessionId = get().currentSessionId
    if (!sessionId) return null

    const messages = getSyncMessages(sessionId)
    if (messages.length === 0) return null

    const latestUsage = findLatestAssistantTokenUsage(messages)
    if (!latestUsage) return null

    // Message token totals accumulate across every step of the turn, so they
    // overstate the current context size on multi-step turns. Prefer the
    // latest step-finish usage (what the context window actually holds).
    const stepTokens = latestUsage.messageId ? findLatestStepTokenUsage(getSyncParts(latestUsage.messageId)) : null

    return buildSessionContextUsage(stepTokens ?? latestUsage.tokens, {
      contextLimit,
      outputLimit,
      lastMessageId: latestUsage.messageId,
    })
  },

  setWorktreeMetadata: (sessionId, metadata) => {
    // Write to authoritative session-worktree-store
    if (metadata) {
      useSessionWorktreeStore.getState().setAttachment(sessionId, {
        worktreeRoot: metadata.worktreeRoot ?? metadata.path ?? null,
        cwd: metadata.path ?? null,
        branch: metadata.branch ?? null,
        headState: metadata.headState ?? (metadata.branch ? "branch" : "detached"),
        worktreeStatus: metadata.worktreeStatus ?? "ready",
        worktreeSource: metadata.worktreeSource ?? null,
        legacy: false,
        degraded: false,
      })
    } else {
      useSessionWorktreeStore.getState().clearAttachment(sessionId)
    }
    // Also keep local map for backward compatibility
    set((s) => {
      const map = new Map(s.worktreeMetadata)
      if (metadata) map.set(sessionId, metadata)
      else map.delete(sessionId)
      return { worktreeMetadata: map }
    })
  },

  overrideNewSessionDraftTarget: (options) => {
    let nextDirectory: string | null = null
    set((s) => {
      const nextDraft = { ...s.newSessionDraft, ...options }
      nextDirectory = normalizePath(
        typeof nextDraft.directoryOverride === "string" ? nextDraft.directoryOverride : null,
      )
      return { newSessionDraft: nextDraft }
    })
    void activateConfigForDirectory(nextDirectory)
  },

  restorePersistedCurrentSession: () => {
    if (get().currentSessionId || get().newSessionDraft?.open) return false

    const target = readPersistedActiveSessionTarget()
    if (!target) return false

    const globalStore = useGlobalSessionsStore.getState()
    if (globalStore.hasLoaded && globalStore.status === "ready") {
      // Archived sessions are valid restore targets too (getDirectoryForSession
      // and sendMessage's existingSession lookup both check archivedSessions) —
      // checking only activeSessions here would clear a perfectly valid
      // persisted target whenever the user reloads while viewing an archived
      // session, permanently losing the "restore last session" behavior for it.
      const sessionExists =
        globalStore.activeSessions.some((session) => session.id === target.sessionId) ||
        globalStore.archivedSessions.some((session) => session.id === target.sessionId)
      if (!sessionExists) {
        clearPersistedActiveSessionTarget()
        return false
      }
    }

    get().setCurrentSession(target.sessionId, target.directory)
    return true
  },

  reconcileCurrentSessionDirectory: () => {
    const sessionId = get().currentSessionId
    if (!sessionId) return false

    const directory = normalizePath(get().getDirectoryForSession(sessionId))
    if (!directory) return false

    const clientDirectory = normalizePath(axCodeClient.getDirectory() ?? null)
    const storeDirectory = normalizePath(useDirectoryStore.getState().currentDirectory ?? null)
    if (clientDirectory === directory && storeDirectory === directory) {
      return false
    }

    get().setCurrentSession(sessionId, directory)
    return true
  },

  clearCurrentSessionIfOutsideDirectory: (directory) => {
    const sessionId = get().currentSessionId
    if (!sessionId) return false

    const sessionDirectory = normalizePath(get().getDirectoryForSession(sessionId))
    const activeDirectory = normalizePath(directory)
    if (!sessionDirectory || !activeDirectory) return false

    // A worktree directory need not equal the project root but still belongs to
    // it. Resolve both sides to their registered project; when either side is
    // not known (the registry or worktree list has not loaded), leave the
    // selection alone rather than guessing and dropping a valid worktree session.
    const projects = useProjectsStore.getState().projects
    const worktrees = get().availableWorktreesByProject
    const sessionProject = resolveProjectForSessionDirectory(projects, worktrees, sessionDirectory)
    const activeProject = resolveProjectForSessionDirectory(projects, worktrees, activeDirectory)
    if (!sessionProject || !activeProject || sessionProject.id === activeProject.id) return false

    get().setCurrentSession(null)
    return true
  },

  resolvePendingDraftWorktreeTarget: (requestId, directory, options) =>
    set((s) => {
      if (!s.newSessionDraft?.open || s.newSessionDraft.pendingWorktreeRequestId !== requestId) return s
      return {
        newSessionDraft: {
          ...s.newSessionDraft,
          selectedProjectId:
            ((options as Record<string, unknown> | undefined)?.projectId as string) ??
            s.newSessionDraft.selectedProjectId ??
            null,
          directoryOverride: normalizePath(directory),
          pendingWorktreeRequestId: null,
          bootstrapPendingDirectory: normalizePath(
            ((options as Record<string, unknown> | undefined)?.bootstrapPendingDirectory as string) ??
              s.newSessionDraft.bootstrapPendingDirectory ??
              null,
          ),
          preserveDirectoryOverride: ((options as Record<string, unknown> | undefined)?.preserveDirectoryOverride ??
            true) as boolean,
        },
      }
    }),

  setDraftBootstrapPendingDirectory: (directory) =>
    set((s) => {
      if (!s.newSessionDraft?.open) return s
      return { newSessionDraft: { ...s.newSessionDraft, bootstrapPendingDirectory: normalizePath(directory) } }
    }),

  setPendingDraftWorktreeRequest: (requestId) =>
    set((s) => {
      if (!s.newSessionDraft?.open) return s
      return { newSessionDraft: { ...s.newSessionDraft, pendingWorktreeRequestId: requestId } }
    }),

  getWorktreeMetadata: (sessionId) => get().worktreeMetadata.get(sessionId),

  dismissPendingChangesBar: (sessionId, signature) => {
    const map = new Map(get().pendingChangesBarDismissed)
    if (signature === null) {
      map.delete(sessionId)
    } else {
      map.set(sessionId, signature)
    }
    set({ pendingChangesBarDismissed: map })
  },

  // ---------------------------------------------------------------------------
  // sendMessage — calls SDK, reads domain data from sync
  // ---------------------------------------------------------------------------
  sendMessage: async (
    content: string,
    providerID: string,
    modelID: string,
    agent?: string,
    attachments?: AttachedFile[],
    agentMentionName?: string,
    additionalParts?: Array<{ text: string; attachments?: AttachedFile[]; synthetic?: boolean }>,
    variant?: string,
    inputMode?: "normal" | "shell",
    options?: SendMessageOptions,
  ) => {
    const draft = get().newSessionDraft
    const startedFromDraft = options?.fromNewSessionDraft ?? (!options?.sessionId && Boolean(draft?.open))
    const refuseDraftSend = (message = INVALID_SEND_TARGET_MESSAGE): never => {
      set({ error: message })
      throw new Error(message)
    }
    if (startedFromDraft && !draft?.open) {
      // Validate the captured draft target before touching the now-selected
      // session's abort flags or changed-files dismissal state.
      refuseDraftSend()
    }
    if (startedFromDraft && options?.draftRevision !== undefined && options.draftRevision !== draftLifecycleRevision) {
      // The caller's text belongs to a draft that has since been replaced or closed;
      // delivering it now would send it to the current draft's target instead.
      refuseDraftSend()
    }

    const trimmedAgent = typeof agent === "string" && agent.trim().length > 0 ? agent.trim() : undefined

    // ---- New session from draft ----
    if (startedFromDraft) {
      const draftRevision = draftLifecycleRevision
      const draftTargetFolderId = draft.targetFolderId
      let draftDirectoryOverride = draft.bootstrapPendingDirectory ?? draft.directoryOverride ?? null
      const draftProjectId = draft.selectedProjectId ?? null

      if (draft.pendingWorktreeRequestId) {
        draftDirectoryOverride = await waitForPendingDraftWorktreeRequest(draft.pendingWorktreeRequestId)
        if (!get().newSessionDraft?.open || draftLifecycleRevision !== draftRevision) {
          refuseDraftSend()
        }
        // Picking another project or branch during the wait replaces the pending request: the worktree it produced is
        // no longer where the draft points, and creating there would leave the draft showing another target. The
        // worktree creator may already have resolved this request onto the draft, which is no retarget.
        const draftAfterWait = get().newSessionDraft
        const stillPending = draftAfterWait?.pendingWorktreeRequestId === draft.pendingWorktreeRequestId
        const resolvedHere =
          !draftAfterWait?.pendingWorktreeRequestId &&
          normalizePath(draftAfterWait?.directoryOverride ?? null) === normalizePath(draftDirectoryOverride)
        if (!stillPending && !resolvedHere) {
          refuseDraftSend(draftRetargetedMessage())
        }
        get().resolvePendingDraftWorktreeTarget(draft.pendingWorktreeRequestId, draftDirectoryOverride)
      }

      // The target this send was admitted for. Retargeting a draft (the branch or project picker) keeps its revision.
      const admittedTarget = draftTargetKey(get().newSessionDraft)

      // Before the session exists: a refused send must leave the draft open and nothing behind.
      const workModeRefusal = await findWorkModeSendRefusal({
        content,
        workMode: options?.workMode,
        providerID,
        modelID,
        inputMode,
        allowUnverifiedToolCalling: options?.allowUnverifiedToolCalling,
      })
      // The check can wait for the command catalog; the draft may have been replaced or retargeted meanwhile. That
      // comes first: a refusal worked out for the old target would be reported on the new one.
      const draftAfterCheck = get().newSessionDraft
      if (!draftAfterCheck?.open || draftLifecycleRevision !== draftRevision) {
        refuseDraftSend()
      }
      if (draftTargetKey(draftAfterCheck) !== admittedTarget) {
        refuseDraftSend(draftRetargetedMessage())
      }
      // The target can be confirmed gone while the send waited (C UX-03); never create a session there.
      const lostTarget = normalizePath(draftAfterCheck.lostTargetDirectory ?? null)
      if (lostTarget && lostTarget === normalizePath(draftDirectoryOverride)) {
        refuseDraftSend(
          formatMessage(useI18nStore.getState().dictionary, "chat.chatInput.sendNeedsTarget", {
            name: lostTarget.split("/").pop() || lostTarget,
          }),
        )
      }
      throwWorkModeRefusal(workModeRefusal)

      const created = await get().createSession(draft.title, draftDirectoryOverride, draft.parentID ?? null)
      if (!created?.id) throw new Error("Failed to create session")

      persistDraftTarget({
        projectId: draftProjectId,
        directory: normalizePath(draftDirectoryOverride ?? created.directory ?? null),
      })

      const draftSyntheticParts = draft.syntheticParts
      // Directory activation loads that project's saved model and can replace
      // the one the user just picked. The prompt was submitted with these
      // values; put them back before anything records the session selection.
      const submittedProviderID = providerID
      const submittedModelID = modelID
      const submittedAgent = trimmedAgent
      const activatedDirectory = normalizePath(draftDirectoryOverride ?? created.directory ?? null)
      await activateConfigForDirectory(activatedDirectory)
      // Activation awaits provider loading. If the user moved to another project
      // during that wait, the setters would write this prompt's model into it.
      if (composerOwnsActivatedDirectory(useConfigStore.getState().activeDirectoryKey, activatedDirectory)) {
        restoreSubmittedComposerSelection(submittedProviderID, submittedModelID, submittedAgent, variant)
      }

      const configState = useConfigStore.getState()
      const draftAgentName = configState.currentAgentName
      const effectiveDraftAgent = submittedAgent ?? draftAgentName
      saveSessionSendSelection(created.id, {
        providerID: submittedProviderID || configState.currentProviderId,
        modelID: submittedModelID || configState.currentModelId,
        agent: effectiveDraftAgent,
        variant,
      })

      const createdDirectory = normalizePath(draftDirectoryOverride ?? created.directory ?? null)

      get().closeNewSessionDraft()
      get().setCurrentSession(created.id, createdDirectory)

      if (draftTargetFolderId) {
        const scopeKey = draftDirectoryOverride || created.directory || null
        if (scopeKey) {
          useSessionFoldersStore.getState().addSessionToFolder(scopeKey, draftTargetFolderId, created.id)
        }
      }

      const mergedAdditionalParts = draftSyntheticParts?.length
        ? [...(additionalParts || []), ...draftSyntheticParts]
        : additionalParts

      if (createdDirectory) {
        // A bootstrap failure must carry the created session's id too: the
        // composer submitted from a draft it has no id for, and the restore path
        // reads the id off the error to file the text and attachments correctly.
        try {
          await waitForWorktreeBootstrap(createdDirectory)
        } catch (error) {
          if (error && typeof error === "object") {
            ;(error as { sessionId?: string }).sessionId = created.id
          }
          throw error
        }
      }

      notifyMessageSent(created.id)

      markPendingUserSendAnimation(created.id)

      const files = attachments?.map(attachmentToRouteFileInput)

      try {
        await routeMessage({
          sessionId: created.id,
          directory: createdDirectory,
          content,
          providerID,
          modelID,
          agent: effectiveDraftAgent,
          agentMentionName,
          variant,
          inputMode,
          messageId: options?.messageId,
          agentTeam: options?.agentTeam,
          workMode: options?.workMode,
          allowUnverifiedToolCalling: options?.allowUnverifiedToolCalling,
          workModeAdmitted: true,
          files,
          additionalParts: mergedAdditionalParts?.map((p) => ({
            text: p.text,
            synthetic: p.synthetic,
            files: p.attachments?.map(attachmentToRouteFileInput),
          })),
        })
      } catch (error) {
        // The composer submitted from a draft it has no id for; this is the session the send
        // belonged to, so a failed send can restore its text and attachments there (and only
        // while that session is still on screen) if the user switched away in the meantime.
        if (error && typeof error === "object") {
          ;(error as { sessionId?: string }).sessionId = created.id
        }
        throw error
      }
      return
    }

    // ---- Existing session ----
    const targetSessionId = normalizeSessionId(options?.sessionId ?? get().currentSessionId)
    if (!targetSessionId) {
      set({ error: INVALID_SEND_TARGET_MESSAGE })
      throw new Error(INVALID_SEND_TARGET_MESSAGE)
    }

    const sessionAgentSelection = useSelectionStore.getState().getSessionAgentSelection(targetSessionId)
    const configAgentName = useConfigStore.getState().currentAgentName
    const existingSession =
      getAllSyncSessions().find((session) => session.id === targetSessionId) ??
      useGlobalSessionsStore.getState().activeSessions.find((session) => session.id === targetSessionId) ??
      useGlobalSessionsStore.getState().archivedSessions.find((session) => session.id === targetSessionId)
    if (isLegacyWorkSession(existingSession) || sessionAgentSelection === "work" || trimmedAgent === "work") {
      set({ error: WORK_SESSION_SEND_DISABLED })
      throw new Error(WORK_SESSION_SEND_DISABLED)
    }
    const currentSessionDirectory = get().getDirectoryForSession(targetSessionId)
    const commandCatalogDirectory =
      currentSessionDirectory !== axCodeClient.getDirectory() ? currentSessionDirectory : undefined
    const effectiveAgent = trimmedAgent || sessionAgentSelection || configAgentName || undefined

    // Before the selection is saved or the message-sent notification goes out for a refused send.
    throwWorkModeRefusal(
      await findWorkModeSendRefusal({
        content,
        workMode: options?.workMode,
        providerID,
        modelID,
        inputMode,
        allowUnverifiedToolCalling: options?.allowUnverifiedToolCalling,
        commandCatalogDirectory,
      }),
    )

    if (!currentSessionDirectory) {
      const error = formatMessage(useI18nStore.getState().dictionary, "chat.chatInput.sessionDirectoryUnavailable")
      set({ error })
      throw new Error(error)
    }
    await waitForWorktreeBootstrap(currentSessionDirectory)

    const dismissed = new Map(get().pendingChangesBarDismissed)
    if (dismissed.delete(targetSessionId)) set({ pendingChangesBarDismissed: dismissed })
    // A new turn supersedes the recorded abort and re-arms the working indicator.
    get().acknowledgeSessionAbort(targetSessionId)

    if (effectiveAgent) {
      useSelectionStore.getState().saveSessionAgentSelection(targetSessionId, effectiveAgent)
      useSelectionStore
        .getState()
        .saveAgentModelVariantForSession(targetSessionId, effectiveAgent, providerID, modelID, variant)
    }

    const viewportState = useViewportStore.getState()
    const memState = viewportState.sessionMemoryState.get(targetSessionId)
    if (!memState || !memState.lastUserMessageAt) {
      const newMemState = new Map(viewportState.sessionMemoryState)
      newMemState.set(targetSessionId, {
        viewportAnchor: 0,
        isStreaming: false,
        lastAccessedAt: Date.now(),
        backgroundMessageCount: 0,
        ...memState,
        lastUserMessageAt: Date.now(),
      })
      useViewportStore.setState({ sessionMemoryState: newMemState })
    }

    notifyMessageSent(targetSessionId)

    markPendingUserSendAnimation(targetSessionId)

    const files = attachments?.map(attachmentToRouteFileInput)

    await routeMessage({
      sessionId: targetSessionId,
      directory: currentSessionDirectory,
      commandCatalogDirectory:
        currentSessionDirectory !== axCodeClient.getDirectory() ? currentSessionDirectory : commandCatalogDirectory ?? undefined,
      messageId: options?.messageId,
      agentTeam: options?.agentTeam,
      workMode: options?.workMode,
      allowUnverifiedToolCalling: options?.allowUnverifiedToolCalling,
      workModeAdmitted: true,
      content,
      providerID,
      modelID,
      agent: effectiveAgent,
      agentMentionName,
      variant,
      inputMode,
      files,
      additionalParts: additionalParts?.map((p) => ({
        text: p.text,
        synthetic: p.synthetic,
        files: p.attachments?.map(attachmentToRouteFileInput),
      })),
    })
  },

  // ---------------------------------------------------------------------------
  // createSession
  // ---------------------------------------------------------------------------
  createSession: async (title, directoryOverride, parentID) => {
    const draft = get().newSessionDraft
    const revisionAtStart = draftLifecycleRevision
    const targetFolderId = draft.targetFolderId
    // Closing the draft leaves no draft and no selected session, so the chat container
    // opens a generic draft to keep the composer available. The flag tells that auto-open
    // this draft belongs to an in-flight create: it must not bump the lifecycle revision,
    // or restoreDraft's guard would refuse to put the original draft back. Hold it until
    // this call either selects the created session or restores the draft.
    set({ draftCreateInFlight: true })
    get().closeNewSessionDraft()

    // The draft carries the project, parent session, folder and composed parts the user chose, and
    // it is closed before a request that can fail. Without putting it back, the retry starts a
    // session in whatever directory the app happens to be on instead of the one the user picked.
    // But only put it back when nothing replaced it: a draft opened while this request was in
    // flight belongs to a newer target, and restoring over it would silently overwrite it.
    const restoreDraft = () => {
      if (draft?.open && draftLifecycleRevision === revisionAtStart + 1) {
        set({ newSessionDraft: draft })
      }
    }

    try {
      const dir = directoryOverride ?? axCodeClient.getDirectory()
      const session = await createSessionAction(title, dir, parentID ?? null)
      if (!session) {
        restoreDraft()
        return null
      }

      if (targetFolderId) {
        const scopeKey = directoryOverride || get().lastLoadedDirectory || session.directory
        if (scopeKey) {
          useSessionFoldersStore.getState().addSessionToFolder(scopeKey, targetFolderId, session.id)
        }
      }

      return session
    } catch (e) {
      console.error("[session-ui-store] createSession failed", e)
      restoreDraft()
      set({ error: e instanceof Error ? e.message : String(e) })
      return null
    } finally {
      set({ draftCreateInFlight: false })
    }
  },

  // ---------------------------------------------------------------------------
  // deleteSession — calls SDK, SSE event updates child store
  // ---------------------------------------------------------------------------
  deleteSession: (id) => deleteSessionAction(id),

  deleteSessions: async (ids) => {
    const deletedIds: string[] = []
    const failedIds: string[] = []
    for (const id of ids) {
      // Bulk callers surface an aggregate toast — suppress the per-id one.
      const ok = await deleteSessionAction(id, { notify: false })
      if (ok) deletedIds.push(id)
      else failedIds.push(id)
    }
    return { deletedIds, failedIds }
  },

  archiveSession: (id) => archiveSessionAction(id),

  archiveSessions: async (ids) => {
    const archivedIds: string[] = []
    const failedIds: string[] = []
    for (const id of ids) {
      // Bulk callers surface an aggregate toast — suppress the per-id one.
      const ok = await archiveSessionAction(id, { notify: false })
      if (ok) archivedIds.push(id)
      else failedIds.push(id)
    }
    return { archivedIds, failedIds }
  },

  unarchiveSession: (id) => unarchiveSessionAction(id),

  // ---------------------------------------------------------------------------
  // updateSessionTitle — calls SDK, SSE event updates child store
  // ---------------------------------------------------------------------------
  updateSessionTitle: async (sessionId, title) => {
    await updateSessionTitleAction(sessionId, title)
  },

  validateSessionMoveTarget: async (sessionId, targetDirectory) => {
    return validateSessionMoveTargetAction(sessionId, targetDirectory)
  },

  moveSession: async (sessionId, targetDirectory) => {
    const session = await moveSessionAction(sessionId, targetDirectory)
    const { dictionary } = useI18nStore.getState()
    toast.success(formatMessage(dictionary, "chat.sessionMove.toast.moved"))
    return session
  },

  shareSession: async (sessionId) => {
    return shareSessionAction(sessionId)
  },

  unshareSession: async (sessionId) => {
    return unshareSessionAction(sessionId)
  },

  // ---------------------------------------------------------------------------
  // revertToMessage — delegates to session-actions (single implementation)
  // ---------------------------------------------------------------------------
  revertToMessage: async (sessionId, messageId) => {
    // Ensure the complete message range is present before applying the revert
    // marker. Reverted UI is derived from session.revert + stored messages.
    await refetchSessionMessages(sessionId)
    await revertToMessageAction(sessionId, messageId)
  },

  applyRollbackPoint: async (sessionId, input) => {
    await applyRollbackPointAction(sessionId, input)
    const { dictionary } = useI18nStore.getState()
    toast.success(formatMessage(dictionary, "chat.timeline.rollback.toast.applied"))
  },

  // ---------------------------------------------------------------------------
  // handleSlashUndo — reads from sync, records history for redo
  // ---------------------------------------------------------------------------
  handleSlashUndo: async (sessionId) => {
    const messages = getSyncMessages(sessionId)
    const sessions = getSyncSessions()
    const currentSession = sessions.find((s) => s.id === sessionId)

    const userMessages = messages.filter((m) => m.role === "user")
    if (userMessages.length === 0) return

    const revertToId = currentSession?.revert?.messageID
    let targetMessage: (typeof messages)[number] | undefined
    if (revertToId) {
      targetMessage = getPreviousUserMessageBefore(userMessages, revertToId)
    } else {
      targetMessage = userMessages[userMessages.length - 1]
    }

    if (!targetMessage) return

    // Read target message parts BEFORE calling revertToMessage.
    // revertToMessage optimistically deletes messages from the sync store
    // before the API call, so getSyncParts must run first.
    const targetParts = getSyncParts(targetMessage.id)
    const textPart = targetParts.find((p: Part) => p.type === "text") as TextPart | undefined
    const preview = textPart?.text
      ? String(textPart.text).slice(0, 50) + (textPart.text.length > 50 ? "..." : "")
      : "[No text]"

    // revertToMessage handles the redo stack push internally
    await get().revertToMessage(sessionId, targetMessage.id)

    const { dictionary } = useI18nStore.getState()
    toast.success(formatMessage(dictionary, "chat.revert.toast.undo", { preview }))
  },

  // ---------------------------------------------------------------------------
  // handleSlashRedo — moves the authoritative revert marker forward
  // ---------------------------------------------------------------------------
  handleSlashRedo: async (sessionId, options) => {
    if (options?.fullUnrevert) {
      await unrevertSession(sessionId)
      const { dictionary } = useI18nStore.getState()
      toast.success(formatMessage(dictionary, "chat.revert.toast.restored"))
      return
    }

    const sessions = getSyncSessions()
    const currentSession = sessions.find((s) => s.id === sessionId)
    const revertToId = currentSession?.revert?.messageID
    if (!revertToId) return

    await refetchSessionMessages(sessionId)
    const messages = getSyncMessages(sessionId)
    const userMessages = messages.filter((m) => m.role === "user")
    const targetMessage = getNextUserMessageAfter(userMessages, revertToId)

    if (targetMessage) {
      await get().revertToMessage(sessionId, targetMessage.id)
      const { dictionary } = useI18nStore.getState()
      toast.success(formatMessage(dictionary, "chat.revert.toast.redo"))
      return
    }

    await unrevertSession(sessionId)
    const { dictionary } = useI18nStore.getState()
    toast.success(formatMessage(dictionary, "chat.revert.toast.restored"))
  },

  // ---------------------------------------------------------------------------
  // forkFromMessage — delegates to session-actions (handles text + sidebar)
  // ---------------------------------------------------------------------------
  forkFromMessage: async (sessionId, messageId) => {
    const sessions = getSyncSessions()
    const existingSession = sessions.find((s) => s.id === sessionId)
    if (!existingSession) return

    try {
      await forkFromMessageAction(sessionId, messageId)

      toast.success(
        formatMessage(useI18nStore.getState().dictionary, "chat.fork.toast.success", { title: existingSession.title }),
      )
    } catch (error) {
      console.error("Failed to fork session:", error)
      toast.error(formatMessage(useI18nStore.getState().dictionary, "chat.fork.toast.failed"))
    }
  },

  setMessageFeedback: async (sessionId, messageId, feedback) => {
    await setMessageFeedbackAction(sessionId, messageId, feedback)
  },

  // ---------------------------------------------------------------------------
  // createSessionFromAssistantMessage — reads from sync
  // ---------------------------------------------------------------------------
  createSessionFromAssistantMessage: async (sourceMessageId) => {
    if (!sourceMessageId) return

    // Find which session this message belongs to by scanning sync state
    const state = getDirectoryState()
    if (!state) return

    let sourceSessionId: string | undefined
    let sourceMessage: Message | undefined

    for (const [sid, msgs] of Object.entries(state.message ?? {})) {
      const found = msgs.find((m) => m.id === sourceMessageId)
      if (found) {
        sourceSessionId = sid
        sourceMessage = found
        break
      }
    }

    if (!sourceMessage || sourceMessage.role !== "assistant") return

    const sourceParts = getSyncParts(sourceMessageId)
    const assistantPlanText = flattenAssistantTextParts(sourceParts)
    if (!assistantPlanText.trim()) return

    const directory = resolveSessionDirectory(sourceSessionId ?? null, (sid) => get().worktreeMetadata.get(sid))

    const { currentProviderId, currentModelId, currentAgentName } = useConfigStore.getState()
    const sourceChoice = sourceSessionId ? get().getLastUserChoice(sourceSessionId) : null
    const lastUsedProvider = useSelectionStore.getState().lastUsedProvider
    const sendChoice = resolveAssistantForkSendChoice(sourceChoice, {
      providerID: currentProviderId,
      modelID: currentModelId,
      agent: currentAgentName,
      lastUsedProvider,
    })

    if (!sendChoice) return

    const session = await get().createSession(undefined, directory ?? null, null)
    if (!session) return

    try {
      await axCodeClient.sendMessage({
        id: session.id,
        directory: normalizePath(session.directory) ?? directory ?? undefined,
        providerID: sendChoice.providerID,
        modelID: sendChoice.modelID,
        text: assistantPlanText,
        prefaceText: EXECUTION_FORK_META_TEXT,
        agent: sendChoice.agent,
        variant: sendChoice.variant,
      })
    } catch (error) {
      // The caller fires this as `void`, so a rejected send was an unhandled rejection and
      // left the user on the newly created, empty session with no error shown. The session is
      // kept: it was created and selected successfully, and the user can retry from it.
      console.error("[session-ui-store] createSessionFromAssistantMessage send failed", error)
      set({ error: error instanceof Error ? error.message : String(error) })
    }
  },

  // ---------------------------------------------------------------------------
  // Data access helpers — read from sync
  // ---------------------------------------------------------------------------
  getSessionsByDirectory: (directory) => {
    const nd = normalizePath(directory)
    if (!nd) return []
    const sessions = getAllSyncSessions()
    return sessions.filter((s) => resolveDirectoryKey(s) === nd)
  },

  getDirectoryForSession: (sessionId) => {
    const attachmentDirectory = getAttachedSessionDirectory(getAttachmentForSession(sessionId))
    if (attachmentDirectory) return attachmentDirectory
    const sessions = getAllSyncSessions()
    const session = sessions.find((s) => s.id === sessionId)
    const syncDirectory = session ? resolveDirectoryKey(session) : null
    if (syncDirectory) return syncDirectory
    const globalStore = useGlobalSessionsStore.getState()
    const globalSession = [...globalStore.activeSessions, ...globalStore.archivedSessions].find(
      (s) => s.id === sessionId,
    )
    if (globalSession) return resolveGlobalSessionDirectory(globalSession)
    return null
  },

  getLastUserChoice: (sessionId) => {
    const directory = get().getDirectoryForSession(sessionId) ?? undefined
    const messages = getSyncMessages(sessionId, directory)
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      const message = messages[i] as Message & {
        model?: { providerID?: string; modelID?: string; variant?: string }
        variant?: string
        mode?: string
      }
      if (message.role !== "user") {
        continue
      }

      return extractMessageModelRef(message)
    }
    return null
  },

  getCurrentAgent: (sessionId) => {
    return useSelectionStore.getState().sessionAgentSelections.get(sessionId) ?? undefined
  },

  debugSessionMessages: async (sessionId) => {
    const msgs = getSyncMessages(sessionId)
    const sessions = getSyncSessions()
    const session = sessions.find((s) => s.id === sessionId)
    console.log(`Debug session ${sessionId}:`, {
      session,
      messageCount: msgs.length,
      messages: msgs.map((m) => ({
        id: m.id,
        role: m.role,
        tokens: m.role === "assistant" ? m.tokens : undefined,
      })),
    })
  },

  // ---------------------------------------------------------------------------
  // Plan mode availability tracking
  // ---------------------------------------------------------------------------
  markSessionPlanAvailable: (sessionId) => {
    set((state) => {
      if (state.sessionPlanAvailable.get(sessionId) === true) {
        return state
      }
      const next = new Map(state.sessionPlanAvailable)
      next.set(sessionId, true)
      return { sessionPlanAvailable: next }
    })
  },

  isSessionPlanAvailable: (sessionId) => {
    return get().sessionPlanAvailable.get(sessionId) ?? false
  },
}))

/** The draft lifecycle revision, for callers that must detect a draft swap mid-flight. */
export const getNewSessionDraftRevision = (): number => draftLifecycleRevision
