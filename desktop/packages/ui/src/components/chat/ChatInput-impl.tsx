import React from "react"
import { useComposerToastClearance } from "@/hooks/useComposerToastClearance"
import { Textarea } from "@/components/ui/textarea"
import { useConfigStore } from "@/stores/useConfigStore"
import { useAgentsStore } from "@/stores/useAgentsStore"
import { useUIStore } from "@/stores/useUIStore"
import {
  isQueuedMessageSendable,
  MESSAGE_QUEUE_MAX_PER_SESSION,
  useMessageQueueStore,
  type QueuedMessage,
} from "@/stores/messageQueueStore"
import { useSessionUIStore, getNewSessionDraftRevision } from "@/sync/session-ui-store"
import { getNextUserMessageAfter, getRevertedUserMessages } from "@/sync/revert-order"
import { useSelectionStore } from "@/sync/selection-store"
import { PartMap } from "@/sync/part-map"
import { useInputStore } from "@/sync/input-store"
import type { AttachedFile } from "@/stores/types/sessionTypes"
import * as sessionActions from "@/sync/session-actions"
import { useDirectorySync, useSessionDirectory, useUserMessageHistory } from "@/sync/sync-context"
import {
  buildInlineCommentSessionKey,
  toRestorableInlineCommentDraft,
  useInlineCommentDraftStore,
  type InlineCommentDraft,
} from "@/stores/useInlineCommentDraftStore"
import { useSnippetsStore } from "@/stores/useSnippetsStore"
import { appendInlineComments } from "@/lib/messages/inlineComments"
import { renderMagicPrompt } from "@/lib/magicPrompts"
import { AttachedFilesList } from "./FileAttachment"
import { LazyToolOutputDialog } from "./message/LazyToolOutputDialog"
import type { ToolPopupContent } from "./message/types"
import { QueuedMessageChips } from "./QueuedMessageChips"

import { FileMentionAutocomplete, type FileMentionHandle } from "./FileMentionAutocomplete"
import { CommandAutocomplete, type CommandAutocompleteHandle, type CommandInfo } from "./CommandAutocomplete"
import { SkillAutocomplete, type SkillAutocompleteHandle } from "./SkillAutocomplete"
import { SnippetAutocomplete, type SnippetAutocompleteHandle } from "./SnippetAutocomplete"
import { cn, formatDirectoryName, isMacOS } from "@/lib/utils"
import { ModelControls } from "./ModelControls"
import { ExecutionModeSelector } from "./ExecutionModeSelector"
import { ComposerRunSettings } from "./ComposerRunSettings"
import { AgentTeamRow } from "./AgentTeamRow"
import { WorkModeSelector } from "./WorkModeSelector"
import { SandboxToggle } from "./SandboxToggle"
import { parseAgentMentions } from "@/lib/messages/agentMentions"
import { appendQueuedContentToDraft } from "@/lib/messages/queuedMessageDraft"
import { StatusRow } from "./StatusRow"
import { PendingChangesBar } from "./PendingChangesBar"
import { DoneNotCommittedNudge } from "./DoneNotCommittedNudge"
import { recordRecentPrompt } from "@/lib/recentPrompts"
import { appendPromptHistory, listPromptHistory } from "@/lib/promptHistoryApi"
import {
  appendLocalRecall,
  applyPromptHistoryLoad,
  mergePromptRecall,
  promptRecallHistoryForNavigation,
  promptTextToRemember,
  retainUnseenPending,
  stepPromptRecall,
  unseenPendingEntries,
  type PendingPromptRecall,
  type PromptRecallEntry,
} from "@/lib/promptHistoryRecall"
import { useEffectiveDirectory } from "@/hooks/useEffectiveDirectory"
import { useNudgeDismissedAt, useSessionRunEndedAt } from "@/sync/run-state-store"
import { useGlobalSessionStatus, useSessionPermissions } from "@/sync/sync-context"
import { useChatSurfaceMode } from "./useChatSurfaceMode"
import { useCurrentSessionActivity } from "@/hooks/useSessionActivity"
import { isQueuedAutoSendHeld, markQueuedEntryInFlight } from "@/hooks/useQueuedMessageAutoSend"
import { draftSendNeedsModel, draftSetup, draftTargetState } from "@/lib/draftSetup"
import { toast } from "@/components/ui"
import { Button } from "@/components/ui/button"
import { isDesktopShell } from "@/lib/desktop"
import { listenDesktopNativeDragDrop, readDesktopFile } from "@/lib/desktopNative"
import { isIMECompositionEvent } from "@/lib/ime"
import { parseChatSlashCommand } from "./chatInputSlashCommand"
import { isQueueableMessage } from "./queuedMessageRouting"
import { StopIcon } from "@/components/icons/StopIcon"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { getCycledPrimaryAgentName } from "@/lib/modelControlUtils"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { API_ENDPOINTS } from "@/lib/http"
import { useThemeSystem } from "@/contexts/useThemeSystem"
import { GitHubIssuePickerDialog } from "@/components/session/GitHubIssuePickerDialog"
import { GitHubPrPickerDialog } from "@/components/session/GitHubPrPickerDialog"
import { Icon } from "@/components/icon/Icon"
import { useProjectKnowledge, projectKnowledgeFileLabel } from "@/hooks/useProjectKnowledge"
import { isLegacyWorkSession, WORK_SESSION_SEND_DISABLED } from "@/lib/workSession"
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore"
import { useChatSearchDirectory } from "@/hooks/useChatSearchDirectory"
import { axCodeClient, ascendingId } from "@/lib/ax-code/client"
import { formatSdkError } from "@/lib/ax-code/sdkError"
import { useProjectsStore } from "@/stores/useProjectsStore"
import { PROJECT_COLOR_MAP, PROJECT_ICON_MAP, getProjectIconImageUrl } from "@/lib/projectMeta"
import { useGitBranches, useGitStore, useIsGitRepo } from "@/stores/useGitStore"
import { useDirectoryStore } from "@/stores/useDirectoryStore"
import { useAgentTeamStore } from "@/stores/useAgentTeamStore"
import { useWorkModeStore } from "@/stores/useWorkModeStore"
import { usableAgentTeam, type AgentTeamState } from "@/lib/agentTeam"
import { parseWorkMode, workModeBlockedReasonOfError, type WorkModeId } from "@/lib/workMode"
import { openProjectFolder } from "@/lib/projectOpen"
import { ProjectSwitcher } from "@/components/chat/ProjectSwitcher"
import { useSkillsStore } from "@/stores/useSkillsStore"
import { useCommandsStore } from "@/stores/useCommandsStore"
import { useRuntimeAPIs } from "@/hooks/useRuntimeAPIs"
import { createWorktreeDraft } from "@/lib/worktreeSessionCreator"
import { buildSessionTargetOptions } from "@/sync/session-worktree-contract"
import { usePermissionStore } from "@/stores/permissionStore"
import { extractGitChangedFiles } from "./changedFiles"
import { useI18n } from "@/lib/i18n"
import { fetchResponseStyleInstruction } from "@/lib/responseStyle"
import { wrapSystemReminder } from "@/lib/systemReminder"
import { getGlobalSyncSessionStatus, getSyncMessages } from "@/sync/sync-refs"
import { eventMatchesShortcut, getEffectiveShortcutCombo, normalizeCombo } from "@/lib/shortcuts"
import { getSafeExternalUrl, openExternalUrl } from "@/lib/url"
import { isSyntheticPart } from "@/lib/messages/synthetic"
import {
  buildHighlightParts,
  mentionRangesToHighlightRanges,
  tokenizeMarkdown,
  type HighlightRange,
  type MentionRange,
} from "./composerHighlight"
import { getLiveDraft, getStoredDraft, saveStoredDraft } from "./chatInputDraftPersistence"
import {
  buildMentionDropInsertion,
  collectComposerMentionRanges,
  detectMentionQueryAtCursor,
  detectTriggerQueryAtCursor,
  extractInlineFileMentions as extractInlineFileMentionsFromText,
  filterMissingInlineAttachments,
  insertMentionAtCursor,
  insertTriggerAtCursor,
  isInlineServerAttachment,
  loadConfirmedMentions,
  normalizeDroppedFilePath as normalizeDroppedPath,
  resolveFileMentionDeletion,
  resolveFileMentionPath,
  saveConfirmedMentions,
  toServerFileUrl,
} from "./chatInputMentions"
import { removeMentionQueryAtCursor } from "./contextMention"
import { useChatInputDraftPersistence } from "./hooks/useChatInputDraftPersistence"
import { useFencedCodeHighlighter } from "./useFencedCodeHighlighter"
import {
  assignImageAttachmentFilenames,
  buildAttachmentCitationText,
  findAttachmentCitationRanges,
} from "./attachmentCitations"
import type { Message, Part } from "@defai-digital/ax-code-sdk/v2/client"
import { normalizePathSeparators } from "@/lib/pathValues"
import { normalizeProjectPath } from "@/lib/projectResolution"

/** Select value of a draft target that is gone; never a real directory (C UX-03). */
const LOST_DRAFT_TARGET_PREFIX = "lost-target:"

/** The mode the chip shows. A send carries it as request data; the send path never reads the chip. */
const composerWorkModeForSend = (): WorkModeId =>
  useWorkModeStore.getState().getMode(useDirectoryStore.getState().currentDirectory)

const MAX_VISIBLE_TEXTAREA_LINES = 8
const EMPTY_QUEUE: QueuedMessage[] = []
const EMPTY_MESSAGES: Message[] = []
// Single-line URL pasted over a selection becomes a markdown link.
const PASTE_LINK_URL_PATTERN = /^(https?:\/\/|mailto:)\S+$/i
const INLINE_SKILL_TOKEN_PATTERN = /(^|\s)\/([a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?)/g
const COMPACT_CHAT_PLACEHOLDER_MAX_WIDTH = 560
/** Below this the run settings share one control: printing each state would leave no room for the model name. */
const LABELLED_RUN_SETTINGS_MIN_WIDTH = 680
const renameFileForAttachmentCitation = (file: File, filename: string): File => {
  if (file.name === filename) {
    return file
  }

  return new File([file], filename, {
    type: file.type,
    lastModified: file.lastModified,
  })
}

const buildImagePasteInsertion = (pastedText: string, citationText: string): string => {
  const text = pastedText
  if (!text) {
    return citationText
  }
  return `${text}${/\s$/.test(text) ? "" : " "}${citationText}`
}

const withInlineInsertionBoundaries = (content: string, before: string, after: string): string => {
  if (!content) {
    return content
  }

  const needsLeadingSpace = before.length > 0 && !/\s$/.test(before) && !/^\s/.test(content) && !/[([{]$/.test(before)
  const needsTrailingSpace =
    after.length > 0 && !/\s$/.test(content) && !/^\s/.test(after) && !/^[\])}.,;:!?]/.test(after)

  return `${needsLeadingSpace ? " " : ""}${content}${needsTrailingSpace ? " " : ""}`
}

const collectInlineSkillMentions = (text: string, skillNames: Set<string>): string[] => {
  const mentions: string[] = []
  INLINE_SKILL_TOKEN_PATTERN.lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = INLINE_SKILL_TOKEN_PATTERN.exec(text)) !== null) {
    const name = match[2] || ""
    if (!skillNames.has(name) || mentions.includes(name)) {
      continue
    }
    mentions.push(name)
  }
  return mentions
}

const buildSkillMentionInstruction = (skillNames: string[]): string | null => {
  if (skillNames.length === 0) return null
  const formatted = skillNames.map((name) => `/${name}`).join(", ")
  return `The user explicitly mentioned these skills in their message: ${formatted}. Use the corresponding skill tool when it is relevant to accomplishing the user's request.`
}

const hasUserMessages = (sessionId: string, directory?: string) => {
  return getSyncMessages(sessionId, directory).some((message) => message.role === "user")
}

const getRevertedPreview = (parts: Part[], fallback: string): string => {
  const text = parts
    .filter((part) => part.type === "text" && !isSyntheticPart(part))
    .map((part) => {
      const record = part as Record<string, unknown>
      return typeof record.text === "string" ? record.text : typeof record.content === "string" ? record.content : ""
    })
    .join("\n")
    .replace(/\s+/g, " ")
    .trim()

  if (text) return text
  const filePart = parts.find((part) => part.type === "file") as (Part & { filename?: string }) | undefined
  return filePart?.filename ? `[${filePart.filename}]` : fallback
}

const normalizePath = normalizeProjectPath

// Mirrors the refusal sendMessage raises for a stale send target, so a draft that was
// retargeted while its prompt rendered fails through the same recovery path.
const INVALID_SEND_TARGET_MESSAGE = "Cannot send message without an active session or draft"

// The auto-sender defers a queued entry while the session shows an unseen error or was
// aborted within this window. An entry that lands after the busy -> idle edge has to
// honor the same holds instead of dispatching itself immediately.
const QUEUED_ABORT_HOLD_MS = 2000

const getProjectDisplayLabel = (project: { label?: string; path: string }): string => {
  const label = project.label?.trim()
  if (label) {
    return label
  }
  return formatDirectoryName(project.path)
}

const getProjectIconColor = (projectColor?: string | null): string | undefined => {
  if (!projectColor) {
    return undefined
  }
  return PROJECT_COLOR_MAP[projectColor] ?? undefined
}

const MemoModelControls = React.memo(ModelControls)
const MemoStatusRow = React.memo(StatusRow)

type RevertedMessageDockProps = {
  sessionId: string | null
  directory?: string
}

// Exposed for unit testing the click guards. Not part of the stable consumer surface.
export const RevertedMessageDock: React.FC<RevertedMessageDockProps> = React.memo(({ sessionId, directory }) => {
  const { t } = useI18n()
  const revertToMessage = useSessionUIStore((s) => s.revertToMessage)
  const forkFromMessage = useSessionUIStore((s) => s.forkFromMessage)
  const handleSlashRedo = useSessionUIStore((s) => s.handleSlashRedo)
  const [restoringId, setRestoringId] = React.useState<string | null>(null)
  const [forkingId, setForkingId] = React.useState<string | null>(null)
  // The state above drives the dimmed row, but it is not a guard: two clicks in the same tick both
  // read it before React re-renders, and each sent its own revert, so the session came back reverted
  // past the row the user asked for. QuestionCard and PermissionCard guard the same way, with a ref
  // that is written synchronously.
  const restoringRef = React.useRef<string | null>(null)
  const forkingRef = React.useRef<string | null>(null)
  const [collapsed, setCollapsed] = React.useState(true)
  const revertMessageID = useDirectorySync(
    React.useCallback(
      (state) => {
        if (!sessionId) return undefined
        const session = state.session.find((item) => item.id === sessionId)
        return (session as { revert?: { messageID?: string } } | undefined)?.revert?.messageID
      },
      [sessionId],
    ),
    directory,
  )
  const sessionMessages = useDirectorySync(
    React.useCallback(
      (state) => (sessionId ? (state.message[sessionId] ?? EMPTY_MESSAGES) : EMPTY_MESSAGES),
      [sessionId],
    ),
    directory,
  )
  // Only the revert popover reads parts. Subscribing to the whole map otherwise re-renders
  // the composer on every streamed delta of any message in the directory.
  const partsByMessage = useDirectorySync(
    React.useCallback((state) => (revertMessageID ? state.part : PartMap.EMPTY), [revertMessageID]),
    directory,
  )

  const userMessages = React.useMemo(
    () => sessionMessages.filter((message): message is Message & { role: "user" } => message.role === "user"),
    [sessionMessages],
  )
  const noTextContent = t("chat.revertPopover.noTextContent")
  const items = React.useMemo(() => {
    if (!revertMessageID) return []
    return getRevertedUserMessages(sessionMessages, revertMessageID).map((message) => ({
      id: message.id,
      text: getRevertedPreview(partsByMessage.get(message.id) ?? [], noTextContent),
    }))
  }, [noTextContent, partsByMessage, revertMessageID, sessionMessages])
  const firstRevertedMessageId = items[0]?.id

  React.useEffect(() => {
    setCollapsed(true)
  }, [revertMessageID, firstRevertedMessageId])

  const handleRestore = React.useCallback(
    async (messageId: string) => {
      if (!sessionId || restoringRef.current) return
      restoringRef.current = messageId
      setRestoringId(messageId)
      try {
        const nextMessage = getNextUserMessageAfter(userMessages, messageId)
        if (nextMessage) {
          await revertToMessage(sessionId, nextMessage.id)
        } else {
          await handleSlashRedo(sessionId, { fullUnrevert: true })
        }
      } finally {
        restoringRef.current = null
        setRestoringId(null)
      }
    },
    [handleSlashRedo, revertToMessage, sessionId, userMessages],
  )

  const handleRedoAll = React.useCallback(async () => {
    if (!sessionId || restoringRef.current) return
    restoringRef.current = "all"
    setRestoringId("all")
    try {
      await handleSlashRedo(sessionId, { fullUnrevert: true })
    } finally {
      restoringRef.current = null
      setRestoringId(null)
    }
  }, [handleSlashRedo, sessionId])

  const handleFork = React.useCallback(
    async (messageId: string) => {
      if (!sessionId || forkingRef.current) return
      forkingRef.current = messageId
      setForkingId(messageId)
      try {
        await forkFromMessage(sessionId, messageId)
      } catch (error) {
        console.error("[ChatInput] Fork failed:", error)
        toast.error(t("chat.revertPopover.forkFailed.title"), {
          description: error instanceof Error ? error.message : t("chat.revertPopover.forkFailed.retry"),
        })
      } finally {
        forkingRef.current = null
        setForkingId(null)
      }
    },
    [forkFromMessage, sessionId, t],
  )

  if (!sessionId || items.length === 0) return null

  return (
    <div className="pb-2 w-full px-1">
      <div className="rounded-xl border border-border/60 bg-[var(--surface-elevated)] text-[var(--surface-elevated-foreground)] shadow-sm overflow-hidden">
        <div className="flex w-full items-center gap-2 px-3 py-2">
          <button
            type="button"
            className="flex min-w-0 flex-1 items-center gap-2 text-left hover:bg-[var(--interactive-hover)] transition-colors rounded-md"
            onClick={() => setCollapsed((value) => !value)}
            aria-expanded={!collapsed}
          >
            <span className="typography-ui-label font-medium text-foreground flex-shrink-0">
              {t("chat.revertPopover.titleWithCount", { count: items.length })}
            </span>
            <Icon
              name="arrow-down-s"
              className={cn("ml-auto h-4 w-4 text-muted-foreground transition-transform", !collapsed && "rotate-180")}
              aria-hidden="true"
            />
          </button>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            aria-label={t("chat.revertIndicator.redoAria")}
            disabled={Boolean(restoringId || forkingId)}
            onClick={() => {
              void handleRedoAll()
            }}
          >
            {restoringId === "all" ? (
              <Icon name="loader-4" className="h-3 w-3 animate-spin" aria-hidden="true" />
            ) : (
              <Icon name="arrow-go-forward" className="h-3 w-3" aria-hidden="true" />
            )}
            {t("chat.revertIndicator.redo")}
          </Button>
        </div>
        {!collapsed && (
          <div className="px-3 pb-3 flex flex-col gap-1.5 max-h-[10.5rem] overflow-y-auto">
            {items.map((item) => (
              <div key={item.id} className="flex min-w-0 items-center gap-2 py-1">
                <span className="min-w-0 flex-1 truncate typography-ui-label text-foreground">{item.text}</span>
                <Button
                  type="button"
                  variant="secondary"
                  size="xs"
                  disabled={Boolean(restoringId || forkingId)}
                  onClick={() => {
                    void handleFork(item.id)
                  }}
                >
                  {forkingId === item.id ? (
                    <Icon name="loader-4" className="h-3 w-3 animate-spin" aria-hidden="true" />
                  ) : (
                    <Icon name="git-branch" className="h-3 w-3" aria-hidden="true" />
                  )}
                  {t("chat.revertPopover.fork")}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="xs"
                  disabled={Boolean(restoringId || forkingId)}
                  onClick={() => {
                    void handleRestore(item.id)
                  }}
                >
                  {restoringId === item.id ? (
                    <Icon name="loader-4" className="h-3 w-3 animate-spin" aria-hidden="true" />
                  ) : (
                    <Icon name="arrow-go-forward" className="h-3 w-3" aria-hidden="true" />
                  )}
                  {t("chat.revertPopover.restore")}
                </Button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
})

RevertedMessageDock.displayName = "RevertedMessageDock"

type ComposerAttachmentControlsProps = {
  footerIconButtonClass: string
  iconSizeClass: string
  fileInputRef: React.RefObject<HTMLInputElement | null>
  handleLocalFileSelect: (event: React.ChangeEvent<HTMLInputElement>) => void | Promise<void>
  handlePickLocalFiles: () => void
  openIssuePicker: () => void
  openPrPicker: () => void
  onOpenSettings?: () => void
}

const ComposerAttachmentControls = React.memo(
  function ComposerAttachmentControls(props: ComposerAttachmentControlsProps) {
    const { t } = useI18n()
    const {
      footerIconButtonClass,
      iconSizeClass,
      fileInputRef,
      handleLocalFileSelect,
      handlePickLocalFiles,
      openIssuePicker,
      openPrPicker,
      onOpenSettings,
    } = props

    return (
      <div className="flex items-center gap-x-1.5">
        <input
          ref={fileInputRef}
          type="file"
          multiple
          className="hidden"
          onChange={handleLocalFileSelect}
          accept="*/*"
        />

        <div className="relative inline-flex">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className={footerIconButtonClass}
                title={t("chat.chatInput.actions.addAttachment")}
                aria-label={t("chat.chatInput.actions.addAttachment")}
              >
                <Icon name="add-circle" className={cn(iconSizeClass, "text-current")} />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              <DropdownMenuItem
                onSelect={() => {
                  requestAnimationFrame(handlePickLocalFiles)
                }}
              >
                <Icon name="attachment-2" />
                {t("chat.chatInput.actions.attachFiles")}
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={() => {
                  requestAnimationFrame(openIssuePicker)
                }}
              >
                <Icon name="github" />
                {t("chat.chatInput.actions.linkGithubIssue")}
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={() => {
                  requestAnimationFrame(openPrPicker)
                }}
              >
                <Icon name="git-pull-request" />
                {t("chat.chatInput.actions.linkGithubPr")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        {onOpenSettings ? (
          <button
            type="button"
            onClick={onOpenSettings}
            className={footerIconButtonClass}
            title={t("chat.chatInput.actions.modelAgentSettings")}
            aria-label={t("chat.chatInput.actions.modelAgentSettings")}
          >
            <Icon name="ai-agent" className={cn(iconSizeClass, "text-current")} />
          </button>
        ) : null}
      </div>
    )
  },
  (prev, next) =>
    prev.footerIconButtonClass === next.footerIconButtonClass &&
    prev.iconSizeClass === next.iconSizeClass &&
    prev.onOpenSettings === next.onOpenSettings,
)

type PermissionAutoAcceptButtonProps = {
  footerIconButtonClass: string
  iconSizeClass: string
  permissionAutoAcceptEnabled: boolean
  handlePermissionAutoAcceptToggle: () => void
  withTooltip?: boolean
  /** Print the state beside the icon. */
  showLabel?: boolean
}

const PermissionAutoAcceptButton = React.memo(function PermissionAutoAcceptButton(
  props: PermissionAutoAcceptButtonProps,
) {
  const { t } = useI18n()
  const {
    footerIconButtonClass,
    iconSizeClass,
    permissionAutoAcceptEnabled,
    handlePermissionAutoAcceptToggle,
    withTooltip = false,
    showLabel = false,
  } = props

  const ariaLabel = permissionAutoAcceptEnabled
    ? t("chat.chatInput.permissionAutoAccept.disable")
    : t("chat.chatInput.permissionAutoAccept.enable")
  const tooltipLabel = permissionAutoAcceptEnabled
    ? t("chat.chatInput.permissionAutoAccept.on")
    : t("chat.chatInput.permissionAutoAccept.off")

  const button = (
    <button
      type="button"
      onClick={handlePermissionAutoAcceptToggle}
      data-permission-auto-accept={permissionAutoAcceptEnabled ? "on" : "off"}
      className={cn(
        footerIconButtonClass,
        "rounded-md",
        showLabel && "w-auto gap-1 px-1.5 typography-micro",
        // On approves every permission request in the session, so it reads as a warning, not a
        // quiet icon. Off stays at full strength: "off" must not look like "unavailable".
        permissionAutoAcceptEnabled
          ? "bg-[var(--status-warning-background)] text-[var(--status-warning)] hover:text-[var(--status-warning)]"
          : "text-muted-foreground hover:bg-interactive-hover hover:text-foreground",
      )}
      onMouseDown={(event) => {
        event.preventDefault()
      }}
      onPointerDownCapture={(event) => {
        if (event.pointerType === "touch") {
          event.preventDefault()
          event.stopPropagation()
        }
      }}
      aria-pressed={permissionAutoAcceptEnabled}
      aria-label={ariaLabel}
      title={ariaLabel}
    >
      <Icon name={permissionAutoAcceptEnabled ? "shield-check" : "shield"} className={cn(iconSizeClass)} />
      {showLabel ? (
        <span className="max-w-[10rem] truncate">
          {t(
            permissionAutoAcceptEnabled
              ? "chat.chatInput.permissionAutoAccept.shortOn"
              : "chat.chatInput.permissionAutoAccept.shortOff",
          )}
        </span>
      ) : null}
    </button>
  )

  if (!withTooltip) {
    return button
  }

  return (
    <Tooltip>
      <TooltipTrigger asChild>{button}</TooltipTrigger>
      <TooltipContent side="top" sideOffset={8} className="max-w-[18rem]">
        <p className="font-medium">{tooltipLabel}</p>
        <p className="typography-micro text-muted-foreground">{t("chat.chatInput.permissionAutoAccept.scopeHint")}</p>
      </TooltipContent>
    </Tooltip>
  )
})

type FocusModeButtonProps = {
  footerIconButtonClass: string
  iconSizeClass: string
  isExpandedInput: boolean
  onToggle: () => void
}

const FocusModeButton = React.memo(function FocusModeButton(props: FocusModeButtonProps) {
  const { footerIconButtonClass, iconSizeClass, isExpandedInput, onToggle } = props
  const { t } = useI18n()

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          className={cn(
            footerIconButtonClass,
            "rounded-md",
            isExpandedInput ? "text-primary hover:text-primary" : "text-muted-foreground hover:text-foreground",
          )}
          onMouseDown={(event) => {
            event.preventDefault()
          }}
          onClick={onToggle}
          aria-label={t("chat.chatInput.focusMode.toggleAria")}
          aria-pressed={isExpandedInput}
        >
          <Icon name="fullscreen" className={cn(iconSizeClass)} />
        </button>
      </TooltipTrigger>
      <TooltipContent side="top" sideOffset={8}>
        <div className="flex flex-col gap-0.5 text-center">
          <span>{t("chat.chatInput.focusMode.label")}</span>
          <span className="font-mono opacity-60">{isMacOS() ? "⌘⇧E" : "Ctrl+Shift+E"}</span>
        </div>
      </TooltipContent>
    </Tooltip>
  )
})

type ComposerActionButtonsProps = {
  isMobile: boolean
  footerIconButtonClass: string
  sendIconSizeClass: string
  stopIconSizeClass: string
  canSend: boolean
  /** Why a draft cannot be sent yet; shown beside the composer and named by the disabled Send. */
  blockedReason: string | null
  canAbort: boolean
  hasContent: boolean
  currentSessionId: string | null
  newSessionDraftOpen: boolean
  onPrimaryAction: () => void
  onQueueMessage: () => void
  onAbort: () => void
}

const ComposerActionButtons = React.memo(
  function ComposerActionButtons(props: ComposerActionButtonsProps) {
    const {
      isMobile,
      footerIconButtonClass,
      sendIconSizeClass,
      stopIconSizeClass,
      canSend,
      blockedReason,
      canAbort,
      hasContent,
      currentSessionId,
      newSessionDraftOpen,
      onPrimaryAction,
      onQueueMessage,
      onAbort,
    } = props
    const { t } = useI18n()

    const sendButton = (
      <button
        type={isMobile ? "button" : "submit"}
        disabled={!canSend || (!currentSessionId && !newSessionDraftOpen)}
        onClick={(event) => {
          if (!isMobile) {
            return
          }

          event.preventDefault()
          onPrimaryAction()
        }}
        data-composer-send
        className={cn(
          footerIconButtonClass,
          // A filled brand-teal disc; the arrow uses the primary foreground for contrast on teal.
          "rounded-full",
          canSend && (currentSessionId || newSessionDraftOpen)
            ? "bg-primary text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground"
            : "bg-[var(--surface-muted)] text-muted-foreground opacity-60",
        )}
        aria-label={t("chat.chatInput.actions.sendMessageAria")}
        aria-describedby={blockedReason ? "composer-send-blocked-reason" : undefined}
        title={blockedReason ?? undefined}
      >
        <Icon name="arrow-up" className={cn(sendIconSizeClass)} />
      </button>
    )

    if (!canAbort) {
      return sendButton
    }

    return (
      <div className="relative">
        {hasContent ? (
          <button
            type="button"
            disabled={!currentSessionId}
            onClick={(event) => {
              if (isMobile) {
                event.preventDefault()
              }
              onQueueMessage()
            }}
            className={cn(
              footerIconButtonClass,
              "absolute z-20 bottom-full left-1/2 -translate-x-1/2 mb-1",
              currentSessionId ? "text-primary hover:text-primary" : "opacity-30",
            )}
            aria-label={t("chat.chatInput.actions.queueMessageAria")}
          >
            <Icon name="send-plane-2" className={cn(sendIconSizeClass, "-rotate-90")} />
          </button>
        ) : null}
        <button
          type="button"
          onClick={onAbort}
          className={cn(footerIconButtonClass, "text-[var(--status-error)] hover:text-[var(--status-error)]")}
          aria-label={t("chat.chatInput.actions.stopGeneratingAria")}
        >
          <StopIcon className={cn(stopIconSizeClass)} />
        </button>
      </div>
    )
  },
  (prev, next) =>
    prev.isMobile === next.isMobile &&
    prev.footerIconButtonClass === next.footerIconButtonClass &&
    prev.sendIconSizeClass === next.sendIconSizeClass &&
    prev.stopIconSizeClass === next.stopIconSizeClass &&
    prev.canSend === next.canSend &&
    prev.blockedReason === next.blockedReason &&
    prev.canAbort === next.canAbort &&
    prev.hasContent === next.hasContent &&
    prev.currentSessionId === next.currentSessionId &&
    prev.newSessionDraftOpen === next.newSessionDraftOpen &&
    prev.onPrimaryAction === next.onPrimaryAction &&
    prev.onQueueMessage === next.onQueueMessage &&
    prev.onAbort === next.onAbort,
)

const appendWithLineBreaks = (base: string, next: string): string => {
  const separator = !base ? "" : base.endsWith("\n\n") ? "" : base.endsWith("\n") ? "\n" : "\n\n"

  const nextWithTrailingBreaks = next.endsWith("\n\n") ? next : next.endsWith("\n") ? `${next}\n` : `${next}\n\n`

  return `${base}${separator}${nextWithTrailingBreaks}`
}

const appendInlineText = (base: string, next: string): string => {
  const nextTrimmed = next.trim()
  if (!nextTrimmed) {
    return base
  }
  if (!base) {
    return `${nextTrimmed} `
  }
  const separator = /[\s\n]$/.test(base) ? "" : " "
  return `${base}${separator}${nextTrimmed} `
}

type SessionSendMessage = ReturnType<typeof useSessionUIStore.getState>["sendMessage"]

interface ChatInputProps {
  onOpenSettings?: () => void
  scrollToBottom?: () => void
}

type AutocompleteOverlayPosition = {
  top: number
  left: number
  place: "above" | "below"
  maxHeight: number
}

const ChatInputComponent: React.FC<ChatInputProps> = ({ onOpenSettings, scrollToBottom }) => {
  const { t } = useI18n()
  // Track if we restored a draft on mount (for text selection)
  const initialDraftRef = React.useRef<string | null>(null)
  // Track initial session ID (captured at mount time for draft restoration)
  const initialSessionIdRef = React.useRef<string | null>(null)
  const [message, setMessage] = React.useState(() => {
    // Read per-session draft at mount time using the current session from the store. The live
    // in-memory draft wins: a remount (layout branch swap) renders before the outgoing
    // instance's debounced write reaches localStorage.
    const sessionId = useSessionUIStore.getState().currentSessionId
    initialSessionIdRef.current = sessionId
    const draft = getLiveDraft(sessionId) ?? getStoredDraft(sessionId)
    if (draft) {
      initialDraftRef.current = draft
    }
    return draft
  })
  // Restore confirmed mentions from localStorage on mount
  const confirmedMentionsRef = React.useRef<Set<string>>(loadConfirmedMentions(initialSessionIdRef.current))
  // Helper: check if a mention path looks like a file/folder (has path separators, extension, or was explicitly confirmed)
  const isConfirmedFilePath = (text: string): boolean =>
    text.includes("/") || text.includes("\\") || text.includes(".") || confirmedMentionsRef.current.has(text)
  const [inputMode, setInputMode] = React.useState<"normal" | "shell">("normal")
  const [isDragging, setIsDragging] = React.useState(false)
  const [isInternalDrag, setIsInternalDrag] = React.useState(false)
  const [showFileMention, setShowFileMention] = React.useState(false)
  const [mentionQuery, setMentionQuery] = React.useState("")
  const [showCommandAutocomplete, setShowCommandAutocomplete] = React.useState(false)
  const [commandQuery, setCommandQuery] = React.useState("")
  const [showSkillAutocomplete, setShowSkillAutocomplete] = React.useState(false)
  const [skillQuery, setSkillQuery] = React.useState("")
  const [showSnippetAutocomplete, setShowSnippetAutocomplete] = React.useState(false)
  const [snippetQuery, setSnippetQuery] = React.useState("")
  const [textareaSize, setTextareaSize] = React.useState<{ height: number; maxHeight: number } | null>(null)
  // Message history navigation state (up/down arrow to recall previous messages).
  // Index -1 is the live draft. Project prompt history and this session's sent text share one list.
  const [historyIndex, setHistoryIndex] = React.useState(-1)
  const [draftMessage, setDraftMessage] = React.useState("")
  const [draftMode, setDraftMode] = React.useState<"normal" | "shell">("normal")
  const [projectRecall, setProjectRecall] = React.useState<PromptRecallEntry[]>([])
  const [browsingHistory, setBrowsingHistory] = React.useState<PromptRecallEntry[] | null>(null)
  const projectRecallRef = React.useRef(projectRecall)
  const pendingRecallRef = React.useRef(new Map<string, PendingPromptRecall[]>())
  const recallCacheRef = React.useRef(new Map<string, PromptRecallEntry[]>())
  const historyLoadGenerationRef = React.useRef(0)
  const recallClockRef = React.useRef(0)
  const promptHistoryDirectoryRef = React.useRef("")
  const exitPromptBrowsing = React.useCallback(() => {
    setHistoryIndex(-1)
    setDraftMessage("")
    setDraftMode("normal")
    setBrowsingHistory(null)
  }, [])
  const textareaRef = React.useRef<HTMLTextAreaElement>(null)
  const composerFormRef = React.useRef<HTMLFormElement>(null)
  const cursorPosRef = React.useRef(0)
  const previousMessageLengthRef = React.useRef(message.length)
  const dropZoneRef = React.useRef<HTMLDivElement>(null)
  const dragEnterCountRef = React.useRef(0)
  const canAcceptDropRef = React.useRef(false)
  const nativeDragInsideDropZoneRef = React.useRef(false)
  const mentionRef = React.useRef<FileMentionHandle>(null)
  const commandRef = React.useRef<CommandAutocompleteHandle>(null)
  const skillRef = React.useRef<SkillAutocompleteHandle>(null)
  const snippetRef = React.useRef<SnippetAutocompleteHandle>(null)
  // Ref to track current message value without triggering re-renders in effects
  const messageRef = React.useRef(message)
  const pendingPastedAttachmentFilenamesRef = React.useRef<Set<string>>(new Set())
  // Settles when every pasted image finished reading into the attachment list.
  // The citation text is inserted synchronously, so a submit between the two
  // would send the citation without the image it names.
  const pendingPastedAttachmentReadsRef = React.useRef<Set<Promise<void>>>(new Set())

  // TODO: port sendMessage to session-actions (complex — creates sessions, handles attachments, etc.)
  const sendMessage = React.useRef<SessionSendMessage>((...args) =>
    useSessionUIStore.getState().sendMessage(...args),
  ).current
  const currentSessionId = useSessionUIStore((s) => s.currentSessionId)
  const setActiveAttachmentDraft = useInputStore((s) => s.setActiveAttachmentDraft)
  // The history cursor, the draft it stashes and the attached files all belong to one session;
  // the composer is not remounted on a session switch, so leaving them set would let ArrowDown
  // restore the previous session's draft into this one (and persist it as such), and would send
  // the previous session's files with this session's prompt.
  React.useEffect(() => {
    exitPromptBrowsing()
    setActiveAttachmentDraft(currentSessionId ?? "")
    // The linked issue and PR belong to one session too: left set, the next session's prompt carried their
    // context as synthetic parts and the chip stayed on screen for a thread that never linked them.
    setLinkedIssue(null)
    setLinkedPr(null)
  }, [currentSessionId, exitPromptBrowsing, setActiveAttachmentDraft])
  const activeSessions = useGlobalSessionsStore((s) => s.activeSessions)
  const archivedSessions = useGlobalSessionsStore((s) => s.archivedSessions)
  const workSendDisabled = React.useMemo(() => {
    if (!currentSessionId) return false
    const session =
      activeSessions.find((entry) => entry.id === currentSessionId) ??
      archivedSessions.find((entry) => entry.id === currentSessionId)
    return isLegacyWorkSession(session)
  }, [activeSessions, archivedSessions, currentSessionId])
  const currentDirectory = useDirectoryStore((s) => s.currentDirectory)
  const effectiveDirectory = useEffectiveDirectory()
  const knownSessionDirectory = useSessionDirectory(currentSessionId)
  const rememberSubmittedPrompt = React.useCallback((directory: string, input: string, mode: "normal" | "shell") => {
    const text = promptTextToRemember({ reason: "submit", typed: input })
    if (!directory || !text) return
    const entry: PromptRecallEntry = { input: text, mode, parts: [] }
    const pending = pendingRecallRef.current.get(directory) ?? []
    const item: PendingPromptRecall = { entry, settledAt: null }
    pendingRecallRef.current.set(directory, [...pending, item])
    const base =
      directory === promptHistoryDirectoryRef.current
        ? projectRecallRef.current
        : (recallCacheRef.current.get(directory) ?? pending.map((row) => row.entry))
    const next = appendLocalRecall(base, entry)
    recallCacheRef.current.set(directory, next)
    if (directory === promptHistoryDirectoryRef.current) {
      projectRecallRef.current = next
      setProjectRecall(next)
    }
    void appendPromptHistory(directory, entry).finally(() => {
      item.settledAt = ++recallClockRef.current
    })
  }, [])
  const homeDirectory = useDirectoryStore((s) => s.homeDirectory)
  const projectKnowledge = useProjectKnowledge(currentDirectory)
  const currentSessionDirectoryForSync = useSessionUIStore(
    React.useCallback(
      (s) => (currentSessionId ? s.getDirectoryForSession(currentSessionId) : null),
      [currentSessionId],
    ),
  )
  const newSessionDraft = useSessionUIStore((s) => s.newSessionDraft)
  const newSessionDraftOpen = Boolean(newSessionDraft?.open)
  const turnRunEndedAt = useSessionRunEndedAt(currentSessionId ?? "")
  const turnNudgeDismissedAt = useNudgeDismissedAt(currentSessionId ?? "")
  const turnSessionStatus = useGlobalSessionStatus(currentSessionId ?? "")
  const turnPermissions = useSessionPermissions(currentSessionId ?? "")
  const showTurnNextSteps =
    Boolean(currentSessionId) &&
    turnRunEndedAt !== null &&
    (turnSessionStatus?.type ?? "idle") === "idle" &&
    turnPermissions.length === 0 &&
    (turnNudgeDismissedAt === null || turnNudgeDismissedAt < turnRunEndedAt)
  const inlineCommentSessionKey = React.useMemo(
    () =>
      buildInlineCommentSessionKey({
        sessionId: currentSessionId,
        draftDirectory: newSessionDraftOpen
          ? (newSessionDraft?.bootstrapPendingDirectory ?? newSessionDraft?.directoryOverride ?? null)
          : null,
        draftProjectId: newSessionDraftOpen ? (newSessionDraft?.selectedProjectId ?? null) : null,
      }),
    [
      currentSessionId,
      newSessionDraft?.bootstrapPendingDirectory,
      newSessionDraft?.directoryOverride,
      newSessionDraft?.selectedProjectId,
      newSessionDraftOpen,
    ],
  )
  const setNewSessionDraftTarget = useSessionUIStore((s) => s.setNewSessionDraftTarget)
  const availableWorktreesByProject = useSessionUIStore((s) => s.availableWorktreesByProject)
  const abortPromptSessionId = useSessionUIStore((s) => s.abortPromptSessionId)
  const clearAbortPrompt = useSessionUIStore((s) => s.clearAbortPrompt)
  const attachedFiles = useInputStore((s) => s.attachedFiles)
  const addAttachedFile = useInputStore((s) => s.addAttachedFile)
  const clearAttachedFiles = useInputStore((s) => s.clearAttachedFiles)
  const saveSessionAgentSelection = useSelectionStore((s) => s.saveSessionAgentSelection)
  const consumePendingInputText = useInputStore((s) => s.consumePendingInputText)
  const pendingPresetSubmit = useInputStore((s) => s.pendingPresetSubmit)
  const pendingInputText = useInputStore((s) => s.pendingInputText)
  const consumePendingSyntheticParts = useInputStore((s) => s.consumePendingSyntheticParts)
  const acknowledgeSessionAbort = useSessionUIStore((s) => s.acknowledgeSessionAbort)
  const abortCurrentOperation = React.useCallback(
    (sessionIdOverride?: string) => sessionActions.abortCurrentOperation(sessionIdOverride ?? currentSessionId ?? ""),
    [currentSessionId],
  )
  const currentManagementSessionId = currentSessionId
  const projects = useProjectsStore((state) => state.projects)
  const activeProjectId = useProjectsStore((state) => state.activeProjectId)
  const setActiveProjectIdOnly = useProjectsStore((state) => state.setActiveProjectIdOnly)

  const currentProviderId = useConfigStore((state) => state.currentProviderId)
  const currentModelId = useConfigStore((state) => state.currentModelId)
  const providersReady = useConfigStore((state) => state.isInitialized)
  const loadedProviders = useConfigStore((state) => state.providers)
  const draftModelStep = draftSetup({
    projectCount: 1,
    providersReady,
    providers: loadedProviders,
    currentProviderId,
    currentModelId,
  }).modelStep
  const currentVariant = useConfigStore((state) => state.currentVariant)
  const currentAgentName = useConfigStore((state) => state.currentAgentName)
  const setAgent = useConfigStore((state) => state.setAgent)
  const getVisibleAgents = useAgentsStore((state) => state.getVisibleAgents)
  const agents = getVisibleAgents()
  const isMobile = useUIStore((state) => state.isMobile)
  const setImagePreviewOpen = useUIStore((state) => state.setImagePreviewOpen)
  const inputBarOffset = useUIStore((state) => state.inputBarOffset)
  const persistChatDraft = useUIStore((state) => state.persistChatDraft)
  const inputSpellcheckEnabled = useUIStore((state) => state.inputSpellcheckEnabled)
  const isExpandedInput = useUIStore((state) => state.isExpandedInput)
  const setExpandedInput = useUIStore((state) => state.setExpandedInput)
  const setTimelineDialogOpen = useUIStore((state) => state.setTimelineDialogOpen)
  const cycleAgentShortcutOverride = useUIStore((state) => state.shortcutOverrides.cycle_agent)
  const cycleAgentShortcut = React.useMemo(
    () =>
      getEffectiveShortcutCombo(
        "cycle_agent",
        cycleAgentShortcutOverride ? { cycle_agent: cycleAgentShortcutOverride } : undefined,
      ),
    [cycleAgentShortcutOverride],
  )
  const { git: runtimeGit } = useRuntimeAPIs()
  const { currentTheme } = useThemeSystem()
  const chatSearchDirectory = useChatSearchDirectory()
  const isGitRepo = useIsGitRepo(currentDirectory)
  const currentGitStatus = useGitStore((state) =>
    currentDirectory ? (state.directories.get(currentDirectory)?.status ?? null) : null,
  )
  const [showAbortStatus, setShowAbortStatus] = React.useState(false)
  const setSessionAutoAccept = usePermissionStore((state) => state.setSessionAutoAccept)
  const composerHighlightRef = React.useRef<HTMLDivElement | null>(null)
  const [isNarrowComposer, setIsNarrowComposer] = React.useState(false)
  const [groupsRunSettings, setGroupsRunSettings] = React.useState(false)
  const [attachmentPreview, setAttachmentPreview] = React.useState<ToolPopupContent>({
    open: false,
    title: "",
    content: "",
  })

  const handleShowAttachmentPreview = React.useCallback(
    (content: ToolPopupContent) => {
      if (!content.image) return
      setAttachmentPreview(content)
      setImagePreviewOpen(true)
    },
    [setImagePreviewOpen],
  )

  const handleAttachmentPreviewOpenChange = React.useCallback(
    (open: boolean) => {
      setAttachmentPreview((prev) => ({ ...prev, open }))
      setImagePreviewOpen(open)
    },
    [setImagePreviewOpen],
  )

  const isDesktopExpanded = isExpandedInput && !isMobile
  const chatInputRadius = "var(--radius-2xl)"

  React.useEffect(() => {
    const element = dropZoneRef.current
    if (!element) return

    const updateWidth = (width: number) => {
      const next = width > 0 && width < COMPACT_CHAT_PLACEHOLDER_MAX_WIDTH
      setIsNarrowComposer((prev) => (prev === next ? prev : next))
      setGroupsRunSettings(width > 0 && width < LABELLED_RUN_SETTINGS_MIN_WIDTH)
    }

    updateWidth(element.clientWidth)

    if (typeof ResizeObserver === "undefined") {
      const handleResize = () => updateWidth(element.clientWidth)
      window.addEventListener("resize", handleResize)
      return () => window.removeEventListener("resize", handleResize)
    }

    const observer = new ResizeObserver((entries) => {
      updateWidth(entries[0]?.contentRect.width ?? element.clientWidth)
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  const sendableAttachedFiles = attachedFiles

  const knownAgentNames = React.useMemo(() => new Set(agents.map((agent) => agent.name.toLowerCase())), [agents])
  const knownAgentNamesRef = React.useRef(knownAgentNames)
  knownAgentNamesRef.current = knownAgentNames

  // Known slash-invocations (commands + skills + built-ins) used to highlight
  // matching /tokens in the composer, the same way confirmed @files are.
  const availableCommands = useCommandsStore((s) => s.commands)
  const availableSkills = useSkillsStore((s) => s.skills)
  const knownSlashNames = React.useMemo(() => {
    const names = new Set<string>([
      "init",
      "review",
      "undo",
      "redo",
      "timeline",
      "compact",
      "summary",
      "workspace-review",
      "plan-feature",
      "plan",
      "catch-up",
      "debug",
      "weigh",
      "explore",
    ])
    for (const command of availableCommands) names.add(command.name.toLowerCase())
    for (const skill of availableSkills) names.add(skill.name.toLowerCase())
    return names
  }, [availableCommands, availableSkills])

  // /command and /skill spans (primary color). Only tokens that match a known
  // command/skill name are highlighted — partial/unknown tokens stay plain.
  const composerCommandRanges = React.useMemo<HighlightRange[]>(() => {
    if (!message || !message.includes("/") || inputMode === "shell" || knownSlashNames.size === 0) {
      return []
    }
    const ranges: HighlightRange[] = []
    const slashRegex = /(^|\s)\/([A-Za-z0-9][A-Za-z0-9_-]*)/g
    let match: RegExpExecArray | null
    while ((match = slashRegex.exec(message)) !== null) {
      const name = match[2]
      if (!knownSlashNames.has(name.toLowerCase())) {
        continue
      }
      const slashStart = match.index + match[1].length
      ranges.push({ start: slashStart, end: slashStart + 1 + name.length, style: "mentionCommand" })
    }
    return ranges
  }, [inputMode, knownSlashNames, message])

  // Snippet triggers (#name / #alias). Highlighted like commands once the
  // trigger matches a known snippet name or alias.
  const availableSnippets = useSnippetsStore((s) => s.snippets)
  const knownSnippetTriggers = React.useMemo(() => {
    const triggers = new Set<string>()
    for (const snippet of availableSnippets) {
      triggers.add(snippet.name.toLowerCase())
      for (const alias of snippet.aliases ?? []) triggers.add(alias.toLowerCase())
    }
    return triggers
  }, [availableSnippets])

  const composerSnippetRanges = React.useMemo<HighlightRange[]>(() => {
    if (!message || !message.includes("#") || inputMode === "shell" || knownSnippetTriggers.size === 0) {
      return []
    }
    const ranges: HighlightRange[] = []
    const snippetRegex = /(^|\s)#([A-Za-z0-9][A-Za-z0-9_-]*)/g
    let match: RegExpExecArray | null
    while ((match = snippetRegex.exec(message)) !== null) {
      const trigger = match[2]
      if (!knownSnippetTriggers.has(trigger.toLowerCase())) {
        continue
      }
      const hashStart = match.index + match[1].length
      ranges.push({ start: hashStart, end: hashStart + 1 + trigger.length, style: "mentionSnippet" })
    }
    return ranges
  }, [inputMode, knownSnippetTriggers, message])

  // @mention spans (file = blue, agent = green). Computed as character ranges
  // so they can be merged with markdown highlight ranges in a single overlay.
  const composerMentionRanges = React.useMemo<MentionRange[]>(() => {
    if (!message || !message.includes("@") || inputMode === "shell") {
      return []
    }
    return collectComposerMentionRanges(message, knownAgentNames, isConfirmedFilePath)
  }, [inputMode, message, knownAgentNames])

  const attachmentCitationRanges = React.useMemo<HighlightRange[]>(() => {
    if (!message || !message.includes("[") || inputMode === "shell" || sendableAttachedFiles.length === 0) {
      return []
    }

    return findAttachmentCitationRanges(
      message,
      sendableAttachedFiles.map((file) => file.filename),
    ).map((range) => ({
      ...range,
      style: "mentionFile" as const,
    }))
  }, [inputMode, message, sendableAttachedFiles])

  const fencedCodeHighlighter = useFencedCodeHighlighter(message, inputMode)

  // Combined source-mode highlight: markdown syntax + @mentions. Returns null
  // when there's nothing to highlight so the overlay stays off for plain text.
  const highlightedComposerContent = React.useMemo(() => {
    if (!message || inputMode === "shell") {
      return null
    }
    const ranges = [
      ...tokenizeMarkdown(message),
      ...fencedCodeHighlighter(message),
      ...mentionRangesToHighlightRanges(composerMentionRanges),
      ...composerCommandRanges,
      ...composerSnippetRanges,
      ...attachmentCitationRanges,
    ]
    return buildHighlightParts(message, ranges)
  }, [
    attachmentCitationRanges,
    composerCommandRanges,
    composerSnippetRanges,
    composerMentionRanges,
    fencedCodeHighlighter,
    inputMode,
    message,
  ])

  const sanitizeAttachmentsForSend = React.useCallback(
    (files: AttachedFile[] | undefined): AttachedFile[] =>
      (files ?? []).map((file) => ({
        ...file,
        dataUrl: file.source === "server" && file.serverPath ? toServerFileUrl(file.serverPath) : file.dataUrl,
      })),
    [],
  )

  const extractInlineFileMentions = React.useCallback(
    (rawText: string): { sanitizedText: string; attachments: AttachedFile[] } => {
      const clientDirectory = axCodeClient.getDirectory() || ""
      const root = normalizePathSeparators((chatSearchDirectory || clientDirectory)).replace(/\/+$/, "")
      return extractInlineFileMentionsFromText(rawText, {
        root,
        isKnownAgent: (name) => knownAgentNamesRef.current.has(name),
        isConfirmedFilePath,
      })
    },
    [chatSearchDirectory],
  )
  const [autocompleteOverlayPosition, setAutocompleteOverlayPosition] =
    React.useState<AutocompleteOverlayPosition | null>(null)
  const abortTimeoutRef = React.useRef<ReturnType<typeof setTimeout> | null>(null)
  const prevWasAbortedRef = React.useRef(false)

  // Issue linking state
  const [issuePickerOpen, setIssuePickerOpen] = React.useState(false)
  const [prPickerOpen, setPrPickerOpen] = React.useState(false)
  const [linkedIssue, setLinkedIssue] = React.useState<{
    number: number
    title: string
    url: string
    contextText: string
    author?: { login: string; avatarUrl?: string }
  } | null>(null)
  const [linkedPr, setLinkedPr] = React.useState<{
    number: number
    title: string
    url: string
    head: string
    base: string
    includeDiff: boolean
    instructionsText: string
    contextText: string
    author?: { login: string; avatarUrl?: string }
  } | null>(null)

  // Message queue
  const queueModeEnabled = useMessageQueueStore((state) => state.queueModeEnabled)
  const queuedMessages = useMessageQueueStore(
    React.useCallback(
      (state) => {
        if (!currentSessionId) return EMPTY_QUEUE
        return state.queuedMessages[currentSessionId] ?? EMPTY_QUEUE
      },
      [currentSessionId],
    ),
  )
  const addToQueue = useMessageQueueStore((state) => state.addToQueue)
  const removeFromQueue = useMessageQueueStore((state) => state.removeFromQueue)

  // Inline comment drafts
  const draftCount = useInlineCommentDraftStore(
    React.useCallback(
      (state) => {
        if (!inlineCommentSessionKey) return 0
        return (state.drafts[inlineCommentSessionKey] ?? []).length
      },
      [inlineCommentSessionKey],
    ),
  )
  const draftSourceKey = useInlineCommentDraftStore(
    React.useCallback(
      (state) => {
        const drafts = inlineCommentSessionKey ? (state.drafts[inlineCommentSessionKey] ?? []) : []
        let previewConsole = 0
        let previewAnnotation = 0
        let review = 0
        for (const draft of drafts) {
          if (draft.source === "preview-console") previewConsole += 1
          else if (draft.source === "preview-annotation") previewAnnotation += 1
          else review += 1
        }
        return `${previewConsole}:${previewAnnotation}:${review}`
      },
      [inlineCommentSessionKey],
    ),
  )
  const consumeDrafts = useInlineCommentDraftStore((state) => state.consumeDrafts)
  const addInlineCommentDraft = useInlineCommentDraftStore((state) => state.addDraft)
  const removeInlineCommentDraft = useInlineCommentDraftStore((state) => state.removeDraft)
  // Review comments a submit consumed are the only copy left: consumeDrafts removed them from
  // the store before the payload was built, so a submit that never went through - a refused
  // queue entry, a failed send - has to put them back or they are lost with no trace.
  const restoreConsumedDrafts = React.useCallback(
    (consumed: InlineCommentDraft[]) => {
      for (const draft of consumed) {
        addInlineCommentDraft(toRestorableInlineCommentDraft(draft))
      }
    },
    [addInlineCommentDraft],
  )
  const hasDrafts = draftCount > 0
  const [previewConsoleCount, previewAnnotationCount, reviewCount] = draftSourceKey
    .split(":")
    .map((entry) => Number(entry) || 0)
  const removePreviewDrafts = React.useCallback(
    (source: "preview-console" | "preview-annotation") => {
      if (!inlineCommentSessionKey) return
      const drafts = useInlineCommentDraftStore.getState().drafts[inlineCommentSessionKey] ?? []
      for (const draft of drafts) {
        if (draft.source === source) {
          removeInlineCommentDraft(inlineCommentSessionKey, draft.id)
        }
      }
    },
    [inlineCommentSessionKey, removeInlineCommentDraft],
  )

  // User message history for up/down arrow navigation.
  // Keep this on a narrow hook instead of full session message records.
  const userMessageHistory = useUserMessageHistory(currentSessionId ?? "")
  const liveRecall = React.useMemo(
    () => mergePromptRecall({ project: projectRecall, sessionTexts: userMessageHistory }),
    [projectRecall, userMessageHistory],
  )

  useChatInputDraftPersistence({
    currentSessionId,
    persistChatDraft,
    message,
    setMessage,
    setInputMode,
    messageRef,
    textareaRef,
    confirmedMentionsRef,
    initialDraftRef,
    initialSessionIdRef,
  })

  // Focus textarea when new session draft is opened
  const prevNewSessionDraftOpenRef = React.useRef(newSessionDraftOpen)
  React.useEffect(() => {
    if (!prevNewSessionDraftOpenRef.current && newSessionDraftOpen) {
      // New session draft just opened - focus the textarea
      requestAnimationFrame(() => {
        if (isMobile) {
          // On mobile, use preventScroll to avoid viewport jumping
          textareaRef.current?.focus({ preventScroll: true })
        } else {
          textareaRef.current?.focus()
        }
      })
    }
    prevNewSessionDraftOpenRef.current = newSessionDraftOpen
  }, [newSessionDraftOpen, isMobile])

  // Session activity for queue availability and controls
  const { phase: sessionPhase } = useCurrentSessionActivity()

  // Consume pending input text (e.g., from revert action)
  React.useEffect(() => {
    if (pendingInputText !== null) {
      const pending = consumePendingInputText(currentSessionId)
      if (pending?.text) {
        if (pending.mode === "append") {
          setMessage((prev) => {
            const next = pending.text
            if (!next.trim()) return prev
            return appendWithLineBreaks(prev, next)
          })
        } else if (pending.mode === "append-inline") {
          setMessage((prev) => appendInlineText(prev, pending.text))
        } else {
          setMessage(pending.text)
        }
        // Focus textarea after setting message
        setTimeout(() => {
          textareaRef.current?.focus()
        }, 0)
      }
    }
  }, [pendingInputText, consumePendingInputText, currentSessionId])

  const hasContent = message.trim().length > 0 || sendableAttachedFiles.length > 0 || hasDrafts
  // An entry being sent, or whose send is unconfirmed, is not folded into a composer send: the runtime may already
  // have it (C UX-02). Its chip offers its own Send again.
  const hasQueuedMessages = React.useMemo(() => queuedMessages.some(isQueuedMessageSendable), [queuedMessages])
  // A draft with no model to run on cannot become a session: Send says so up front instead of a toast after it
  // (C UX-05). The draft's setup steps above the composer offer the fix; the typed prompt stays.
  const draftSendBlockedReason = draftSendNeedsModel({
    currentSessionId,
    draftOpen: newSessionDraftOpen,
    modelStep: draftModelStep,
  })
    ? t("chat.chatInput.sendNeedsModel")
    : null
  const canSend = !workSendDisabled && !draftSendBlockedReason && (hasContent || hasQueuedMessages)
  // Set where the draft target is derived, further down; Submit reads it because Enter does not go through Send.
  const draftTargetBlockedReasonRef = React.useRef<string | null>(null)

  const canAbort = sessionPhase !== "idle"

  const getCurrentInputSnapshot = React.useCallback(() => {
    const currentMessage = textareaRef.current?.value ?? message
    // Read attachments from the live store: a paste read can settle after this
    // closure was created but before the submit finishes waiting for it.
    const currentAttachments = useInputStore.getState().attachedFiles
    return {
      message: currentMessage,
      hasContent: currentMessage.trim().length > 0 || currentAttachments.length > 0 || hasDrafts,
    }
  }, [hasDrafts, message])

  // Keep a ref to handleSubmit so callbacks don't depend on it.
  type SubmitOptions = {
    queuedOnly?: boolean
    queuedMessageId?: string
    /** The user chose "Send anyway" on a Council/Arena refusal that rests on catalog metadata. */
    allowUnverifiedToolCalling?: boolean
  }
  const handleSubmitRef = React.useRef<(options?: SubmitOptions) => Promise<void>>(async () => {})

  // A queue press that waits for a pasted-file read can be followed by another press before
  // React renders the first clear, and both would queue the same text. The guard also keeps
  // the awaited path from re-entering while it is in flight.
  const queueMessageInFlightRef = React.useRef(false)
  // An entry added after its paste read outlived the busy -> idle edge: the auto-sender has
  // already spent that edge on an empty queue, so the entry is dispatched through the chip
  // path once the render that contains it has committed.
  const pendingLateQueueDispatchRef = React.useRef<string | null>(null)

  // Add message to queue instead of sending
  const handleQueueMessage = React.useCallback(async () => {
    if (queueMessageInFlightRef.current) return
    queueMessageInFlightRef.current = true
    try {
      // A pasted image finishes reading after its citation was inserted. Queueing before the
      // read settles stores the citation without the file the entry names. Without a pending
      // read the whole body below runs synchronously, so the entry is queued before any
      // busy -> idle edge can pass it.
      const waitedForPasteReads = pendingPastedAttachmentReadsRef.current.size > 0
      if (waitedForPasteReads) {
        await Promise.all([...pendingPastedAttachmentReadsRef.current])
        // Same rule as handleSubmit: the composer may have moved on while the file was
        // reading, and this entry belongs to the session captured at submit time.
        const liveSession = useSessionUIStore.getState()
        if (
          liveSession.currentSessionId !== currentSessionId ||
          Boolean(liveSession.newSessionDraft?.open) !== newSessionDraftOpen
        ) {
          return
        }
      }
      const inputSnapshot = getCurrentInputSnapshot()
      if (!inputSnapshot.hasContent || !currentSessionId) return

      // A command runs when it is sent, not when the session falls idle, and the queue's two dispatch
      // paths disagreed about what to do with one: the chip ran it through the command-aware submit
      // while auto-send delivered it to the model as text. Send it the way Ctrl+Enter does instead.
      // Shell input follows the same rule: it is a command, not a prompt, and auto-send would have
      // delivered the shell text to the model.
      if (inputMode === "shell" || !isQueueableMessage(inputSnapshot.message, inputMode)) {
        void handleSubmitRef.current()
        return
      }

      const drafts = consumeDrafts(currentSessionId)

      const typedForRecall = inputSnapshot.message.replace(/^\n+|\n+$/g, "")
      let messageToQueue = typedForRecall
      if (drafts.length > 0) {
        messageToQueue = appendInlineComments(messageToQueue, drafts)
      }
      const attachmentsToQueue = sanitizeAttachmentsForSend(useInputStore.getState().attachedFiles)

      // The entry is appended synchronously below. Remember the ids that preceded it so the
      // new one can be found after the add without changing addToQueue's return contract.
      const queuedIdsBefore = waitedForPasteReads
        ? new Set(
            useMessageQueueStore
              .getState()
              .getQueueForSession(currentSessionId)
              .map((message) => message.id),
          )
        : null

      const queued = addToQueue(currentSessionId, {
        content: messageToQueue,
        attachments: attachmentsToQueue.length > 0 ? attachmentsToQueue : undefined,
        sendConfig: {
          // With no model selected yet the send resolves the session's own; the mode is still kept.
          ...(currentProviderId && currentModelId
            ? {
                providerID: currentProviderId,
                modelID: currentModelId,
                agent: currentAgentName ?? undefined,
                variant: currentVariant ?? undefined,
              }
            : {}),
          // The mode the text was typed under; a later switch must not change what it runs as.
          workMode: composerWorkModeForSend(),
        },
      })

      // A full queue refuses the entry: keep the composer (and its attachments) intact
      // instead of clearing input that was never queued. The review comments came out of the
      // store above and were only folded into the text that is being kept here, so they have to
      // go back too - nothing else can restore them.
      if (!queued) {
        restoreConsumedDrafts(drafts)
        // A full queue refuses the entry: say why, or Enter looks like it did nothing.
        toast.error(t("chat.queuedMessage.full", { count: MESSAGE_QUEUE_MAX_PER_SESSION }))
        return
      }

      // Only when the queue was empty does a late add need the kick: an edge that
      // found other entries dispatches them and the following busy -> idle edges
      // drain this one in order. Kicking a later entry here would jump the queue.
      if (queuedIdsBefore && queuedIdsBefore.size === 0) {
        const added = useMessageQueueStore
          .getState()
          .getQueueForSession(currentSessionId)
          .find((message) => !queuedIdsBefore.has(message.id))
        if (added) pendingLateQueueDispatchRef.current = added.id
      }

      const remembered = promptTextToRemember({ reason: "queue-accept", typed: typedForRecall })
      if (remembered) rememberSubmittedPrompt(promptHistoryDirectoryRef.current, remembered, "normal")
      exitPromptBrowsing()

      // Clear input and attachments
      // Note: confirmedMentionsRef is NOT cleared here because queued messages
      // are processed later in handleSubmit which reads the ref via extractInlineFileMentions.
      // The ref is cleared in handleSubmit after all queued messages are sent.
      setMessage("")
      if (attachmentsToQueue.length > 0) {
        clearAttachedFiles()
      }

      if (!isMobile) {
        textareaRef.current?.focus()
      }
    } finally {
      queueMessageInFlightRef.current = false
    }
  }, [
    getCurrentInputSnapshot,
    currentSessionId,
    newSessionDraftOpen,
    sanitizeAttachmentsForSend,
    addToQueue,
    clearAttachedFiles,
    isMobile,
    consumeDrafts,
    restoreConsumedDrafts,
    currentProviderId,
    currentModelId,
    currentAgentName,
    currentVariant,
    inputMode,
    t,
    rememberSubmittedPrompt,
    exitPromptBrowsing,
  ])

  const dispatchLateQueuedMessage = React.useCallback(() => {
    const queuedMessageId = pendingLateQueueDispatchRef.current
    if (!queuedMessageId) return
    pendingLateQueueDispatchRef.current = null
    if (!currentSessionId) return
    // The auto-sender removes the entry before sending. If the idle edge and this late add
    // landed in the same commit, it may already own (or have finished) this entry.
    const stillQueued = useMessageQueueStore
      .getState()
      .getQueueForSession(currentSessionId)
      .some((message) => message.id === queuedMessageId)
    if (!stillQueued) return
    // Honor the auto-sender's holds: an unseen error or a just-aborted turn keeps a queued
    // entry parked for the user (the chip stays available for a manual send).
    const abortRecord = useSessionUIStore.getState().sessionAbortFlags.get(currentSessionId)
    if (abortRecord && Date.now() - abortRecord.timestamp < QUEUED_ABORT_HOLD_MS) return
    if (isQueuedAutoSendHeld(currentSessionId)) return
    if (getGlobalSyncSessionStatus(currentSessionId)?.type !== "idle") return
    void handleSubmitRef.current({ queuedOnly: true, queuedMessageId })
  }, [currentSessionId])

  React.useEffect(() => {
    // `queuedMessages` is the commit signal: the late entry exists in the store but not in
    // the render that started the awaited queue press, so the dispatch waits for this run.
    void queuedMessages
    dispatchLateQueuedMessage()
  }, [dispatchLateQueuedMessage, queuedMessages])

  const handleQueuedMessageEdit = React.useCallback((content: string) => {
    // Popping the chip removed the entry from the queue, so that text now lives only
    // here: append instead of replacing the user's in-progress draft.
    setMessage((previous) => appendQueuedContentToDraft(previous, content))
    setTimeout(() => {
      textareaRef.current?.focus()
    }, 0)
  }, [])

  const handleQueuedMessageSend = React.useCallback((messageId: string) => {
    void handleSubmitRef.current({ queuedOnly: true, queuedMessageId: messageId })
  }, [])

  const handleToggleExpandedInput = React.useCallback(() => {
    setExpandedInput(!isExpandedInput)
  }, [isExpandedInput, setExpandedInput])

  const openIssuePicker = React.useCallback(() => {
    setIssuePickerOpen(true)
  }, [])

  const openPrPicker = React.useCallback(() => {
    setPrPickerOpen(true)
  }, [])

  // The team the row shows: the current project's selection, limited to models that can run now.
  const composerAgentTeamForSend = (): AgentTeamState | undefined => {
    const directory = useDirectoryStore.getState().currentDirectory
    if (useWorkModeStore.getState().getMode(directory) !== "agent") return undefined
    return usableAgentTeam(useAgentTeamStore.getState().getTeam(directory), useConfigStore.getState().providers)
  }

  const handleSubmit = async (options?: SubmitOptions) => {
    if (workSendDisabled) {
      toast.error(WORK_SESSION_SEND_DISABLED)
      return
    }
    // Enter and modified Enter reach here without the disabled Send button; nothing is consumed (C UX-03).
    if (!currentSessionId && draftTargetBlockedReasonRef.current) {
      toast.error(draftTargetBlockedReasonRef.current)
      return
    }
    if (pendingPastedAttachmentReadsRef.current.size > 0) {
      await Promise.all([...pendingPastedAttachmentReadsRef.current])
      // The composer may have switched sessions while the pasted files were being
      // read. The snapshot below reads the live textarea, so a stale closure would
      // send the new session's draft to the old session. Abort instead; nothing
      // was consumed yet.
      const liveSession = useSessionUIStore.getState()
      if (
        liveSession.currentSessionId !== currentSessionId ||
        Boolean(liveSession.newSessionDraft?.open) !== newSessionDraftOpen
      ) {
        return
      }
    }
    const queuedOnly = options?.queuedOnly ?? false
    const queuedMessageId = options?.queuedMessageId
    const inputSnapshot = getCurrentInputSnapshot()
    // The mode and team this text is committed under, read with the text itself. The awaits below
    // (response style, snippets, attachments) can outlive a chip change or a session switch.
    const submittedWorkMode = composerWorkModeForSend()
    const submittedAgentTeam = composerAgentTeamForSend()
    // A paste read may have settled while the submit waited for it; this render's
    // closure predates that, so the submit's own attachments come from the live store.
    const liveAttachments = useInputStore.getState().attachedFiles
    // The queue is read live for the same reason: while the submit waited, the auto-sender may have started sending
    // the head entry, and folding it in from this render's copy would deliver it twice.
    const liveQueuedMessages = currentSessionId
      ? useMessageQueueStore.getState().getQueueForSession(currentSessionId)
      : queuedMessages
    const queuedMessagesToSend = queuedMessageId
      ? liveQueuedMessages.filter((message) => message.id === queuedMessageId)
      : liveQueuedMessages.filter(isQueuedMessageSendable)

    if (queuedOnly) {
      if (queuedMessagesToSend.length === 0 || !currentSessionId) return
    } else if (
      (!inputSnapshot.hasContent && queuedMessagesToSend.length === 0) ||
      (!currentSessionId && !newSessionDraftOpen)
    ) {
      return
    }

    // A manually sent queue entry needs its retry id before the first dispatch:
    // a lost response restores the entry, and a retry with a fresh id would
    // deliver the same prompt twice. Mint and persist it like the auto-sender.
    let queuedEntryMessageId = queuedMessagesToSend[0]?.messageId
    if (queuedOnly && queuedMessagesToSend.length > 0 && !queuedEntryMessageId && currentSessionId) {
      queuedEntryMessageId = ascendingId("msg")
      useMessageQueueStore.getState().assignMessageId(currentSessionId, queuedMessagesToSend[0]!.id, queuedEntryMessageId)
    }

    const capturedSendConfig = queuedOnly ? queuedMessagesToSend[0]?.sendConfig : undefined
    const providerIdToSend = capturedSendConfig?.providerID ?? currentProviderId
    const modelIdToSend = capturedSendConfig?.modelID ?? currentModelId
    const agentNameToSend = capturedSendConfig?.agent ?? currentAgentName
    const variantToSend = capturedSendConfig?.variant ?? currentVariant

    if (!providerIdToSend || !modelIdToSend) {
      console.warn("Cannot send message: provider or model not selected")
      toast.error(t("chat.chatInput.toast.noModelSelected"), {
        action: {
          label: t("chat.chatInput.toast.noModelSelectedAction"),
          onClick: () => useUIStore.getState().setModelSelectorOpen(true),
        },
      })
      return
    }

    // What kind of submit this is is decided by the COMPOSER, before any queued entries are
    // folded in: queued entries are ordinary prompts and must never become a shell command or
    // a slash command. Merging first ran the queued prompt in the terminal (shell mode) or
    // sent the command text to the model as an extra prompt part, and the queue was cleared.
    const composerMessage = inputSnapshot.message.replace(/^\n+|\n+$/g, "")
    const composerSlashCommand =
      !queuedOnly && inputMode !== "shell" ? parseChatSlashCommand(composerMessage, inputMode) : null
    const isShellSubmit = !queuedOnly && inputMode === "shell" && inputSnapshot.hasContent
    const consumesQueue = !composerSlashCommand && !isShellSubmit

    // Build the primary message (first part) and additional parts
    let primaryText = ""
    let primaryAttachments: AttachedFile[] = []
    let agentMentionName: string | undefined
    const additionalParts: Array<{ text: string; attachments?: AttachedFile[]; synthetic?: boolean }> = []
    const availableSkillNames = new Set(useSkillsStore.getState().skills.map((skill) => skill.name))
    const mentionedSkillNames: string[] = []
    const addMentionedSkills = (text: string) => {
      for (const name of collectInlineSkillMentions(text, availableSkillNames)) {
        if (!mentionedSkillNames.includes(name)) mentionedSkillNames.push(name)
      }
    }

    // Consume any pending synthetic parts (from conflict resolution, etc.)
    const syntheticParts = consumePendingSyntheticParts()

    // Process queued messages first — unless the composer's own text is a command or a shell
    // command, which consumes the composer alone and must leave the queue untouched.
    if (consumesQueue) {
      for (let i = 0; i < queuedMessagesToSend.length; i++) {
        const queuedMsg = queuedMessagesToSend[i]
        const { sanitizedText, mention } = queuedMsg.plainText
          ? { sanitizedText: queuedMsg.content, mention: null }
          : parseAgentMentions(queuedMsg.content, agents)
        const { sanitizedText: queuedText, attachments: mentionAttachments } = queuedMsg.plainText
          ? { sanitizedText, attachments: [] }
          : extractInlineFileMentions(sanitizedText)
        if (!queuedMsg.plainText) addMentionedSkills(queuedText)

        // Use agent mention from first message that has one
        if (!agentMentionName && mention?.name) {
          agentMentionName = mention.name
        }

        if (i === 0) {
          // First queued message becomes primary
          primaryText = queuedText
          primaryAttachments = [...sanitizeAttachmentsForSend(queuedMsg.attachments), ...mentionAttachments]
        } else {
          // Subsequent queued messages become additional parts
          const queuedAttachments = sanitizeAttachmentsForSend(queuedMsg.attachments)
          additionalParts.push({
            text: queuedText,
            attachments: [...queuedAttachments, ...mentionAttachments],
          })
        }
      }
    }

    // The composer's own attachments — not the queue's (those come back with their queue
    // entries) and not mention-derived ones (the restored text still carries the @paths).
    // Restoring every attachment of the send duplicated queued files into the composer.
    let composerAttachmentsForRestore: AttachedFile[] = []

    // Add current input (skip for queued-only auto-send)
    if (!queuedOnly && inputSnapshot.hasContent) {
      const messageToSend = inputSnapshot.message.replace(/^\n+|\n+$/g, "")
      const { sanitizedText, mention } = parseAgentMentions(messageToSend, agents)
      const { sanitizedText: messageText, attachments: mentionAttachments } = extractInlineFileMentions(sanitizedText)
      // Live store, not this render's closure: a paste read may have settled while
      // the submit was waiting for it, after this closure was created.
      const attachmentsToSend = sanitizeAttachmentsForSend(liveAttachments)
      composerAttachmentsForRestore = attachmentsToSend
      addMentionedSkills(messageText)

      if (!agentMentionName && mention?.name) {
        agentMentionName = mention.name
      }

      if (queuedMessagesToSend.length === 0 || !consumesQueue) {
        // No queue (or a command submit that does not touch it) - current input is primary
        primaryText = messageText
        primaryAttachments = [...attachmentsToSend, ...mentionAttachments]
      } else {
        // Has queue - current input is additional part
        additionalParts.push({
          text: messageText,
          attachments: [...attachmentsToSend, ...mentionAttachments],
        })
      }
    }

    let drafts: InlineCommentDraft[] = []
    if (!queuedOnly && inlineCommentSessionKey) {
      drafts = consumeDrafts(inlineCommentSessionKey)
    }

    if (drafts.length > 0) {
      if (queuedMessagesToSend.length === 0 || !consumesQueue) {
        primaryText = appendInlineComments(primaryText, drafts)
      } else if (additionalParts.length > 0) {
        const lastPart = additionalParts[additionalParts.length - 1]
        lastPart.text = appendInlineComments(lastPart.text, drafts)
      } else {
        primaryText = appendInlineComments(primaryText, drafts)
      }
    }

    // Add synthetic parts (from conflict resolution, etc.)
    if (syntheticParts && syntheticParts.length > 0) {
      for (const part of syntheticParts) {
        additionalParts.push({
          text: part.text,
          synthetic: true,
        })
      }
    }

    // Add linked issue as synthetic part (only the parts with synthetic: true)
    // The text part (synthetic: false) is completely dropped per requirements
    if (linkedIssue) {
      additionalParts.push({
        text: linkedIssue.contextText,
        synthetic: true,
      })
    }

    if (linkedPr) {
      additionalParts.push({
        text: linkedPr.instructionsText,
        synthetic: true,
      })
      additionalParts.push({
        text: linkedPr.contextText,
        synthetic: true,
      })
    }

    const skillMentionInstruction = buildSkillMentionInstruction(mentionedSkillNames)
    if (skillMentionInstruction) {
      additionalParts.push({
        text: skillMentionInstruction,
        synthetic: true,
      })
    }

    if (!primaryText && primaryAttachments.length === 0 && additionalParts.length === 0) return

    // Snapshot what this submit consumes, so a failed send can put it back: the queue
    // entries it takes and the composer text it folds into the payload. Both are
    // cleared below, before the send resolves. A command submit consumes the composer
    // alone, so it takes nothing from the queue. assignMessageId replaces the store
    // entry with a new object, so the render-time entry must carry the assigned id
    // here too — otherwise the failure restore drops it and a retry mints a fresh id.
    const consumedQueueSnapshot =
      currentSessionId && consumesQueue
        ? queuedMessagesToSend.map((message, index) =>
            index === 0 && queuedEntryMessageId ? { ...message, messageId: queuedEntryMessageId } : message,
          )
        : []
    // Where the consumed entries lived in the session queue, so a failed send puts a
    // manually dispatched middle entry back in place instead of reordering the queue.
    const consumedQueueIndex = queuedMessageId
      ? Math.max(
          0,
          liveQueuedMessages.findIndex((message) => message.id === queuedMessageId),
        )
      : Math.max(0, liveQueuedMessages.findIndex(isQueuedMessageSendable))
    const consumedInputSnapshot = !queuedOnly && inputSnapshot.hasContent ? inputSnapshot.message : ""
    // The @-mention confirmations this submit clears. A failed send restores them with the
    // text; without them a top-level mention that relied on confirmation (@LICENSE, @src)
    // is no longer attached on retry.
    const consumedConfirmedMentions = new Set(confirmedMentionsRef.current)

    // Clear queue and input
    // A single entry sent by hand stays saved, marked as sending, until its send returns: taking it out first lost the
    // prompt when the app quit mid-send (C UX-02). Its chip offers nothing that sends it again meanwhile.
    const manualQueuedEntryId = consumesQueue && currentSessionId && queuedMessageId ? queuedMessageId : null
    if (consumesQueue) {
      if (currentSessionId && manualQueuedEntryId) {
        markQueuedEntryInFlight(manualQueuedEntryId, true)
        useMessageQueueStore.getState().setDelivery(currentSessionId, manualQueuedEntryId, "sending")
      } else if (currentSessionId) {
        for (const message of queuedMessagesToSend) removeFromQueue(currentSessionId, message.id)
      }
    }
    if (!queuedOnly) {
      const remembered = promptTextToRemember({ reason: "submit", typed: composerMessage })
      if (remembered) rememberSubmittedPrompt(promptHistoryDirectoryRef.current, remembered, inputMode)
      setMessage("")
      confirmedMentionsRef.current.clear()
      // Clear per-session draft on submit
      saveStoredDraft(currentSessionId, "")
      saveConfirmedMentions(currentSessionId, confirmedMentionsRef.current)
      exitPromptBrowsing()
      // The attachments that were sent (and must now be cleared) include any paste
      // read that settled during the submit's wait.
      if (liveAttachments.length > 0) {
        clearAttachedFiles()
      }
      // Close expanded input overlay when submitting
      setExpandedInput(false)
    }

    if (isMobile) {
      textareaRef.current?.blur()
    }

    const restoreConsumedInput = (error: unknown) => {
      // The session this send belonged to. A new-chat draft is sent as a session the store
      // creates mid-flight, and the store annotates the failure with its id: comparing
      // against the captured null treated the created session as some other session, so
      // the text was neither restored nor saved to it.
      const failedSessionId =
        (typeof (error as { sessionId?: unknown } | null)?.sessionId === "string"
          ? (error as { sessionId: string }).sessionId
          : null) ?? currentSessionId
      const viewingFailedSession = useSessionUIStore.getState().currentSessionId === failedSessionId

      // Restore the composed text so a failed send doesn't destroy user input. The live
      // composer only takes it back while it is empty (the user may have typed something
      // new); the sending session's stored draft is a different slot, so text typed in
      // another session must not block persisting it there.
      if (consumedInputSnapshot) {
        if (viewingFailedSession && messageRef.current.trim().length === 0) {
          setMessage(consumedInputSnapshot)
          saveStoredDraft(failedSessionId, consumedInputSnapshot)
          for (const mention of consumedConfirmedMentions) {
            confirmedMentionsRef.current.add(mention)
          }
          saveConfirmedMentions(failedSessionId, confirmedMentionsRef.current)
        } else if (!viewingFailedSession) {
          // Only write when the sending session's stored draft is still empty
          // or unchanged: a follow-up typed there since (and persisted by the
          // session switch) must not be replaced by the older sent text.
          const storedDraft = getStoredDraft(failedSessionId)
          if (storedDraft.length === 0 || storedDraft === consumedInputSnapshot) {
            saveStoredDraft(failedSessionId, consumedInputSnapshot)
            // Persist the snapshot, not the live set — it belongs to the session on screen.
            saveConfirmedMentions(failedSessionId, consumedConfirmedMentions)
          }
        }
      }
      return { failedSessionId, viewingFailedSession }
    }

    // Capture the target before any command renders a prompt or waits for a connection.
    const sendTarget = {
      sessionId: currentSessionId ?? undefined,
      fromNewSessionDraft: !currentSessionId && newSessionDraftOpen,
      // Detect a draft swap while a prompt renders: the revision the draft had when
      // this submit started. sendMessage refuses a mismatched revision instead of
      // delivering the text to a draft the user opened in the meantime.
      draftRevision: !currentSessionId && newSessionDraftOpen ? getNewSessionDraftRevision() : undefined,
    }

    // The draft revision does not move when the draft project/directory switcher
    // retargets the open draft, and sendMessage resolves the target from the live
    // draft after the prompt has rendered. Capture the identity too, so a prompt
    // that took long enough for the user to pick another project is refused instead
    // of being created and sent in that project. A pending worktree/bootstrap target
    // is resolved in the store (and the switcher is locked meanwhile), so it is
    // exempt: its directory is expected to change during the send.
    const capturedDraftTarget =
      !currentSessionId &&
      newSessionDraftOpen &&
      !newSessionDraft?.pendingWorktreeRequestId &&
      !newSessionDraft?.bootstrapPendingDirectory
        ? {
            projectId: newSessionDraft?.selectedProjectId ?? null,
            directory:
              normalizePath(newSessionDraft?.bootstrapPendingDirectory ?? null) ??
              normalizePath(newSessionDraft?.directoryOverride ?? null),
          }
        : null
    const isDraftTargetCurrent = () => {
      if (!capturedDraftTarget) return true
      const liveDraft = useSessionUIStore.getState().newSessionDraft
      if (!liveDraft?.open) return false
      const liveDirectory =
        normalizePath(liveDraft.bootstrapPendingDirectory ?? null) ??
        normalizePath(liveDraft.directoryOverride ?? null)
      return (
        liveDirectory === capturedDraftTarget.directory &&
        ((liveDraft.selectedProjectId ?? null) === capturedDraftTarget.projectId ||
          (capturedDraftTarget.projectId === null && liveDirectory !== null))
      )
    }
    const assertDraftTargetCurrent = () => {
      if (!isDraftTargetCurrent()) {
        throw new Error(INVALID_SEND_TARGET_MESSAGE)
      }
    }

    const slashCommand = composerSlashCommand
    if (slashCommand) {
      const commandName = slashCommand.name

      // A slash command consumes the composer without sending it: the review comments this submit folded into the
      // text and the files it cleared are not the command's payload, and the paths that put them back run only for a
      // refused queue entry or a failed send. Each branch that handles the command hands both back before it
      // returns — and only a handled branch: an unhandled command falls through to the ordinary send below, which
      // carries the drafts and files out with the text, so handing them back there sent them twice and left the
      // comments and the attachment chips behind after a successful send.
      const releaseConsumedComposerState = () => {
        if (drafts.length > 0) {
          restoreConsumedDrafts(drafts)
        }
        if (liveAttachments.length > 0 && useSessionUIStore.getState().currentSessionId === currentSessionId) {
          useInputStore.getState().setAttachedFiles(liveAttachments)
        }
      }

      if (commandName === "undo" && currentSessionId) {
        releaseConsumedComposerState()
        // Every other slash branch reports its failure. These two let the rejection out of `handleSubmit`, which
        // clears the composer and drops the promise: a failed revert showed nothing at all.
        try {
          await useSessionUIStore.getState().handleSlashUndo(currentSessionId)
          scrollToBottom?.()
        } catch (error) {
          restoreConsumedInput(error)
          toast.error(error instanceof Error ? error.message : t("chat.chatInput.toast.undoFailed"))
        }
        return
      } else if (commandName === "redo" && currentSessionId) {
        releaseConsumedComposerState()
        try {
          await useSessionUIStore.getState().handleSlashRedo(currentSessionId)
          scrollToBottom?.()
        } catch (error) {
          restoreConsumedInput(error)
          toast.error(error instanceof Error ? error.message : t("chat.chatInput.toast.redoFailed"))
        }
        return
      } else if (commandName === "timeline" && currentSessionId) {
        releaseConsumedComposerState()
        setTimelineDialogOpen(true)
        return
      } else if (commandName === "compact" && currentSessionId) {
        releaseConsumedComposerState()
        try {
          const directory =
            useSessionUIStore.getState().getDirectoryForSession(currentSessionId) ?? currentDirectory ?? undefined
          const { currentProviderId, currentModelId } = useConfigStore.getState()
          await sessionActions.waitForConnectionOrThrow()
          const sdk = directory ? axCodeClient.getScopedSdkClient(directory) : axCodeClient.getSdkClient()
          const result = await sdk.session.summarize({
            sessionID: currentSessionId,
            directory,
            modelID: currentModelId || "",
            providerID: currentProviderId || "",
          })
          // The generated SDK resolves with `{ error }` instead of throwing, so without
          // this a rejected summarize cleared the composer and reported success.
          if (result?.error) {
            throw new Error(formatSdkError(result.error))
          }
        } catch (error) {
          restoreConsumedInput(error)
          toast.error(error instanceof Error ? error.message : t("chat.chatInput.toast.compactFailed"))
        }
        return
      } else if (commandName === "summary" && currentSessionId) {
        releaseConsumedComposerState()
        try {
          await sessionActions.waitForConnectionOrThrow()
          // Everything after `/summary ` is an optional topic hint
          // the user wants the summary focused on.
          const topic = slashCommand.rest
          const topicLine = topic ? ` focused on: ${topic}` : ""
          const topicBlock = topic
            ? `The user asked you to focus this summary on: ${topic}. Prioritize that topic; mention unrelated threads only in passing.`
            : ""
          const visibleText = await renderMagicPrompt("session.summary.visible", { topic_line: topicLine })
          const instructionsText = await renderMagicPrompt("session.summary.instructions", { topic_block: topicBlock })
          assertDraftTargetCurrent()
          await sendMessage(
            visibleText,
            providerIdToSend,
            modelIdToSend,
            agentNameToSend,
            [],
            agentMentionName,
            [{ text: instructionsText, synthetic: true }],
            variantToSend,
            inputMode,
            sendTarget,
          )
          scrollToBottom?.()
        } catch (error) {
          restoreConsumedInput(error)
          toast.error(error instanceof Error ? error.message : t("chat.chatInput.toast.summaryFailed"))
        }
        return
      } else if (commandName === "workspace-review" && (currentSessionId || newSessionDraftOpen)) {
        releaseConsumedComposerState()
        try {
          await sessionActions.waitForConnectionOrThrow()
          const visibleText = await renderMagicPrompt("session.review.visible")
          const instructionsText = await renderMagicPrompt("session.review.instructions")
          assertDraftTargetCurrent()
          await sendMessage(
            visibleText,
            providerIdToSend,
            modelIdToSend,
            agentNameToSend,
            [],
            agentMentionName,
            [{ text: instructionsText, synthetic: true }],
            variantToSend,
            inputMode,
            sendTarget,
          )
          scrollToBottom?.()
        } catch (error) {
          restoreConsumedInput(error)
          toast.error(error instanceof Error ? error.message : t("chat.chatInput.toast.reviewFailed"))
        }
        return
      } else if (
        (commandName === "plan" || commandName === "plan-feature") &&
        (currentSessionId || newSessionDraftOpen)
      ) {
        releaseConsumedComposerState()
        try {
          await sessionActions.waitForConnectionOrThrow()
          const visibleText = await renderMagicPrompt("session.plan.visible")
          const instructionsText = await renderMagicPrompt("session.plan.instructions")
          assertDraftTargetCurrent()
          await sendMessage(
            visibleText,
            providerIdToSend,
            modelIdToSend,
            agentNameToSend,
            [],
            agentMentionName,
            [{ text: instructionsText, synthetic: true }],
            variantToSend,
            inputMode,
            sendTarget,
          )
          scrollToBottom?.()
        } catch (error) {
          restoreConsumedInput(error)
          toast.error(error instanceof Error ? error.message : t("chat.chatInput.toast.planFeatureFailed"))
        }
        return
      } else if (commandName === "catch-up" && (currentSessionId || newSessionDraftOpen)) {
        releaseConsumedComposerState()
        try {
          await sessionActions.waitForConnectionOrThrow()
          const visibleText = await renderMagicPrompt("session.catchup.visible")
          const instructionsText = await renderMagicPrompt("session.catchup.instructions")
          assertDraftTargetCurrent()
          await sendMessage(
            visibleText,
            providerIdToSend,
            modelIdToSend,
            agentNameToSend,
            [],
            agentMentionName,
            [{ text: instructionsText, synthetic: true }],
            variantToSend,
            inputMode,
            sendTarget,
          )
          scrollToBottom?.()
        } catch (error) {
          restoreConsumedInput(error)
          toast.error(error instanceof Error ? error.message : t("chat.chatInput.toast.catchUpFailed"))
        }
        return
      } else if (commandName === "debug" && (currentSessionId || newSessionDraftOpen)) {
        releaseConsumedComposerState()
        try {
          await sessionActions.waitForConnectionOrThrow()
          const visibleText = await renderMagicPrompt("session.debug.visible")
          const instructionsText = await renderMagicPrompt("session.debug.instructions")
          assertDraftTargetCurrent()
          await sendMessage(
            visibleText,
            providerIdToSend,
            modelIdToSend,
            agentNameToSend,
            [],
            agentMentionName,
            [{ text: instructionsText, synthetic: true }],
            variantToSend,
            inputMode,
            sendTarget,
          )
          scrollToBottom?.()
        } catch (error) {
          restoreConsumedInput(error)
          toast.error(error instanceof Error ? error.message : t("chat.chatInput.toast.debugFailed"))
        }
        return
      } else if (commandName === "weigh" && (currentSessionId || newSessionDraftOpen)) {
        releaseConsumedComposerState()
        try {
          await sessionActions.waitForConnectionOrThrow()
          const visibleText = await renderMagicPrompt("session.weigh.visible")
          const instructionsText = await renderMagicPrompt("session.weigh.instructions")
          assertDraftTargetCurrent()
          await sendMessage(
            visibleText,
            providerIdToSend,
            modelIdToSend,
            agentNameToSend,
            [],
            agentMentionName,
            [{ text: instructionsText, synthetic: true }],
            variantToSend,
            inputMode,
            sendTarget,
          )
          scrollToBottom?.()
        } catch (error) {
          restoreConsumedInput(error)
          toast.error(error instanceof Error ? error.message : t("chat.chatInput.toast.weighFailed"))
        }
        return
      } else if (commandName === "explore" && (currentSessionId || newSessionDraftOpen)) {
        releaseConsumedComposerState()
        try {
          await sessionActions.waitForConnectionOrThrow()
          const visibleText = await renderMagicPrompt("session.explore.visible")
          const instructionsText = await renderMagicPrompt("session.explore.instructions")
          assertDraftTargetCurrent()
          await sendMessage(
            visibleText,
            providerIdToSend,
            modelIdToSend,
            agentNameToSend,
            [],
            agentMentionName,
            [{ text: instructionsText, synthetic: true }],
            variantToSend,
            inputMode,
            sendTarget,
          )
          scrollToBottom?.()
        } catch (error) {
          restoreConsumedInput(error)
          toast.error(error instanceof Error ? error.message : t("chat.chatInput.toast.exploreFailed"))
        }
        return
      }
    }

    const currentSessionDirectory = currentSessionId
      ? useSessionUIStore.getState().getDirectoryForSession(currentSessionId) || currentDirectory
      : currentDirectory
    const shouldAddResponseStyle =
      newSessionDraftOpen || (currentSessionId ? !hasUserMessages(currentSessionId, currentSessionDirectory) : false)
    if (shouldAddResponseStyle) {
      const responseStyleInstruction = await fetchResponseStyleInstruction().catch(() => null)
      if (responseStyleInstruction) {
        additionalParts.push({
          text: wrapSystemReminder(responseStyleInstruction),
          synthetic: true,
        })
      }
    }

    try {
      const expandText = useSnippetsStore.getState().expandText
      primaryText = await expandText(primaryText)
      for (const part of additionalParts) {
        if (!part.synthetic) part.text = await expandText(part.text)
      }
    } catch (error) {
      console.warn("[ChatInput] Failed to expand snippets, sending original text:", error)
    }

    // Mention heuristics can turn handles like `@name.dev` into ghost file
    // attachments; drop the ones whose path does not exist, or the runtime
    // rejects the whole prompt with a 400.
    primaryAttachments = await filterMissingInlineAttachments(primaryAttachments, (directory) =>
      axCodeClient.listLocalDirectory(directory),
    )
    for (const part of additionalParts) {
      if (part.attachments && part.attachments.length > 0) {
        part.attachments = await filterMissingInlineAttachments(part.attachments, (directory) =>
          axCodeClient.listLocalDirectory(directory),
        )
      }
    }

    // Collect all attachments for error recovery. Only the composer's own attachments are
    // restored to the composer; queue entries carry theirs back with the entry itself.
    // Mention-derived inline attachments are excluded from the restore set: the restored
    // text still carries the `@path` mentions, so resending re-derives them — restoring
    // them here too would attach the same file twice.
    const restorableAttachments = composerAttachmentsForRestore.filter(
      (attachment) => !isInlineServerAttachment(attachment),
    )

    // Every prompt in this send runs in one mode. A queued entry keeps the mode it was queued in
    // (Agent when it recorded none), not the one the composer is in now. A send that folds queued
    // entries and the composer text together uses their mode only when they all agree; mixed
    // modes go out as the plain prompts they are, so nothing is remapped the user did not ask for.
    const queuedWorkModes = consumesQueue
      ? queuedMessagesToSend.map((entry) => parseWorkMode(entry.sendConfig?.workMode))
      : []
    // The composer joins that merge when it adds text — a file with no typed text is not a prompt,
    // so its chip must not downgrade a queued entry's mode — and whenever the send carries no
    // queued prompt at all, where its mode is the only one there is. A review-comment draft does
    // become prompt text, so a draft counts as text.
    const composerContributesText = inputSnapshot.message.trim().length > 0 || hasDrafts
    const composerJoinsMerge = !queuedOnly && (composerContributesText || queuedWorkModes.length === 0)
    const mergedWorkModes: WorkModeId[] = [...queuedWorkModes, ...(composerJoinsMerge ? [submittedWorkMode] : [])]
    const sendWorkMode: WorkModeId =
      mergedWorkModes.length > 0 && mergedWorkModes.every((mode) => mode === mergedWorkModes[0])
        ? mergedWorkModes[0]!
        : "agent"

    // The awaits above (response style, snippet expansion, attachment filtering) can
    // outlive a draft retarget, and sendMessage resolves the live draft afterwards.
    // Refuse like the stale-revision check and let the failure path restore the input.
    const draftTargetRefusal = isDraftTargetCurrent() ? null : new Error(INVALID_SEND_TARGET_MESSAGE)
    const sendPromise = draftTargetRefusal
      ? Promise.reject(draftTargetRefusal)
      : sendMessage(
          primaryText,
          providerIdToSend,
          modelIdToSend,
          agentNameToSend,
          primaryAttachments,
          agentMentionName,
          additionalParts.length > 0 ? additionalParts : undefined,
          variantToSend,
          // A queued entry is an ordinary prompt regardless of what the composer is
          // in now: sending it while in shell mode ran the prompt text as a shell
          // command in the project directory.
          queuedOnly ? "normal" : inputMode,
          {
            ...sendTarget,
            // A queued entry keeps one id across its attempts, so a manual send racing the
            // auto-sender (or a retry) is deduplicated by the server instead of delivering
            // the same prompt twice. Minted before dispatch when the entry had none yet.
            messageId: queuedOnly ? queuedEntryMessageId : undefined,
            // Only a direct send from a composer that shows the team row carries the team. A queued
            // entry is dispatched later, when the team on screen may no longer be the one it was typed under.
            agentTeam: queuedOnly || isMobile || inputMode === "shell" ? undefined : submittedAgentTeam,
            workMode: sendWorkMode,
            allowUnverifiedToolCalling: options?.allowUnverifiedToolCalling,
          },
        )

    if (typeof window === "undefined") {
      scrollToBottom?.()
    } else {
      window.requestAnimationFrame(() => {
        scrollToBottom?.()
      })
    }

    void sendPromise
      .then(() => {
        if (currentSessionId && manualQueuedEntryId) {
          markQueuedEntryInFlight(manualQueuedEntryId, false)
          useMessageQueueStore.getState().removeFromQueue(currentSessionId, manualQueuedEntryId)
        }
        // Remember free-form prompts for the recent chips (skip slash commands).
        if (primaryText.trim() && !primaryText.trimStart().startsWith("/")) {
          recordRecentPrompt(primaryText)
        }
        // Clear linked issue after successful message send. Only clear if it's
        // still the same link that was sent — the user may have linked a new
        // issue/PR while this send was in flight, and that should survive.
        if (linkedIssue) {
          setLinkedIssue((current) => (current === linkedIssue ? null : current))
        }
        if (linkedPr) {
          setLinkedPr((current) => (current === linkedPr ? null : current))
        }
      })
      .catch((error: unknown) => {
        const rawMessage =
          error instanceof Error ? error.message : typeof error === "string" ? error : String(error ?? "")
        const normalized = rawMessage.toLowerCase()

        console.error("Message send failed:", rawMessage || error)

        // Back to what it was before this send: queued, or still unconfirmed when it was a Send again.
        if (currentSessionId && manualQueuedEntryId) {
          markQueuedEntryInFlight(manualQueuedEntryId, false)
          useMessageQueueStore
            .getState()
            .setDelivery(currentSessionId, manualQueuedEntryId, consumedQueueSnapshot[0]?.delivery)
        }

        const { failedSessionId, viewingFailedSession } = restoreConsumedInput(error)

        // The snapshot above is the composer text before the review comments were appended,
        // so restoring the comments is what recovers them: with an empty composer the text
        // restore is skipped entirely and the comments were lost without a trace.
        restoreConsumedDrafts(drafts)

        // Restore the composer's attachments, merged with whatever the user attached while
        // the send was in flight: replacing the list dropped those.
        const restoreComposerAttachments = (attachments: AttachedFile[]) => {
          if (attachments.length === 0) return
          if (!viewingFailedSession) {
            // Put them in the failed target's own draft slot. Dropping them
            // because another session was on screen lost the attachment with no
            // trace, even though the text went back. A send from a new-chat draft
            // has no captured session id; its slot is keyed "" (the key
            // setActiveAttachmentDraft(currentSessionId ?? "") uses for drafts).
            const failedDraftKey = failedSessionId ?? ""
            useInputStore.setState((state) => {
              const existing = state.attachmentsByDraft[failedDraftKey] ?? []
              const existingIds = new Set(existing.map((file) => file.id))
              const missing = attachments.filter((file) => !existingIds.has(file.id))
              if (missing.length === 0) return state
              return {
                attachmentsByDraft: {
                  ...state.attachmentsByDraft,
                  [failedDraftKey]: [...existing, ...missing],
                },
              }
            })
            return
          }
          const currentFiles = useInputStore.getState().attachedFiles
          const currentIds = new Set(currentFiles.map((file) => file.id))
          const missing = attachments.filter((file) => !currentIds.has(file.id))
          if (missing.length === 0) return
          useInputStore.getState().setAttachedFiles([...currentFiles, ...missing])
        }

        // A failed send must not consume the queue or the composer text: put the taken
        // entries back at the position they came from and restore the text that was
        // folded into them. A manually dispatched middle entry must not jump the queue.
        if (currentSessionId && consumedQueueSnapshot.length > 0) {
          useMessageQueueStore.setState((queueState) => {
            const queue = queueState.queuedMessages[currentSessionId] ?? []
            const present = new Set(queue.map((message) => message.id))
            const restored = consumedQueueSnapshot.filter((message) => !present.has(message.id))
            if (restored.length === 0) {
              return queueState
            }
            const index = Math.min(consumedQueueIndex, queue.length)
            return {
              queuedMessages: {
                ...queueState.queuedMessages,
                [currentSessionId]: [...queue.slice(0, index), ...restored, ...queue.slice(index)],
              },
            }
          })
        }

        const isSoftNetworkError =
          normalized.includes("timeout") ||
          normalized.includes("timed out") ||
          normalized.includes("may still be processing") ||
          normalized.includes("being processed") ||
          normalized.includes("failed to fetch") ||
          normalized.includes("networkerror") ||
          normalized.includes("network error") ||
          normalized.includes("gateway timeout") ||
          normalized === "failed to send message"

        if (
          normalized.includes("payload too large") ||
          normalized.includes("413") ||
          normalized.includes("entity too large")
        ) {
          toast.error(t("chat.chatInput.toast.attachmentsTooLarge"))
          restoreComposerAttachments(restorableAttachments)
          return
        }

        if (isSoftNetworkError) {
          if (restorableAttachments.length > 0) {
            // restoreComposerAttachments already files them under the failed
            // session's draft when it is not on screen; gating on
            // viewingFailedSession lost the attachments entirely.
            restoreComposerAttachments(restorableAttachments)
            if (viewingFailedSession) {
              toast.error(t("chat.chatInput.toast.sendAttachmentsFailed"))
            }
          }
          return
        }

        restoreComposerAttachments(restorableAttachments)
        // The catalog can be wrong about tool calling for a custom or local model, so that refusal
        // offers one resend of the restored text. A CLI model is refused without the offer.
        if (workModeBlockedReasonOfError(error) === "noToolCalling" && viewingFailedSession) {
          toast.error(rawMessage, {
            action: {
              label: t("chat.workMode.sendAnyway"),
              onClick: () => {
                // The override is for the refused request only. A toast outlives it: the user may
                // have moved to another chat, or replaced the restored text, since it appeared.
                const live = useSessionUIStore.getState()
                // A draft retargeted to another project is another request too.
                const sameTarget =
                  live.currentSessionId === currentSessionId &&
                  Boolean(live.newSessionDraft?.open) === newSessionDraftOpen &&
                  isDraftTargetCurrent()
                const sameRequest = queuedOnly || messageRef.current === consumedInputSnapshot
                if (!sameTarget || !sameRequest) return
                void handleSubmitRef.current({ ...options, allowUnverifiedToolCalling: true })
              },
            },
          })
          return
        }
        toast.error(rawMessage || t("chat.chatInput.toast.messageSendFailed"))
      })

    if (!isMobile) {
      textareaRef.current?.focus()
    }
  }

  // Update ref with latest handleSubmit on every render
  handleSubmitRef.current = handleSubmit

  // Primary action for send button - respects queue mode setting
  const handlePrimaryAction = React.useCallback(() => {
    const inputSnapshot = getCurrentInputSnapshot()
    const canQueue = inputMode === "normal" && inputSnapshot.hasContent && currentSessionId && sessionPhase !== "idle"
    if (queueModeEnabled && canQueue) {
      handleQueueMessage()
    } else {
      void handleSubmitRef.current()
    }
  }, [inputMode, getCurrentInputSnapshot, currentSessionId, sessionPhase, queueModeEnabled, handleQueueMessage])

  // Draft welcome presets: populate the composer and submit immediately.
  // getCurrentInputSnapshot reads textareaRef.current.value first, so setting it
  // synchronously lets handleSubmit pick up the preset text in the same tick.
  const submitPresetPrompt = React.useCallback((text: string) => {
    const textarea = textareaRef.current
    if (textarea) {
      textarea.value = text
    }
    setMessage(text)
    void handleSubmitRef.current()
  }, [])

  // Preset chips rendered outside this component (e.g. under the welcome
  // message on narrow surfaces) request a submit via the input store; consume
  // it here so it routes through the same command-aware submit path.
  React.useEffect(() => {
    if (pendingPresetSubmit == null) return
    const text = useInputStore.getState().consumePendingPresetSubmit()
    if (text) submitPresetPrompt(text)
  }, [pendingPresetSubmit, submitPresetPrompt])

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // Early return during IME composition to prevent interference with autocomplete.
    // Uses keyCode === 229 fallback for WebKit where compositionend fires before keydown.
    if (isIMECompositionEvent(e)) return

    if (inputMode === "shell" && e.key === "Escape") {
      e.preventDefault()
      setInputMode("normal")
      if (historyIndex >= 0) exitPromptBrowsing()
      return
    }

    if (inputMode === "shell" && e.key === "Backspace" && message.length === 0) {
      e.preventDefault()
      setInputMode("normal")
      if (historyIndex >= 0) exitPromptBrowsing()
      return
    }

    if ((e.key === "Backspace" || e.key === "Delete") && !e.metaKey && !e.ctrlKey && !e.altKey) {
      const textarea = textareaRef.current
      const selectionStart = textarea?.selectionStart ?? message.length
      const selectionEnd = textarea?.selectionEnd ?? message.length
      const hasCollapsedSelection = selectionStart === selectionEnd

      if (hasCollapsedSelection) {
        const probeIndex = e.key === "Backspace" ? selectionStart - 1 : selectionStart
        const deletion = resolveFileMentionDeletion(
          message,
          probeIndex,
          (name) => knownAgentNamesRef.current.has(name),
          isConfirmedFilePath,
        )

        if (deletion) {
          confirmedMentionsRef.current.delete(deletion.mentionContent)
          e.preventDefault()
          setMessage(deletion.nextMessage)
          requestAnimationFrame(() => {
            if (textareaRef.current) {
              textareaRef.current.selectionStart = deletion.cursorPosition
              textareaRef.current.selectionEnd = deletion.cursorPosition
            }
            adjustTextareaHeight()
          })
          updateAutocompleteState(deletion.nextMessage, deletion.cursorPosition)
          return
        }
      }
    }

    // Shift+Enter is a newline, never an autocomplete selection. The menu still gets the
    // plain keys; when it has no row to act on it reports the key unconsumed and the textarea
    // handles it (Enter sends the message again).
    const autocompleteKey = e.key === "Enter" && e.shiftKey ? null : e.key
    const autocompleteKeys = ["Enter", "ArrowUp", "ArrowDown", "Escape", "Tab"]

    if (showCommandAutocomplete && commandRef.current) {
      if (autocompleteKey && autocompleteKeys.includes(autocompleteKey)) {
        if (commandRef.current.handleKeyDown(autocompleteKey)) {
          e.preventDefault()
          return
        }
      }
    }

    if (showSkillAutocomplete && skillRef.current) {
      if (autocompleteKey && autocompleteKeys.includes(autocompleteKey)) {
        if (skillRef.current.handleKeyDown(autocompleteKey)) {
          e.preventDefault()
          return
        }
      }
    }

    if (showSnippetAutocomplete && snippetRef.current) {
      if (autocompleteKey && autocompleteKeys.includes(autocompleteKey)) {
        if (snippetRef.current.handleKeyDown(autocompleteKey)) {
          e.preventDefault()
          return
        }
      }
    }

    if (showFileMention && mentionRef.current) {
      if (autocompleteKey && autocompleteKeys.includes(autocompleteKey)) {
        if (mentionRef.current.handleKeyDown(autocompleteKey)) {
          e.preventDefault()
          return
        }
      }
    }

    if (isDesktopExpanded && e.key === "Escape") {
      e.preventDefault()
      setExpandedInput(false)
      return
    }

    const cycleAgentBackwardShortcut =
      cycleAgentShortcut && !cycleAgentShortcut.includes("shift") ? normalizeCombo(`shift+${cycleAgentShortcut}`) : ""
    const cycleAgentDirection =
      cycleAgentBackwardShortcut && eventMatchesShortcut(e, cycleAgentBackwardShortcut)
        ? -1
        : eventMatchesShortcut(e, cycleAgentShortcut)
          ? 1
          : 0

    if (
      cycleAgentDirection !== 0 &&
      !showCommandAutocomplete &&
      !showSkillAutocomplete &&
      !showSnippetAutocomplete &&
      !showFileMention
    ) {
      e.preventDefault()
      e.stopPropagation()
      handleCycleAgent(cycleAgentDirection)
      return
    }

    // Handle ArrowUp/ArrowDown for message history navigation
    // ArrowUp: only when cursor at start (position 0) or input is empty
    // ArrowDown: also works when cursor at end (to cycle forward through history)
    const isAnyAutocompleteOpen =
      showCommandAutocomplete || showSkillAutocomplete || showSnippetAutocomplete || showFileMention
    const cursorAtStart = textareaRef.current?.selectionStart === 0 && textareaRef.current?.selectionEnd === 0
    const cursorAtEnd =
      textareaRef.current?.selectionStart === message.length && textareaRef.current?.selectionEnd === message.length
    const canNavigateHistoryUp = !isAnyAutocompleteOpen && (message.length === 0 || cursorAtStart)
    const canNavigateHistoryDown = !isAnyAutocompleteOpen && (message.length === 0 || cursorAtEnd)

    // Markdown-aware auto-pairing (source mode), normal input only.
    if (inputMode === "normal" && !isAnyAutocompleteOpen && !e.metaKey && !e.ctrlKey && !e.altKey) {
      const ta = textareaRef.current
      const selStart = ta?.selectionStart ?? -1
      const selEnd = ta?.selectionEnd ?? -1

      if (ta && selStart >= 0) {
        const applyEdit = (next: string, caretStart: number, caretEnd: number) => {
          e.preventDefault()
          if (historyIndex >= 0) exitPromptBrowsing()
          setMessage(next)
          requestAnimationFrame(() => {
            const current = textareaRef.current
            if (current) {
              current.selectionStart = caretStart
              current.selectionEnd = caretEnd
            }
            adjustTextareaHeight()
          })
          updateAutocompleteState(next, caretEnd)
        }

        // Wrap the current selection: select text, press ` * _ ~ ( [ { " '
        const WRAP_PAIRS: Record<string, [string, string]> = {
          "`": ["`", "`"],
          "*": ["*", "*"],
          _: ["_", "_"],
          "~": ["~", "~"],
          "(": ["(", ")"],
          "[": ["[", "]"],
          "{": ["{", "}"],
          '"': ['"', '"'],
          "'": ["'", "'"],
        }
        if (selEnd > selStart && WRAP_PAIRS[e.key]) {
          const [open, close] = WRAP_PAIRS[e.key]
          const selected = message.slice(selStart, selEnd)
          const next = `${message.slice(0, selStart)}${open}${selected}${close}${message.slice(selEnd)}`
          applyEdit(next, selStart + open.length, selEnd + open.length)
          return
        }

        // Typing the third backtick at line start expands into a fenced
        // code block with the caret on the empty middle line (Slack-like).
        if (e.key === "`" && selStart === selEnd) {
          const before = message.slice(0, selStart)
          if (/(^|\n)``$/.test(before)) {
            const after = message.slice(selEnd)
            const next = `${before}\`\n\n\`\`\`${after}`
            const caret = before.length + 2 // after the completed ``` and first newline
            applyEdit(next, caret, caret)
            return
          }
        }
      }
    }

    const recallHistory = promptRecallHistoryForNavigation({
      live: liveRecall,
      browsing: browsingHistory,
      index: historyIndex,
    })
    if (e.key === "ArrowUp" && canNavigateHistoryUp && recallHistory.length > 0) {
      e.preventDefault()
      const step = stepPromptRecall({
        history: recallHistory,
        index: historyIndex,
        direction: "older",
        draft: draftMessage,
        draftMode,
        message,
        mode: inputMode,
      })
      if (step?.moved) {
        if (historyIndex < 0) setBrowsingHistory([...recallHistory])
        setHistoryIndex(step.index)
        setDraftMessage(step.draft)
        setDraftMode(step.draftMode)
        setMessage(step.message)
        if (step.mode !== inputMode) setInputMode(step.mode)
      }
      // Move cursor to start after history navigation. At the oldest entry, stay there.
      requestAnimationFrame(() => {
        textareaRef.current?.setSelectionRange(0, 0)
      })
      return
    }

    if (e.key === "ArrowDown" && canNavigateHistoryDown && historyIndex >= 0) {
      e.preventDefault()
      const step = stepPromptRecall({
        history: recallHistory,
        index: historyIndex,
        direction: "newer",
        draft: draftMessage,
        draftMode,
        message,
        mode: inputMode,
      })
      if (!step?.moved) return
      setHistoryIndex(step.index)
      setDraftMessage(step.draft)
      setDraftMode(step.draftMode)
      setMessage(step.message)
      if (step.mode !== inputMode) setInputMode(step.mode)
      if (step.index < 0) setBrowsingHistory(null)
      return
    }

    // Handle Enter/Ctrl+Enter based on queue mode
    if (e.key === "Enter" && !e.shiftKey && (!isMobile || e.ctrlKey || e.metaKey)) {
      e.preventDefault()

      const isCtrlEnter = e.ctrlKey || e.metaKey

      // Queue mode: Enter queues, Ctrl+Enter sends
      // Normal mode: Enter sends, Ctrl+Enter queues
      // Note: Queueing only works when there's an existing session (currentSessionId)
      // For new sessions (draft), always send immediately
      const canQueue = inputMode === "normal" && hasContent && currentSessionId && sessionPhase !== "idle"

      if (queueModeEnabled) {
        if (isCtrlEnter || !canQueue) {
          // Ctrl+Enter sends, or Enter when can't queue (new session)
          handleSubmit()
        } else {
          // Enter queues when we have a session
          handleQueueMessage()
        }
      } else {
        if (isCtrlEnter && canQueue) {
          // Ctrl+Enter queues when we have a session
          handleQueueMessage()
        } else {
          // Enter sends
          handleSubmit()
        }
      }
    }
  }

  const measureCaretInTextarea = React.useCallback((textarea: HTMLTextAreaElement, cursorPosition: number) => {
    const doc = textarea.ownerDocument
    const win = doc.defaultView
    if (!win) return null

    const style = win.getComputedStyle(textarea)
    const mirror = doc.createElement("div")
    const mirrorStyle = mirror.style

    mirrorStyle.position = "absolute"
    mirrorStyle.visibility = "hidden"
    mirrorStyle.pointerEvents = "none"
    mirrorStyle.whiteSpace = "pre-wrap"
    mirrorStyle.wordWrap = "break-word"
    mirrorStyle.overflow = "hidden"
    mirrorStyle.left = "-9999px"
    mirrorStyle.top = "0"

    mirrorStyle.width = `${textarea.clientWidth}px`
    mirrorStyle.font = style.font
    mirrorStyle.fontSize = style.fontSize
    mirrorStyle.fontFamily = style.fontFamily
    mirrorStyle.fontWeight = style.fontWeight
    mirrorStyle.fontStyle = style.fontStyle
    mirrorStyle.fontVariant = style.fontVariant
    mirrorStyle.letterSpacing = style.letterSpacing
    mirrorStyle.textTransform = style.textTransform
    mirrorStyle.textIndent = style.textIndent
    mirrorStyle.padding = style.padding
    mirrorStyle.border = style.border
    mirrorStyle.boxSizing = style.boxSizing
    mirrorStyle.lineHeight = style.lineHeight
    mirrorStyle.tabSize = style.tabSize

    mirror.textContent = textarea.value.slice(0, cursorPosition)
    const marker = doc.createElement("span")
    marker.textContent = textarea.value.slice(cursorPosition, cursorPosition + 1) || " "
    mirror.appendChild(marker)

    doc.body.appendChild(mirror)
    const top = marker.offsetTop
    const left = marker.offsetLeft
    doc.body.removeChild(mirror)

    return { top, left }
  }, [])

  const updateAutocompleteOverlayPosition = React.useCallback(() => {
    if (!isDesktopExpanded) {
      setAutocompleteOverlayPosition(null)
      return
    }

    if (!showCommandAutocomplete && !showSkillAutocomplete && !showSnippetAutocomplete && !showFileMention) {
      setAutocompleteOverlayPosition(null)
      return
    }

    const textarea = textareaRef.current
    const container = dropZoneRef.current
    if (!textarea || !container) return

    const cursor = textarea.selectionStart ?? message.length
    const caret = measureCaretInTextarea(textarea, cursor)
    if (!caret) return

    const textareaRect = textarea.getBoundingClientRect()
    const containerRect = container.getBoundingClientRect()

    const caretY = textareaRect.top - containerRect.top + (caret.top - textarea.scrollTop)
    const caretX = textareaRect.left - containerRect.left + (caret.left - textarea.scrollLeft)

    const popupMargin = 8
    const estimatedPopupHeight = 260
    const spaceAbove = caretY - popupMargin
    const spaceBelow = containerRect.height - caretY - popupMargin
    const place: "above" | "below" = spaceBelow >= estimatedPopupHeight || spaceBelow >= spaceAbove ? "below" : "above"

    const desiredWidth = showFileMention ? 520 : showCommandAutocomplete || showSnippetAutocomplete ? 450 : 360
    const clampedLeft = Math.max(popupMargin, Math.min(caretX - 24, containerRect.width - desiredWidth - popupMargin))

    const maxHeight = Math.max(120, Math.min(estimatedPopupHeight, place === "below" ? spaceBelow : spaceAbove))

    setAutocompleteOverlayPosition({
      top: place === "below" ? caretY + 22 : caretY - 6,
      left: clampedLeft,
      place,
      maxHeight,
    })
  }, [
    isDesktopExpanded,
    measureCaretInTextarea,
    message.length,
    showCommandAutocomplete,
    showFileMention,
    showSnippetAutocomplete,
    showSkillAutocomplete,
  ])

  React.useLayoutEffect(() => {
    updateAutocompleteOverlayPosition()
  }, [
    updateAutocompleteOverlayPosition,
    message,
    showCommandAutocomplete,
    showSkillAutocomplete,
    showSnippetAutocomplete,
    showFileMention,
    isDesktopExpanded,
  ])

  React.useEffect(() => {
    if (!isDesktopExpanded) return
    const onResize = () => updateAutocompleteOverlayPosition()
    window.addEventListener("resize", onResize)
    return () => {
      window.removeEventListener("resize", onResize)
    }
  }, [isDesktopExpanded, updateAutocompleteOverlayPosition])

  const startAbortIndicator = React.useCallback(() => {
    if (abortTimeoutRef.current) {
      clearTimeout(abortTimeoutRef.current)
      abortTimeoutRef.current = null
    }

    setShowAbortStatus(true)

    abortTimeoutRef.current = setTimeout(() => {
      setShowAbortStatus(false)
      abortTimeoutRef.current = null
    }, 1800)
  }, [])

  const handleAbort = React.useCallback(() => {
    clearAbortPrompt()
    startAbortIndicator()

    const abortedSessionId = currentSessionId
    void abortCurrentOperation(abortedSessionId || undefined).finally(() => {
      // The prompt was cleared above, so the effect that normally acknowledges
      // the flag can never see it again. Without this, the unacknowledged flag
      // suppresses the working indicator for the next turn.
      if (abortedSessionId) acknowledgeSessionAbort(abortedSessionId)
    })
  }, [abortCurrentOperation, acknowledgeSessionAbort, clearAbortPrompt, currentSessionId, startAbortIndicator])

  const handleCycleAgent = React.useCallback(
    (direction: 1 | -1 = 1) => {
      const nextAgentName = getCycledPrimaryAgentName(agents, currentAgentName, direction)
      if (!nextAgentName) return

      setAgent(nextAgentName)

      if (currentSessionId) {
        saveSessionAgentSelection(currentSessionId, nextAgentName)
      }
    },
    [agents, currentAgentName, currentSessionId, setAgent, saveSessionAgentSelection],
  )

  const adjustTextareaHeight = React.useCallback(
    (options?: { allowShrink?: boolean }) => {
      const textarea = textareaRef.current
      if (!textarea) {
        return
      }

      const previousScrollTop = textarea.scrollTop

      if (isDesktopExpanded) {
        textarea.style.height = "100%"
        textarea.style.maxHeight = "none"
        setTextareaSize(null)
        if (textarea.scrollTop !== previousScrollTop) {
          textarea.scrollTop = previousScrollTop
        }
        return
      }

      if (options?.allowShrink ?? true) {
        textarea.style.height = "auto"
      }

      const view = textarea.ownerDocument?.defaultView
      const computedStyle = view ? view.getComputedStyle(textarea) : null
      const lineHeight = computedStyle ? parseFloat(computedStyle.lineHeight) : NaN
      const paddingTop = computedStyle ? parseFloat(computedStyle.paddingTop) : NaN
      const paddingBottom = computedStyle ? parseFloat(computedStyle.paddingBottom) : NaN
      const fallbackLineHeight = 22
      const fallbackPadding = 16
      const paddingTotal =
        Number.isNaN(paddingTop) || Number.isNaN(paddingBottom) ? fallbackPadding : paddingTop + paddingBottom
      const targetLineHeight = Number.isNaN(lineHeight) ? fallbackLineHeight : lineHeight
      const maxHeight = targetLineHeight * MAX_VISIBLE_TEXTAREA_LINES + paddingTotal
      const scrollHeight = textarea.scrollHeight || textarea.offsetHeight
      const nextHeight = Math.min(scrollHeight, maxHeight)

      textarea.style.height = `${nextHeight}px`
      textarea.style.maxHeight = `${maxHeight}px`
      if (textarea.scrollTop !== previousScrollTop) {
        textarea.scrollTop = previousScrollTop
      }

      setTextareaSize((prev) => {
        if (prev && prev.height === nextHeight && prev.maxHeight === maxHeight) {
          return prev
        }
        return { height: nextHeight, maxHeight }
      })
    },
    [isDesktopExpanded],
  )

  React.useLayoutEffect(() => {
    const allowShrink = message.length < previousMessageLengthRef.current
    previousMessageLengthRef.current = message.length
    adjustTextareaHeight({ allowShrink })
  }, [adjustTextareaHeight, message, isMobile])

  const updateAutocompleteState = React.useCallback(
    (value: string, cursorPosition: number) => {
      if (inputMode === "shell") {
        setShowCommandAutocomplete(false)
        setShowFileMention(false)
        setShowSkillAutocomplete(false)
        setShowSnippetAutocomplete(false)
        return
      }

      if (value.startsWith("/")) {
        const firstSpace = value.indexOf(" ")
        const firstNewline = value.indexOf("\n")
        const commandEnd = Math.min(
          firstSpace === -1 ? value.length : firstSpace,
          firstNewline === -1 ? value.length : firstNewline,
        )

        if (cursorPosition <= commandEnd && firstSpace === -1) {
          const commandText = value.substring(1, commandEnd)
          setCommandQuery(commandText)
          setShowCommandAutocomplete(true)
          setShowFileMention(false)
          setShowSkillAutocomplete(false)
          setShowSnippetAutocomplete(false)
          return
        }
      }

      setShowCommandAutocomplete(false)

      const textBeforeCursor = value.substring(0, cursorPosition)

      const lastSlashSymbol = textBeforeCursor.lastIndexOf("/")
      if (lastSlashSymbol !== -1) {
        const charBefore = lastSlashSymbol > 0 ? textBeforeCursor[lastSlashSymbol - 1] : null
        const textAfterSlash = textBeforeCursor.substring(lastSlashSymbol + 1)
        const hasSeparator = textAfterSlash.includes(" ") || textAfterSlash.includes("\n")
        const isWordBoundary = !charBefore || /\s/.test(charBefore)

        if (isWordBoundary && !hasSeparator) {
          setSkillQuery(textAfterSlash)
          setShowSkillAutocomplete(true)
          setShowFileMention(false)
          return
        }
      }

      setShowSkillAutocomplete(false)
      setSkillQuery("")

      const detectedSnippetQuery = detectTriggerQueryAtCursor(textBeforeCursor, "#")
      if (detectedSnippetQuery !== null) {
        setSnippetQuery(detectedSnippetQuery)
        setShowSnippetAutocomplete(true)
        setShowFileMention(false)
        return
      }

      setShowSnippetAutocomplete(false)

      const detectedMentionQuery = detectMentionQueryAtCursor(textBeforeCursor)
      if (detectedMentionQuery !== null) {
        setMentionQuery(detectedMentionQuery)
        setShowFileMention(true)
      } else {
        setShowFileMention(false)
      }
    },
    [
      inputMode,
      setCommandQuery,
      setMentionQuery,
      setShowCommandAutocomplete,
      setShowFileMention,
      setShowSkillAutocomplete,
      setSkillQuery,
    ],
  )

  const insertTextAtSelection = React.useCallback(
    (text: string) => {
      if (!text) {
        return
      }

      const textarea = textareaRef.current
      if (!textarea) {
        const nextValue = message + text
        setMessage(nextValue)
        updateAutocompleteState(nextValue, nextValue.length)
        requestAnimationFrame(() => adjustTextareaHeight())
        return
      }

      const start = textarea.selectionStart ?? message.length
      const end = textarea.selectionEnd ?? message.length
      const nextValue = `${message.substring(0, start)}${text}${message.substring(end)}`
      setMessage(nextValue)
      const cursorPosition = start + text.length

      requestAnimationFrame(() => {
        const currentTextarea = textareaRef.current
        if (currentTextarea) {
          currentTextarea.selectionStart = cursorPosition
          currentTextarea.selectionEnd = cursorPosition
        }
        adjustTextareaHeight()
      })

      updateAutocompleteState(nextValue, cursorPosition)
    },
    [adjustTextareaHeight, message, updateAutocompleteState],
  )

  const handleTextChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    if (historyIndex >= 0) exitPromptBrowsing()
    const value = e.target.value
    const cursorPosition = e.target.selectionStart ?? value.length

    if (inputMode === "normal" && value.startsWith("!")) {
      const shellCommand = value.slice(1)
      const nextCursor = Math.max(0, cursorPosition - 1)
      setInputMode("shell")
      setMessage(shellCommand)
      adjustTextareaHeight()
      setShowCommandAutocomplete(false)
      setShowSkillAutocomplete(false)
      setShowFileMention(false)
      requestAnimationFrame(() => {
        if (textareaRef.current) {
          textareaRef.current.selectionStart = nextCursor
          textareaRef.current.selectionEnd = nextCursor
        }
      })
      return
    }

    setMessage(value)
    adjustTextareaHeight()
    updateAutocompleteState(value, cursorPosition)
  }

  const handlePaste = React.useCallback(
    async (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
      // Pasting a URL over a selection wraps it as a markdown link:
      // [selected text](pasted url).
      if (inputMode === "normal" && (currentSessionId || newSessionDraftOpen)) {
        const ta = textareaRef.current
        const selStart = ta?.selectionStart ?? -1
        const selEnd = ta?.selectionEnd ?? -1
        if (ta && selEnd > selStart) {
          const clipboardText = e.clipboardData.getData("text")
          const url = clipboardText.trim()
          const selected = message.slice(selStart, selEnd)
          if (
            PASTE_LINK_URL_PATTERN.test(url) &&
            !/\s/.test(url) &&
            selected.trim().length > 0 &&
            !selected.includes("](")
          ) {
            e.preventDefault()
            const next = `${message.slice(0, selStart)}[${selected}](${url})${message.slice(selEnd)}`
            const caret = selStart + 1 + selected.length + 2 + url.length + 1
            setMessage(next)
            requestAnimationFrame(() => {
              const current = textareaRef.current
              if (current) {
                current.selectionStart = caret
                current.selectionEnd = caret
              }
              adjustTextareaHeight()
            })
            updateAutocompleteState(next, caret)
            return
          }
        }
      }

      const fileMap = new Map<string, File>()

      Array.from(e.clipboardData.files || []).forEach((file) => {
        if (file.type.startsWith("image/")) {
          fileMap.set(`${file.name}-${file.size}`, file)
        }
      })

      Array.from(e.clipboardData.items || []).forEach((item) => {
        if (item.kind === "file" && item.type.startsWith("image/")) {
          const file = item.getAsFile()
          if (file) {
            fileMap.set(`${file.name}-${file.size}`, file)
          }
        }
      })

      const imageFiles = Array.from(fileMap.values())
      if (imageFiles.length === 0) {
        return
      }

      if (!currentSessionId && !newSessionDraftOpen) {
        return
      }

      e.preventDefault()

      const pastedText = e.clipboardData.getData("text")
      const assignedFilenames = assignImageAttachmentFilenames(imageFiles, [
        ...attachedFiles.map((file) => file.filename),
        ...pendingPastedAttachmentFilenamesRef.current,
      ])
      const citationText = buildAttachmentCitationText(assignedFilenames)
      const textarea = textareaRef.current
      const selectionStart = textarea?.selectionStart ?? message.length
      const selectionEnd = textarea?.selectionEnd ?? message.length
      const insertionText = withInlineInsertionBoundaries(
        buildImagePasteInsertion(pastedText, citationText),
        message.slice(0, selectionStart),
        message.slice(selectionEnd),
      )

      insertTextAtSelection(insertionText)

      for (let index = 0; index < imageFiles.length; index += 1) {
        const filename = assignedFilenames[index]
        const file = renameFileForAttachmentCitation(imageFiles[index], filename)
        pendingPastedAttachmentFilenamesRef.current.add(filename)
        let markReadSettled: () => void = () => {}
        const readSettled = new Promise<void>((resolve) => {
          markReadSettled = resolve
        })
        pendingPastedAttachmentReadsRef.current.add(readSettled)
        try {
          await addAttachedFile(file)
        } catch (error) {
          console.error("Clipboard image attach failed", error)
          toast.error(error instanceof Error ? error.message : t("chat.chatInput.toast.clipboardAttachFailed"))
        } finally {
          pendingPastedAttachmentFilenamesRef.current.delete(filename)
          pendingPastedAttachmentReadsRef.current.delete(readSettled)
          markReadSettled()
        }
      }
    },
    [
      addAttachedFile,
      attachedFiles,
      adjustTextareaHeight,
      currentSessionId,
      inputMode,
      message,
      newSessionDraftOpen,
      insertTextAtSelection,
      setMessage,
      t,
      updateAutocompleteState,
    ],
  )

  const handleFileSelect = (file: { name: string; path: string; relativePath?: string }) => {
    const cursorPosition = textareaRef.current?.selectionStart || 0
    const textBeforeCursor = message.substring(0, cursorPosition)
    const lastAtSymbol = textBeforeCursor.lastIndexOf("@")

    const mentionPath = resolveFileMentionPath(file, chatSearchDirectory)

    confirmedMentionsRef.current.add(mentionPath)

    if (lastAtSymbol !== -1 || textareaRef.current) {
      const { newMessage, nextCursor } = insertMentionAtCursor(message, cursorPosition, mentionPath)
      setMessage(newMessage)
      requestAnimationFrame(() => {
        if (textareaRef.current) {
          textareaRef.current.selectionStart = nextCursor
          textareaRef.current.selectionEnd = nextCursor
        }
        adjustTextareaHeight()
        updateAutocompleteState(newMessage, nextCursor)
      })
    }

    setShowFileMention(false)
    setMentionQuery("")

    textareaRef.current?.focus()
  }

  const handleContextAttachment = (file: File) => {
    const current = textareaRef.current?.value ?? message
    const cursor = textareaRef.current?.selectionStart ?? current.length
    const { newMessage, nextCursor } = removeMentionQueryAtCursor(current, cursor)
    setMessage(newMessage)
    requestAnimationFrame(() => {
      if (textareaRef.current) {
        textareaRef.current.selectionStart = nextCursor
        textareaRef.current.selectionEnd = nextCursor
      }
      adjustTextareaHeight()
      updateAutocompleteState(newMessage, nextCursor)
    })
    setShowFileMention(false)
    setMentionQuery("")
    void addAttachedFile(file).catch((error) => {
      console.error("Context attachment failed", error)
      toast.error(error instanceof Error ? error.message : t("chat.fileMentionAutocomplete.context.attachFailed"))
    })
    textareaRef.current?.focus()
  }

  const handleAgentSelect = (agentName: string) => {
    const textarea = textareaRef.current
    const cursorPosition = textarea?.selectionStart ?? message.length
    const textBeforeCursor = message.substring(0, cursorPosition)
    const lastAtSymbol = textBeforeCursor.lastIndexOf("@")

    if (lastAtSymbol !== -1 || textareaRef.current) {
      const { newMessage, nextCursor } = insertMentionAtCursor(message, cursorPosition, agentName)
      setMessage(newMessage)
      requestAnimationFrame(() => {
        if (textareaRef.current) {
          textareaRef.current.selectionStart = nextCursor
          textareaRef.current.selectionEnd = nextCursor
        }
        adjustTextareaHeight()
        updateAutocompleteState(newMessage, nextCursor)
      })
    }

    setShowFileMention(false)
    setMentionQuery("")

    textareaRef.current?.focus()
  }

  const handleSkillSelect = (skillName: string) => {
    const textarea = textareaRef.current
    const cursorPosition = textarea?.selectionStart ?? message.length
    const textBeforeCursor = message.substring(0, cursorPosition)
    const lastSlashSymbol = textBeforeCursor.lastIndexOf("/")

    if (lastSlashSymbol !== -1) {
      const newMessage = message.substring(0, lastSlashSymbol) + `/${skillName} ` + message.substring(cursorPosition)
      setMessage(newMessage)

      const nextCursor = lastSlashSymbol + skillName.length + 2
      requestAnimationFrame(() => {
        if (textareaRef.current) {
          textareaRef.current.selectionStart = nextCursor
          textareaRef.current.selectionEnd = nextCursor
        }
        adjustTextareaHeight()
        updateAutocompleteState(newMessage, nextCursor)
      })
    }

    setShowSkillAutocomplete(false)
    setSkillQuery("")

    textareaRef.current?.focus()
  }

  const handleSnippetSelect = (_snippet: unknown, trigger: string) => {
    const textarea = textareaRef.current
    const cursorPosition = textarea?.selectionStart ?? message.length
    const { newMessage, nextCursor } = insertTriggerAtCursor(message, cursorPosition, trigger, "#")
    setMessage(newMessage)
    requestAnimationFrame(() => {
      if (textareaRef.current) {
        textareaRef.current.selectionStart = nextCursor
        textareaRef.current.selectionEnd = nextCursor
      }
      adjustTextareaHeight()
      updateAutocompleteState(newMessage, nextCursor)
    })
    setShowSnippetAutocomplete(false)
    setSnippetQuery("")
    textareaRef.current?.focus()
  }

  const handleCommandSelect = (command: CommandInfo) => {
    if (command.slashSource === "snippet") {
      setMessage(`#${command.name} `)
    } else if (command.slashSource === "magic-prompt" && command.insertText?.trim()) {
      setMessage(command.insertText)
    } else {
      setMessage(`/${command.name} `)
    }

    const textareaElement = textareaRef.current as HTMLTextAreaElement & { _commandMetadata?: typeof command }
    if (textareaElement) {
      textareaElement._commandMetadata = command
    }

    setShowCommandAutocomplete(false)
    setCommandQuery("")

    const refocus = () => {
      if (textareaRef.current) {
        try {
          textareaRef.current.focus({ preventScroll: true })
        } catch {
          textareaRef.current.focus()
        }
        textareaRef.current.setSelectionRange(textareaRef.current.value.length, textareaRef.current.value.length)
      }
    }

    requestAnimationFrame(() => {
      refocus()
      requestAnimationFrame(refocus)
    })
    setTimeout(refocus, 60)
  }

  React.useEffect(() => {
    if (currentSessionId && textareaRef.current && !isMobile) {
      textareaRef.current.focus()
    }
  }, [currentSessionId, isMobile])

  React.useEffect(() => {
    if (abortPromptSessionId && abortPromptSessionId !== currentSessionId) {
      clearAbortPrompt()
    }
  }, [abortPromptSessionId, currentSessionId, clearAbortPrompt])

  React.useEffect(() => {
    canAcceptDropRef.current = Boolean(currentSessionId || newSessionDraftOpen)
  }, [currentSessionId, newSessionDraftOpen])

  const hasDraggedFiles = React.useCallback((dataTransfer: DataTransfer | null | undefined): boolean => {
    if (!dataTransfer) return false
    if (dataTransfer.files && dataTransfer.files.length > 0) return true
    if (dataTransfer.types) {
      const types = Array.from(dataTransfer.types)
      const lowerTypes = types.map((type) => type.toLowerCase())
      if (lowerTypes.includes("files")) return true
      if (lowerTypes.includes("application/x-openchamber-file-path")) return true
    }

    return false
  }, [])

  const collectDroppedFiles = React.useCallback((dataTransfer: DataTransfer | null | undefined): File[] => {
    if (!dataTransfer) return []

    const directFiles = Array.from(dataTransfer.files || [])
    if (directFiles.length > 0) {
      return directFiles
    }

    const fromItems = Array.from(dataTransfer.items || [])
      .filter((item) => item.kind === "file")
      .map((item) => item.getAsFile())
      .filter((file): file is File => Boolean(file))

    return fromItems
  }, [])


  const handleDragEnter = (e: React.DragEvent) => {
    if (!hasDraggedFiles(e.dataTransfer)) {
      return
    }
    e.preventDefault()
    e.stopPropagation()
    dragEnterCountRef.current++
    const isInternal = e.dataTransfer.types?.includes("application/x-openchamber-file-path") ?? false
    if (isInternal !== isInternalDrag) {
      setIsInternalDrag(isInternal)
    }
    if ((currentSessionId || newSessionDraftOpen) && !isDragging) {
      setIsDragging(true)
    }
  }

  const handleDragOver = (e: React.DragEvent) => {
    if (!hasDraggedFiles(e.dataTransfer)) {
      return
    }
    e.preventDefault()
    e.stopPropagation()
    e.dataTransfer.dropEffect = "copy"
    if ((currentSessionId || newSessionDraftOpen) && !isDragging) {
      setIsDragging(true)
    }
  }

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    dragEnterCountRef.current--
    if (dragEnterCountRef.current <= 0) {
      dragEnterCountRef.current = 0
      setIsDragging(false)
      setIsInternalDrag(false)
    }
  }

  const handleDragEnd = () => {
    dragEnterCountRef.current = 0
    setIsDragging(false)
    setIsInternalDrag(false)
  }

  const handleDrop = async (e: React.DragEvent) => {
    dragEnterCountRef.current = 0
    const draggedFiles = hasDraggedFiles(e.dataTransfer)
    if (!draggedFiles) {
      return
    }
    e.preventDefault()
    e.stopPropagation()
    setIsDragging(false)

    if (!currentSessionId && !newSessionDraftOpen) return

    // Internal drag: file tree → chat input (relative path as @mention)
    const internalPath = e.dataTransfer.getData("application/x-openchamber-file-path")
    if (internalPath && internalPath !== ".") {
      confirmedMentionsRef.current.add(internalPath)
      const mention = `@${internalPath}`
      const textarea = textareaRef.current
      const currentMessage = messageRef.current
      if (textarea) {
        const pos = textarea.selectionStart ?? cursorPosRef.current
        const end = textarea.selectionEnd ?? pos
        const { nextMessage, nextCursor } = buildMentionDropInsertion(currentMessage, pos, end, mention)
        setMessage(nextMessage)
        requestAnimationFrame(() => {
          textarea.selectionStart = nextCursor
          textarea.selectionEnd = nextCursor
          cursorPosRef.current = nextCursor
          textarea.focus()
        })
      } else {
        setMessage((prev) => appendInlineText(prev, mention))
      }
      return
    }

    const files = collectDroppedFiles(e.dataTransfer)

    if (files.length > 0) {
      for (const file of files) {
        try {
          await addAttachedFile(file)
        } catch (error) {
          console.error("File attach failed", error)
          toast.error(error instanceof Error ? error.message : t("chat.chatInput.toast.attachFileFailed"))
        }
      }
    }
  }

  const handleDropCapture = (e: React.DragEvent) => {
    if (!hasDraggedFiles(e.dataTransfer)) {
      return
    }
    e.preventDefault()
  }

  // Desktop native file drops. In Electron the renderer's DOM drag/drop events
  // (handleDrop/handleDropCapture) handle this, so listenDesktopNativeDragDrop
  // returns null and this effect is inert.
  React.useEffect(() => {
    if (!isDesktopShell()) return
    let cancelled = false
    let unlisten: (() => void) | null = null

    void (async () => {
      try {
        const removeListener = await listenDesktopNativeDragDrop(async (event) => {
          if (!canAcceptDropRef.current) return

          const payload = (event as { payload?: unknown }).payload
          if (!payload || typeof payload !== "object") return

          const typed = payload as { type?: string; paths?: string[]; position?: { x?: number; y?: number } }
          const type = typed.type
          const x = typed.position?.x
          const y = typed.position?.y

          // Check if drop is inside the chat input area
          const zone = dropZoneRef.current
          let inZone: boolean | null = null
          if (zone && typeof x === "number" && typeof y === "number") {
            const rect = zone.getBoundingClientRect()
            inZone = x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom
            // Handle retina displays where Tauri might report physical pixels
            if (!inZone && window.devicePixelRatio > 1) {
              const sx = x / window.devicePixelRatio
              const sy = y / window.devicePixelRatio
              inZone = sx >= rect.left && sx <= rect.right && sy >= rect.top && sy <= rect.bottom
            }
          }

          if (type === "enter" || type === "over") {
            if (inZone !== null) {
              nativeDragInsideDropZoneRef.current = inZone
            }
            setIsDragging(nativeDragInsideDropZoneRef.current)
            return
          }
          if (type === "leave") {
            nativeDragInsideDropZoneRef.current = false
            setIsDragging(false)
            return
          }
          if (type === "drop") {
            const shouldHandleDrop = inZone ?? nativeDragInsideDropZoneRef.current
            nativeDragInsideDropZoneRef.current = false
            setIsDragging(false)
            if (!shouldHandleDrop) return

            const paths = Array.isArray(typed.paths)
              ? typed.paths.filter((p): p is string => typeof p === "string")
              : []
            if (paths.length === 0) return

            for (const path of paths) {
              try {
                const normalizedPath = normalizeDroppedPath(path)
                const fileName = normalizedPath.split(/[\\/]/).pop() || normalizedPath
                let file: File

                // In the desktop shell, dropped paths are local machine paths.
                // Read bytes via native command to avoid workspace-bound /api/fs/raw restrictions.
                if (isDesktopShell()) {
                  const result = await readDesktopFile(normalizedPath)
                  const byteCharacters = atob(result.base64)
                  const byteNumbers = new Array(byteCharacters.length)
                  for (let i = 0; i < byteCharacters.length; i++) {
                    byteNumbers[i] = byteCharacters.charCodeAt(i)
                  }
                  const byteArray = new Uint8Array(byteNumbers)
                  const blob = new Blob([byteArray], { type: result.mime || "application/octet-stream" })
                  file = new File([blob], fileName, { type: result.mime || "application/octet-stream" })
                } else {
                  const response = await fetch(`${API_ENDPOINTS.fs.raw}?path=${encodeURIComponent(normalizedPath)}`)
                  if (!response.ok) {
                    throw new Error(`Failed to read dropped file (${response.status})`)
                  }
                  const blob = await response.blob()
                  file = new File([blob], fileName, { type: blob.type || "application/octet-stream" })
                }

                await addAttachedFile(file)
              } catch (error) {
                console.error("Failed to attach dropped file:", path, error)
                toast.error(
                  t("chat.chatInput.toast.attachNamedFailed", {
                    name: path.split(/[\\/]/).pop() || t("chat.chatInput.fileFallback"),
                  }),
                )
              }
            }
          }
        })

        if (!removeListener) {
          return
        }
        if (cancelled) {
          removeListener()
          return
        }
        unlisten = removeListener
      } catch (error) {
        if (!cancelled) {
          console.warn("Failed to register desktop drag-drop listener:", error)
        }
      }
    })()

    return () => {
      cancelled = true
      if (unlisten) unlisten()
    }
  }, [addAttachedFile, t])

  const fileInputRef = React.useRef<HTMLInputElement>(null)

  const attachFiles = React.useCallback(
    async (files: FileList | File[]) => {
      const list = Array.isArray(files) ? files : Array.from(files)

      for (const file of list) {
        try {
          await addAttachedFile(file)
        } catch (error) {
          console.error("File attach failed", error)
          toast.error(error instanceof Error ? error.message : t("chat.chatInput.toast.attachFileFailed"))
        }
      }
    },
    [addAttachedFile, t],
  )

  const handlePickLocalFiles = React.useCallback(() => {
    fileInputRef.current?.click()
  }, [])

  const handleLocalFileSelect = React.useCallback(
    async (event: React.ChangeEvent<HTMLInputElement>) => {
      const files = event.target.files
      if (!files) return
      await attachFiles(files)
      event.target.value = ""
    },
    [attachFiles],
  )

  const footerGapClass = "gap-x-1.5 gap-y-0"
  const showDraftTargetSelectors = newSessionDraftOpen

  const selectedDraftProject = React.useMemo(() => {
    const explicit = newSessionDraft?.selectedProjectId
      ? (projects.find((project) => project.id === newSessionDraft.selectedProjectId) ?? null)
      : null
    if (explicit) {
      return explicit
    }

    const active = activeProjectId ? (projects.find((project) => project.id === activeProjectId) ?? null) : null
    if (active) {
      return active
    }

    return projects[0] ?? null
  }, [activeProjectId, newSessionDraft?.selectedProjectId, projects])

  const selectedDraftProjectPath = React.useMemo(
    () => normalizePath(selectedDraftProject?.path ?? null),
    [selectedDraftProject?.path],
  )

  const selectedDraftProjectBranches = useGitBranches(selectedDraftProjectPath)
  const selectedDraftProjectIsGitRepo = useIsGitRepo(selectedDraftProjectPath)
  const fetchGitStatus = useGitStore((state) => state.fetchStatus)
  const fetchBranches = useGitStore((state) => state.fetchBranches)
  const [isDiscoveringDraftBranches, setIsDiscoveringDraftBranches] = React.useState(false)

  React.useEffect(() => {
    if (
      !showDraftTargetSelectors ||
      !selectedDraftProjectPath ||
      !runtimeGit ||
      selectedDraftProjectIsGitRepo !== null
    ) {
      return
    }

    void fetchGitStatus(selectedDraftProjectPath, runtimeGit, { silent: true })
  }, [fetchGitStatus, runtimeGit, selectedDraftProjectIsGitRepo, selectedDraftProjectPath, showDraftTargetSelectors])

  React.useEffect(() => {
    if (
      !showDraftTargetSelectors ||
      !selectedDraftProjectPath ||
      !selectedDraftProject ||
      !runtimeGit ||
      selectedDraftProjectIsGitRepo !== true
    ) {
      setIsDiscoveringDraftBranches(false)
      return
    }

    if (selectedDraftProjectBranches?.all) {
      setIsDiscoveringDraftBranches(false)
      return
    }

    let cancelled = false
    setIsDiscoveringDraftBranches(true)

    void fetchBranches(selectedDraftProjectPath, runtimeGit).finally(() => {
      if (!cancelled) {
        setIsDiscoveringDraftBranches(false)
      }
    })

    return () => {
      cancelled = true
    }
  }, [
    fetchBranches,
    runtimeGit,
    selectedDraftProject,
    selectedDraftProjectBranches?.all,
    selectedDraftProjectIsGitRepo,
    selectedDraftProjectPath,
    showDraftTargetSelectors,
  ])

  const selectedDraftProjectCurrentBranch = selectedDraftProjectBranches?.current?.trim() ?? ""

  const projectRootBranchOption = React.useMemo(() => {
    if (!selectedDraftProject) {
      return null
    }
    const value = normalizePath(selectedDraftProject.path)
    if (!value) {
      return null
    }
    if (!selectedDraftProjectCurrentBranch) {
      return null
    }
    return {
      value,
      label: selectedDraftProjectCurrentBranch,
    }
  }, [selectedDraftProject, selectedDraftProjectCurrentBranch])

  const worktreeBranchOptions = React.useMemo(() => {
    if (!selectedDraftProject) {
      return []
    }

    const worktrees = (() => {
      if (!selectedDraftProjectPath) {
        return []
      }
      return (
        availableWorktreesByProject.get(selectedDraftProjectPath) ??
        availableWorktreesByProject.get(selectedDraftProject.path) ??
        []
      )
    })()

    return buildSessionTargetOptions({
      projectRoot: normalizePath(selectedDraftProject.path) ?? "",
      rootBranch: selectedDraftProjectCurrentBranch,
      worktrees,
      pendingBootstrapDirectory: newSessionDraft?.bootstrapPendingDirectory ?? null,
    })
  }, [
    availableWorktreesByProject,
    newSessionDraft?.bootstrapPendingDirectory,
    selectedDraftProject,
    selectedDraftProjectCurrentBranch,
    selectedDraftProjectPath,
  ])

  const selectedDraftDirectory = React.useMemo(
    () =>
      normalizePath(newSessionDraft?.bootstrapPendingDirectory ?? null) ??
      normalizePath(newSessionDraft?.directoryOverride ?? null) ??
      selectedDraftProjectPath,
    [newSessionDraft?.bootstrapPendingDirectory, newSessionDraft?.directoryOverride, selectedDraftProjectPath],
  )
  // Session directory, else the draft's selected project or worktree, else the open project.
  // An unresolved session directory must not borrow another project's history.
  const promptHistoryDirectory = currentSessionId
    ? knownSessionDirectory
      ? (effectiveDirectory ?? knownSessionDirectory)
      : ""
    : newSessionDraftOpen
      ? (selectedDraftDirectory ?? "")
      : (effectiveDirectory ?? "")
  promptHistoryDirectoryRef.current = promptHistoryDirectory
  React.useEffect(() => {
    const generation = ++historyLoadGenerationRef.current
    const loadStartedAt = ++recallClockRef.current
    exitPromptBrowsing()
    const pending = promptHistoryDirectory ? (pendingRecallRef.current.get(promptHistoryDirectory) ?? []) : []
    const cached = promptHistoryDirectory ? recallCacheRef.current.get(promptHistoryDirectory) : undefined
    const initial = cached ?? pending.map((item) => item.entry)
    projectRecallRef.current = initial
    setProjectRecall(initial)
    if (!promptHistoryDirectory) return
    const directory = promptHistoryDirectory
    let cancelled = false
    void listPromptHistory(directory).then((result) => {
      if (cancelled || generation !== historyLoadGenerationRef.current) return
      const pendingNow = pendingRecallRef.current.get(directory) ?? []
      const applied = applyPromptHistoryLoad({
        generation,
        currentGeneration: historyLoadGenerationRef.current,
        ok: result.ok,
        server: result.ok ? result.entries : [],
        pending: unseenPendingEntries(pendingNow, loadStartedAt),
        previous: projectRecallRef.current,
      })
      if (!result.ok) return
      pendingRecallRef.current.set(directory, retainUnseenPending(pendingNow, loadStartedAt, applied.pending))
      recallCacheRef.current.set(directory, applied.history)
      projectRecallRef.current = applied.history
      setProjectRecall(applied.history)
    })
    return () => {
      cancelled = true
    }
  }, [exitPromptBrowsing, promptHistoryDirectory])

  const shouldKeepMissingSelectedDraftDirectory = React.useMemo(() => {
    const pendingDirectory = normalizePath(newSessionDraft?.bootstrapPendingDirectory ?? null)
    return Boolean(
      newSessionDraft?.preserveDirectoryOverride ||
        newSessionDraft?.pendingWorktreeRequestId ||
        (pendingDirectory && pendingDirectory === selectedDraftDirectory),
    )
  }, [
    newSessionDraft?.bootstrapPendingDirectory,
    newSessionDraft?.pendingWorktreeRequestId,
    newSessionDraft?.preserveDirectoryOverride,
    selectedDraftDirectory,
  ])

  const worktreeListingReadyPaths = useSessionUIStore((state) => state.worktreeListingReadyPaths)
  const draftTargetStatus = draftTargetState({
    draftOpen: newSessionDraftOpen,
    currentSessionId,
    selectedDirectory: selectedDraftDirectory,
    projectRoot: selectedDraftProjectPath,
    listed:
      projectRootBranchOption?.value === selectedDraftDirectory ||
      worktreeBranchOptions.some((option) => option.value === selectedDraftDirectory),
    keepUnlisted: shouldKeepMissingSelectedDraftDirectory,
    discoveringBranches: isDiscoveringDraftBranches,
    worktreeListingReady: selectedDraftProjectPath ? worktreeListingReadyPaths.has(selectedDraftProjectPath) : false,
    lost: Boolean(
      selectedDraftDirectory && normalizePath(newSessionDraft?.lostTargetDirectory ?? null) === selectedDraftDirectory,
    ),
  })
  // Confirmed loss is recorded on the draft, so a later failed or stale listing cannot make the target sendable
  // again; only choosing a target clears it.
  React.useEffect(() => {
    if (draftTargetStatus === "missing" && selectedDraftDirectory) {
      useSessionUIStore.getState().markDraftTargetLost(selectedDraftDirectory)
    }
  }, [draftTargetStatus, selectedDraftDirectory])
  // The lost entry gets its own value, so picking the same worktree again (once it is listed) is a change.
  const draftSelectValueForLost =
    draftTargetStatus === "missing" && selectedDraftDirectory ? `${LOST_DRAFT_TARGET_PREFIX}${selectedDraftDirectory}` : null
  const draftTargetBlockedReason =
    draftTargetStatus === "missing" && selectedDraftDirectory
      ? t("chat.chatInput.sendNeedsTarget", { name: formatDirectoryName(selectedDraftDirectory) })
      : null
  draftTargetBlockedReasonRef.current = draftTargetBlockedReason
  const sendBlockedReason = draftSendBlockedReason ?? draftTargetBlockedReason
  const canSendComposer = canSend && !draftTargetBlockedReason

  const draftBranchItems = React.useMemo(() => {
    const baseItems: Array<{ value: string; label: string }> = []
    if (projectRootBranchOption) {
      baseItems.push(projectRootBranchOption)
    }
    baseItems.push(...worktreeBranchOptions)

    if (!selectedDraftDirectory) {
      return baseItems
    }
    if (baseItems.some((option) => option.value === selectedDraftDirectory)) {
      return baseItems
    }
    // The chosen target stays in the list while it is unlisted, so the person can see where the prompt would go.
    const name = formatDirectoryName(selectedDraftDirectory)
    const label =
      draftTargetStatus === "missing" ? t("chat.chatInput.target.notFound", { name }) : name
    return [...baseItems, { value: selectedDraftDirectory, label }]
  }, [draftTargetStatus, projectRootBranchOption, selectedDraftDirectory, t, worktreeBranchOptions])

  const selectedDraftBranchLabel = React.useMemo(() => {
    const selectedValue = selectedDraftDirectory ?? draftBranchItems[0]?.value ?? null
    if (!selectedValue) {
      return null
    }
    if (draftTargetStatus === "missing") {
      // Also when a stale listing still shows it: the draft recorded it as gone.
      return t("chat.chatInput.target.notFound", { name: formatDirectoryName(selectedValue) })
    }
    return draftBranchItems.find((item) => item.value === selectedValue)?.label ?? formatDirectoryName(selectedValue)
  }, [draftBranchItems, draftTargetStatus, selectedDraftDirectory, t])

  const chatSurfaceMode = useChatSurfaceMode()
  const isMiniChatSurface = chatSurfaceMode === "mini-chat"

  const hasPendingChanges = React.useMemo(() => {
    if (isMiniChatSurface) {
      return false
    }
    if (isGitRepo !== true || !currentGitStatus || currentGitStatus.isClean) {
      return false
    }
    return extractGitChangedFiles(currentGitStatus.files, currentGitStatus.diffStats, currentDirectory).length > 0
  }, [currentDirectory, currentGitStatus, isGitRepo, isMiniChatSurface])

  const selectedDraftBranchIsKnown = React.useMemo(() => {
    if (!selectedDraftDirectory) {
      return true
    }
    if (projectRootBranchOption?.value === selectedDraftDirectory) {
      return true
    }
    return worktreeBranchOptions.some((option) => option.value === selectedDraftDirectory)
  }, [projectRootBranchOption?.value, selectedDraftDirectory, worktreeBranchOptions])

  React.useEffect(() => {
    if (!newSessionDraft?.open || !newSessionDraft?.preserveDirectoryOverride) {
      return
    }
    if (!selectedDraftDirectory || !selectedDraftBranchIsKnown) {
      return
    }
    useSessionUIStore.getState().setDraftPreserveDirectoryOverride(false)
  }, [
    newSessionDraft?.open,
    newSessionDraft?.preserveDirectoryOverride,
    selectedDraftBranchIsKnown,
    selectedDraftDirectory,
  ])

  const shouldShowDraftBranchSelector = React.useMemo(() => {
    // A chosen worktree stays visible while branches load or after it is gone, so it can be seen and replaced (C UX-03).
    if (draftTargetStatus !== "ok") {
      return true
    }
    if (selectedDraftProjectIsGitRepo !== true) {
      return false
    }
    if (isDiscoveringDraftBranches) {
      return false
    }
    if (projectRootBranchOption) {
      return true
    }
    return worktreeBranchOptions.length > 0
  }, [
    draftTargetStatus,
    isDiscoveringDraftBranches,
    projectRootBranchOption,
    selectedDraftProjectIsGitRepo,
    worktreeBranchOptions.length,
  ])

  const handleDraftProjectChange = React.useCallback(
    (projectId: string) => {
      const draft = useSessionUIStore.getState().newSessionDraft
      if (draft?.pendingWorktreeRequestId || draft?.bootstrapPendingDirectory || draft?.preserveDirectoryOverride) {
        return
      }
      const project = projects.find((entry) => entry.id === projectId)
      if (!project) {
        return
      }
      if (activeProjectId !== projectId) {
        setActiveProjectIdOnly(projectId)
      }
      setNewSessionDraftTarget(
        {
          projectId,
          directoryOverride: project.path,
        },
        { force: true },
      )
    },
    [activeProjectId, projects, setActiveProjectIdOnly, setNewSessionDraftTarget],
  )

  const handleDraftDirectoryChange = React.useCallback(
    (directory: string) => {
      if (directory.startsWith(LOST_DRAFT_TARGET_PREFIX)) {
        return
      }
      const draft = useSessionUIStore.getState().newSessionDraft
      if (draft?.pendingWorktreeRequestId || draft?.bootstrapPendingDirectory || draft?.preserveDirectoryOverride) {
        return
      }
      if (!selectedDraftProject) {
        return
      }
      setNewSessionDraftTarget(
        {
          projectId: selectedDraftProject.id,
          directoryOverride: directory,
        },
        { force: true },
      )
    },
    [selectedDraftProject, setNewSessionDraftTarget],
  )

  const renderProjectLabelWithIcon = React.useCallback(
    (project: {
      id: string
      path: string
      label?: string
      icon?: string | null
      color?: string | null
      iconImage?: { mime: string; updatedAt: number; source: "custom" | "auto" } | null
      iconBackground?: string | null
    }) => {
      const imageUrl = getProjectIconImageUrl(
        { id: project.id, iconImage: project.iconImage ?? null },
        {
          themeVariant: currentTheme.metadata.variant,
          iconColor: currentTheme.colors.surface.foreground,
        },
      )
      const projectIconName = project.icon ? PROJECT_ICON_MAP[project.icon] : null
      const iconColor = getProjectIconColor(project.color)
      // The home ("~") project is an ordinary registered project whose path is
      // the home dir; label it "Home (~)" with a house icon so it stops looking
      // like a normal project named after the home folder (e.g. "alvinhu").
      const normalizedHome = normalizePath(homeDirectory)
      const isHomeProject =
        Boolean(normalizedHome) && normalizePath(project.path) === normalizedHome && !project.label?.trim()

      return (
        <span className="inline-flex min-w-0 items-center gap-1.5">
          {imageUrl ? (
            <span
              className="inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center overflow-hidden rounded-[3px]"
              style={project.iconBackground ? { backgroundColor: project.iconBackground } : undefined}
            >
              <img src={imageUrl} alt="" className="h-full w-full object-contain" draggable={false} />
            </span>
          ) : projectIconName ? (
            <Icon
              name={projectIconName}
              className="h-3.5 w-3.5 shrink-0"
              style={iconColor ? { color: iconColor } : undefined}
            />
          ) : (
            <Icon
              name={isHomeProject ? "home" : "folder"}
              className="h-3.5 w-3.5 shrink-0 text-muted-foreground"
              style={iconColor ? { color: iconColor } : undefined}
            />
          )}
          <span className="truncate">
            {isHomeProject ? `${t("sessions.sidebar.project.home")} (~)` : getProjectDisplayLabel(project)}
          </span>
        </span>
      )
    },
    [currentTheme.colors.surface.foreground, currentTheme.metadata.variant, homeDirectory, t],
  )

  // Search text for the project switcher — match on the visible label (incl. the
  // "Home (~)" alias) and the path so typing a folder name finds it too.
  const getProjectSearchText = React.useCallback(
    (project: { label?: string; path: string }) => {
      const normalizedHome = normalizePath(homeDirectory)
      const isHomeProject =
        Boolean(normalizedHome) && normalizePath(project.path) === normalizedHome && !project.label?.trim()
      const label = isHomeProject ? `${t("sessions.sidebar.project.home")} (~)` : getProjectDisplayLabel(project)
      return `${label} ${project.path}`
    },
    [homeDirectory, t],
  )

  const handleAddProject = React.useCallback(() => {
    void openProjectFolder({ t })
  }, [t])

  // A target missing from the options is no longer re-pointed at the project root here (C UX-03): the draft keeps
  // the target the person chose, shows it, and Send waits for an explicit choice once the target is confirmed gone.

  const footerPaddingClass = isMobile ? "px-1.5 py-1.5" : "px-2.5 py-1.5"
  const buttonSizeClass = isMobile ? "h-8 w-8" : "h-7 w-7"
  const sendIconSizeClass = "h-4 w-4"
  const stopIconSizeClass = isMobile ? "h-6 w-6" : "h-5 w-5"
  const iconSizeClass = isMobile ? "h-[18px] w-[18px]" : "h-[18px] w-[18px]"

  const iconButtonBaseClass =
    "flex cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors outline-none hover:bg-interactive-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-[var(--interactive-focus-ring)] flex-shrink-0 disabled:cursor-not-allowed"
  const footerIconButtonClass = cn(iconButtonBaseClass, buttonSizeClass)
  const permissionScopeSessionId = currentSessionId ?? currentManagementSessionId
  const permissionAutoAcceptEnabled = usePermissionStore((state) =>
    permissionScopeSessionId
      ? state.isSessionAutoAccepting(permissionScopeSessionId)
      : state.defaultAutoAccept,
  )

  const handlePermissionAutoAcceptToggle = React.useCallback(() => {
    // With no session yet the toggle becomes the default for the session the
    // next prompt creates; once a session exists it applies to that session.
    const nextEnabled = !permissionAutoAcceptEnabled
    setSessionAutoAccept(permissionScopeSessionId, nextEnabled).catch(() => {
      toast.error(t("chat.chatInput.toast.togglePermissionAutoAcceptFailed"))
    })
  }, [permissionAutoAcceptEnabled, permissionScopeSessionId, setSessionAutoAccept, t])

  React.useEffect(() => {
    const pendingAbortBanner = Boolean(abortPromptSessionId) && abortPromptSessionId === currentSessionId
    if (!prevWasAbortedRef.current && pendingAbortBanner && !showAbortStatus) {
      startAbortIndicator()
      if (currentSessionId) {
        acknowledgeSessionAbort(currentSessionId)
      }
    }
    prevWasAbortedRef.current = pendingAbortBanner
  }, [abortPromptSessionId, acknowledgeSessionAbort, currentSessionId, showAbortStatus, startAbortIndicator])

  React.useEffect(() => {
    return () => {
      if (abortTimeoutRef.current) {
        clearTimeout(abortTimeoutRef.current)
        abortTimeoutRef.current = null
      }
    }
  }, [])

  // The draft home places the composer mid-page, where bottom toasts cannot cover it.
  useComposerToastClearance(
    composerFormRef,
    !isMobile && !isMiniChatSurface && !isDesktopExpanded && !newSessionDraftOpen,
  )

  const safeLinkedIssueUrl = linkedIssue ? getSafeExternalUrl(linkedIssue.url) : null
  const safeLinkedPrUrl = linkedPr ? getSafeExternalUrl(linkedPr.url) : null

  return (
    <>
      <form
        ref={composerFormRef}
        onSubmit={(e) => {
          e.preventDefault()
          handlePrimaryAction()
        }}
        className={cn(
          "relative w-full pt-0 pb-4",
          isDesktopExpanded && "flex h-full min-h-0 flex-col pt-4",
          isMobile && "bottom-safe-area",
        )}
        style={isMobile && inputBarOffset > 0 ? { marginBottom: `${inputBarOffset}px` } : undefined}
      >
        {workSendDisabled ? (
          <div className="chat-input-column mb-3 rounded-md border border-status-warning/40 bg-status-warning/10 px-3 py-2 text-center typography-meta text-status-warning">
            {WORK_SESSION_SEND_DISABLED}
          </div>
        ) : null}
        {sendBlockedReason ? (
          <p
            id="composer-send-blocked-reason"
            data-send-blocked-reason
            className="chat-input-column mb-2 text-right typography-meta text-muted-foreground"
          >
            {sendBlockedReason}
          </p>
        ) : null}
        {newSessionDraftOpen && !isDesktopExpanded && !isMobile && !isMiniChatSurface ? (
          // Left-aligned header row: the question on the left, project knowledge on the right.
          <div data-draft-header className="chat-input-column mb-4 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
            <h1 className="min-w-0 text-balance text-xl font-medium tracking-tight text-foreground">
              {/* The project is named by the picker right above the composer, so the title stays short. */}
              {t("sessions.sidebar.header.actions.newSession")}
            </h1>
            {!projectKnowledge.isLoading && (
              <div className="flex shrink-0 items-center gap-2">
                {projectKnowledge.exists ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 typography-micro text-emerald-600 dark:text-emerald-400">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                    {t("chat.projectKnowledge.loaded", { file: projectKnowledgeFileLabel(projectKnowledge) })}
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() =>
                      useInputStore.getState().requestPresetSubmit(t("chat.projectKnowledge.createPrompt"))
                    }
                    className="inline-flex items-center gap-1.5 rounded-full border border-border/60 px-2.5 py-1 typography-micro text-muted-foreground transition-colors hover:border-border hover:text-foreground"
                  >
                    <Icon name="file-add" className="h-3 w-3" />
                    {t("chat.projectKnowledge.create")}
                  </button>
                )}
              </div>
            )}
          </div>
        ) : null}
        <div
          className={cn(
            "chat-input-column relative overflow-visible",
            isDesktopExpanded && "flex flex-1 min-h-0 flex-col",
          )}
        >
          <AttachedFilesList onShowPopup={handleShowAttachmentPreview} />
          <QueuedMessageChips onEditMessage={handleQueuedMessageEdit} onSendMessage={handleQueuedMessageSend} />
          {hasDrafts && (
            <div className="flex flex-wrap items-center gap-2 pb-2">
              {reviewCount > 0 ? (
                <div
                  className="inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1"
                  style={{
                    backgroundColor: currentTheme?.colors?.surface?.elevated,
                    borderColor: currentTheme?.colors?.interactive?.border,
                  }}
                >
                  <span className="typography-micro font-medium text-muted-foreground">
                    {t("chat.chatInput.reviewComments")}
                  </span>
                  <span
                    className="typography-micro font-semibold"
                    style={{ color: currentTheme?.colors?.status?.info }}
                  >
                    {reviewCount}
                  </span>
                </div>
              ) : null}
              {previewConsoleCount > 0 ? (
                <div
                  className="inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1"
                  style={{
                    backgroundColor: currentTheme?.colors?.surface?.elevated,
                    borderColor: currentTheme?.colors?.interactive?.border,
                  }}
                >
                  <span className="typography-micro font-medium text-muted-foreground">
                    {t("chat.chatInput.devServerLogs")}
                  </span>
                  <span
                    className="typography-micro font-semibold"
                    style={{ color: currentTheme?.colors?.status?.info }}
                  >
                    {previewConsoleCount}
                  </span>
                  <button
                    type="button"
                    className="ml-1 inline-flex h-4 w-4 items-center justify-center rounded-full text-muted-foreground hover:bg-interactive-hover hover:text-foreground"
                    onClick={() => removePreviewDrafts("preview-console")}
                    aria-label={t("chat.chatInput.devServerLogsRemove")}
                    title={t("chat.chatInput.devServerLogsRemove")}
                  >
                    <Icon name="close" className="h-3 w-3" />
                  </button>
                </div>
              ) : null}
              {previewAnnotationCount > 0 ? (
                <div
                  className="inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1"
                  style={{
                    backgroundColor: currentTheme?.colors?.surface?.elevated,
                    borderColor: currentTheme?.colors?.interactive?.border,
                  }}
                >
                  <span className="typography-micro font-medium text-muted-foreground">
                    {t("chat.chatInput.previewAnnotations")}
                  </span>
                  <span
                    className="typography-micro font-semibold"
                    style={{ color: currentTheme?.colors?.status?.info }}
                  >
                    {previewAnnotationCount}
                  </span>
                  <button
                    type="button"
                    className="ml-1 inline-flex h-4 w-4 items-center justify-center rounded-full text-muted-foreground hover:bg-interactive-hover hover:text-foreground"
                    onClick={() => removePreviewDrafts("preview-annotation")}
                    aria-label={t("chat.chatInput.previewContextRemove")}
                    title={t("chat.chatInput.previewContextRemove")}
                  >
                    <Icon name="close" className="h-3 w-3" />
                  </button>
                </div>
              ) : null}
            </div>
          )}

          {/* Linked Issue row */}
          {linkedIssue && (
            <div className="pb-2 w-full px-1">
              <div className="flex w-full items-center gap-1.5 typography-ui-label h-5 px-1">
                <button
                  type="button"
                  onClick={() => setIssuePickerOpen(true)}
                  className="flex min-w-0 flex-1 items-center gap-1.5 text-left hover:opacity-80 transition-opacity"
                >
                  {linkedIssue.author?.avatarUrl && (
                    <img
                      src={linkedIssue.author.avatarUrl}
                      alt={linkedIssue.author.login}
                      className="h-5 w-5 rounded-full flex-shrink-0"
                    />
                  )}
                  <span className="text-muted-foreground flex-shrink-0">
                    #{linkedIssue.number}
                    {linkedIssue.author && (
                      <span className="ml-1">
                        {t("chat.chatInput.linked.byAuthor", { author: linkedIssue.author.login })}
                      </span>
                    )}
                  </span>
                  <span className="text-foreground truncate">{linkedIssue.title}</span>
                </button>
                <span className="flex items-center gap-0.5 flex-shrink-0">
                  {safeLinkedIssueUrl ? (
                    <button
                      type="button"
                      onClick={() => void openExternalUrl(safeLinkedIssueUrl)}
                      className="flex items-center justify-center h-6 w-6 hover:bg-[var(--interactive-hover)] rounded-full transition-colors"
                      aria-label={t("chat.chatInput.linked.issue.openInBrowserAria")}
                    >
                      <Icon name="external-link" className="h-4 w-4 text-muted-foreground" />
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => {
                      setLinkedIssue(null)
                    }}
                    className="flex items-center justify-center h-6 w-6 hover:bg-[var(--interactive-hover)] rounded-full transition-colors"
                    aria-label={t("chat.chatInput.linked.issue.removeAria")}
                    title={t("chat.chatInput.linked.issue.removeAria")}
                  >
                    <Icon name="close" className="h-4 w-4 text-muted-foreground" />
                  </button>
                </span>
              </div>
            </div>
          )}
          {linkedPr && (
            <div className="pb-2 w-full px-1">
              <div className="flex w-full items-center gap-1.5 typography-ui-label h-5 px-1">
                <button
                  type="button"
                  onClick={() => setPrPickerOpen(true)}
                  className="flex min-w-0 flex-1 items-center gap-1.5 text-left hover:opacity-80 transition-opacity"
                >
                  {linkedPr.author?.avatarUrl && (
                    <img
                      src={linkedPr.author.avatarUrl}
                      alt={linkedPr.author.login}
                      className="h-5 w-5 rounded-full flex-shrink-0"
                    />
                  )}
                  <span className="text-muted-foreground flex-shrink-0">
                    {t("chat.chatInput.linked.pr.number", { number: linkedPr.number })}
                    {linkedPr.author && (
                      <span className="ml-1">
                        {t("chat.chatInput.linked.byAuthor", { author: linkedPr.author.login })}
                      </span>
                    )}
                  </span>
                  <span className="text-foreground truncate">{linkedPr.title}</span>
                  <span className="text-muted-foreground flex-shrink-0 typography-meta">
                    {linkedPr.head} → {linkedPr.base}
                  </span>
                </button>
                <span className="flex items-center gap-0.5 flex-shrink-0">
                  {safeLinkedPrUrl ? (
                    <button
                      type="button"
                      onClick={() => void openExternalUrl(safeLinkedPrUrl)}
                      className="flex items-center justify-center h-6 w-6 hover:bg-[var(--interactive-hover)] rounded-full transition-colors"
                      aria-label={t("chat.chatInput.linked.pr.openInBrowserAria")}
                    >
                      <Icon name="external-link" className="h-4 w-4 text-muted-foreground" />
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => {
                      setLinkedPr(null)
                    }}
                    className="flex items-center justify-center h-6 w-6 hover:bg-[var(--interactive-hover)] rounded-full transition-colors"
                    aria-label={t("chat.chatInput.linked.pr.removeAria")}
                    title={t("chat.chatInput.linked.pr.removeAria")}
                  >
                    <Icon name="close" className="h-4 w-4 text-muted-foreground" />
                  </button>
                </span>
              </div>
            </div>
          )}
          <RevertedMessageDock
            sessionId={currentSessionId}
            directory={currentSessionDirectoryForSync ?? currentDirectory}
          />
          <MemoStatusRow
            showAbortStatus={showAbortStatus}
            showAssistantStatus={false}
            showTodos
            leftAccessory={
              newSessionDraftOpen ? null : hasPendingChanges || showTurnNextSteps ? (
                <div className="flex flex-col gap-1">
                  {hasPendingChanges ? <PendingChangesBar /> : null}
                  {showTurnNextSteps ? <DoneNotCommittedNudge /> : null}
                </div>
              ) : null
            }
          />
          {showDraftTargetSelectors && selectedDraftProject ? (
            <div className="mb-1.5 flex min-w-0 items-center gap-1.5 px-0.5">
              {/* Searchable project switcher: a bordered chip that opens a popover with
                  a search box, the project list (folder/home icon + a check on the active
                  one) and a "+ Add project…" action. The worktree picker beside it stays
                  borderless/secondary so this reads as the primary "switch project" control. */}
              <ProjectSwitcher
                projects={projects}
                selectedProjectId={selectedDraftProject.id}
                renderLabel={renderProjectLabelWithIcon}
                getSearchText={getProjectSearchText}
                onSelect={handleDraftProjectChange}
                onAddProject={handleAddProject}
              />

              {shouldShowDraftBranchSelector ? (
                <Select
                  value={
                    draftSelectValueForLost ??
                    selectedDraftDirectory ??
                    draftBranchItems[0]?.value ??
                    normalizePath(selectedDraftProject.path) ??
                    ""
                  }
                  onValueChange={handleDraftDirectoryChange}
                >
                  <SelectTrigger
                    size="sm"
                    className="h-7 min-w-0 w-fit max-w-[48vw] sm:max-w-[20rem] border-transparent bg-transparent px-1.5 hover:bg-transparent data-[popup-open]:bg-transparent"
                  >
                    <SelectValue>{selectedDraftBranchLabel ?? t("chat.chatInput.branch")}</SelectValue>
                  </SelectTrigger>
                  <SelectContent fitContent>
                    {projectRootBranchOption ? (
                      <SelectGroup>
                        <SelectLabel>{t("chat.chatInput.projectRoot")}</SelectLabel>
                        <SelectItem
                          key={projectRootBranchOption.value}
                          value={projectRootBranchOption.value}
                          className="max-w-[24rem] truncate"
                        >
                          {projectRootBranchOption.label}
                        </SelectItem>
                      </SelectGroup>
                    ) : null}
                    {projectRootBranchOption ? <SelectSeparator /> : null}
                    <SelectGroup>
                      <div className="flex items-center justify-between px-2 py-1.5">
                        <span className="text-muted-foreground typography-meta">{t("chat.chatInput.worktrees")}</span>
                        <button
                          type="button"
                          className="text-muted-foreground typography-meta hover:text-foreground cursor-pointer"
                          onPointerDown={(e) => {
                            e.stopPropagation()
                          }}
                          onClick={(e) => {
                            e.preventDefault()
                            e.stopPropagation()
                            void createWorktreeDraft()
                          }}
                        >
                          {t("chat.chatInput.worktreeNew")}
                        </button>
                      </div>
                      {worktreeBranchOptions.map((option) => (
                        <SelectItem key={option.value} value={option.value} className="max-w-[24rem] truncate">
                          {option.pending ? "⏳ " : ""}
                          {option.label}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                    {selectedDraftDirectory && (!selectedDraftBranchIsKnown || draftSelectValueForLost) ? (
                      <SelectItem
                        value={draftSelectValueForLost ?? selectedDraftDirectory}
                        className="max-w-[24rem] truncate"
                      >
                        {selectedDraftBranchLabel}
                      </SelectItem>
                    ) : null}
                  </SelectContent>
                </Select>
              ) : null}
            </div>
          ) : null}
          <div
            className={cn(
              "flex flex-col relative overflow-visible",
              isDesktopExpanded && "flex-1 min-h-0",
              "border border-border/80",
              "focus-within:ring-1",
              inputMode === "shell" ? "focus-within:ring-[var(--status-info)]" : "focus-within:ring-primary/50",
              isDragging && "ring-2 ring-primary ring-offset-2",
            )}
            style={{
              borderRadius: chatInputRadius,
              backgroundColor: currentTheme?.colors?.surface?.elevated ?? "var(--surface-elevated)",
            }}
            ref={dropZoneRef}
            onDropCapture={handleDropCapture}
            onDragEnter={handleDragEnter}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            onDragEnd={handleDragEnd}
          >
            {isDragging && (
              <div className="absolute inset-0 z-50 flex items-center justify-center bg-background/90 rounded-xl">
                <div className="text-center">
                  <div className="inline-flex justify-center">
                    <button
                      type="button"
                      className={iconButtonBaseClass}
                      onClick={() => handlePickLocalFiles()}
                      title={t("chat.chatInput.actions.attachFiles")}
                      aria-label={t("chat.chatInput.actions.attachFiles")}
                    >
                      <Icon name="attachment-2" className={cn(iconSizeClass, "text-current")} />
                    </button>
                  </div>
                  <p className="mt-2 typography-ui-label text-muted-foreground">
                    {isInternalDrag ? t("chat.chatInput.drop.insertMention") : t("chat.chatInput.drop.attachFiles")}
                  </p>
                </div>
              </div>
            )}

            {showCommandAutocomplete && (
              <CommandAutocomplete
                ref={commandRef}
                searchQuery={commandQuery}
                onCommandSelect={handleCommandSelect}
                onClose={() => setShowCommandAutocomplete(false)}
                style={
                  isDesktopExpanded && autocompleteOverlayPosition
                    ? {
                        left: `${autocompleteOverlayPosition.left}px`,
                        top: `${autocompleteOverlayPosition.top}px`,
                        bottom: "auto",
                        width: `min(450px, calc(100% - ${autocompleteOverlayPosition.left + 8}px))`,
                        maxHeight: `${autocompleteOverlayPosition.maxHeight}px`,
                        transform: autocompleteOverlayPosition.place === "above" ? "translateY(-100%)" : undefined,
                      }
                    : undefined
                }
              />
            )}
            {}
            {showSkillAutocomplete && (
              <SkillAutocomplete
                ref={skillRef}
                searchQuery={skillQuery}
                onSkillSelect={handleSkillSelect}
                onClose={() => setShowSkillAutocomplete(false)}
                style={
                  isDesktopExpanded && autocompleteOverlayPosition
                    ? {
                        left: `${autocompleteOverlayPosition.left}px`,
                        top: `${autocompleteOverlayPosition.top}px`,
                        bottom: "auto",
                        width: `min(360px, calc(100% - ${autocompleteOverlayPosition.left + 8}px))`,
                        maxHeight: `${autocompleteOverlayPosition.maxHeight}px`,
                        transform: autocompleteOverlayPosition.place === "above" ? "translateY(-100%)" : undefined,
                      }
                    : undefined
                }
              />
            )}

            {showSnippetAutocomplete && (
              <SnippetAutocomplete
                ref={snippetRef}
                searchQuery={snippetQuery}
                onSnippetSelect={handleSnippetSelect}
                onClose={() => setShowSnippetAutocomplete(false)}
                style={
                  isDesktopExpanded && autocompleteOverlayPosition
                    ? {
                        left: `${autocompleteOverlayPosition.left}px`,
                        top: `${autocompleteOverlayPosition.top}px`,
                        bottom: "auto",
                        width: `min(450px, calc(100% - ${autocompleteOverlayPosition.left + 8}px))`,
                        maxHeight: `${autocompleteOverlayPosition.maxHeight}px`,
                        transform: autocompleteOverlayPosition.place === "above" ? "translateY(-100%)" : undefined,
                      }
                    : undefined
                }
              />
            )}

            {showFileMention && (
              <FileMentionAutocomplete
                ref={mentionRef}
                searchQuery={mentionQuery}
                onFileSelect={handleFileSelect}
                onAgentSelect={handleAgentSelect}
                onContextAttachment={handleContextAttachment}
                onClose={() => setShowFileMention(false)}
                style={
                  isDesktopExpanded && autocompleteOverlayPosition
                    ? {
                        left: `${autocompleteOverlayPosition.left}px`,
                        top: `${autocompleteOverlayPosition.top}px`,
                        bottom: "auto",
                        width: `min(520px, calc(100% - ${autocompleteOverlayPosition.left + 8}px))`,
                        maxHeight: `${autocompleteOverlayPosition.maxHeight}px`,
                        transform: autocompleteOverlayPosition.place === "above" ? "translateY(-100%)" : undefined,
                      }
                    : undefined
                }
              />
            )}
            <div className={cn("overflow-hidden", isDesktopExpanded && "flex flex-1 min-h-0 flex-col")}>
              <div className={cn("relative overflow-hidden", isDesktopExpanded && "flex flex-1 min-h-0 flex-col")}>
                {highlightedComposerContent && (
                  <div
                    aria-hidden
                    className={cn(
                      "pointer-events-none absolute inset-0 z-0 whitespace-pre-wrap break-words px-3 rounded-b-none",
                      isDesktopExpanded ? "h-full min-h-0 py-4" : isMobile ? "py-2.5" : "pt-4 pb-2",
                      inputMode === "shell" ? "font-mono" : "typography-markdown md:typography-ui-label",
                    )}
                    ref={composerHighlightRef}
                  >
                    {highlightedComposerContent.map((part, index) => (
                      <span key={`${index}-${part.text.length}`} className={part.className}>
                        {part.text}
                      </span>
                    ))}
                  </div>
                )}
                <Textarea
                  simple
                  ref={textareaRef}
                  data-chat-input="true"
                  aria-label={t("chat.chatInput.composerAria")}
                  value={message}
                  onChange={handleTextChange}
                  onKeyDown={handleKeyDown}
                  onPaste={handlePaste}
                  onDragEnter={handleDragEnter}
                  onDragOver={handleDragOver}
                  onDropCapture={handleDropCapture}
                  onDrop={handleDrop}
                  onDragEnd={handleDragEnd}
                  onKeyUp={updateAutocompleteOverlayPosition}
                  onClick={updateAutocompleteOverlayPosition}
                  onScroll={(event) => {
                    updateAutocompleteOverlayPosition()
                    const scrollTop = event.currentTarget.scrollTop
                    if (composerHighlightRef.current) {
                      composerHighlightRef.current.style.transform = `translateY(-${scrollTop}px)`
                    }
                  }}
                  onSelect={(e) => {
                    const ta = e.currentTarget
                    cursorPosRef.current = ta.selectionStart ?? 0
                    updateAutocompleteOverlayPosition()
                  }}
                  placeholder={
                    currentSessionId || newSessionDraftOpen
                      ? inputMode === "shell"
                        ? t("chat.chatInput.placeholder.shell")
                        : ""
                      : t("chat.chatInput.placeholder.selectSession")
                  }
                  disabled={!currentSessionId && !newSessionDraftOpen}
                  autoCorrect={isMobile ? "on" : "off"}
                  autoCapitalize={isMobile ? "sentences" : "off"}
                  spellCheck={isMobile || inputSpellcheckEnabled}
                  fillContainer={isDesktopExpanded}
                  outerClassName={cn(
                    "ring-0 bg-transparent shadow-none hover:bg-transparent focus-within:ring-0",
                    isDesktopExpanded && "flex-1 min-h-0",
                  )}
                  className={cn(
                    "min-h-[36px] resize-none border-0 px-3 rounded-b-none appearance-none hover:border-transparent bg-transparent relative z-10",
                    isDesktopExpanded ? "h-full min-h-0 py-4" : isMobile ? "py-2.5" : "py-2",
                    inputMode === "shell" && "font-mono",
                    highlightedComposerContent && "text-transparent caret-[var(--surface-foreground)]",
                  )}
                  style={{
                    flex: isDesktopExpanded ? "1 1 auto" : "none",
                    height: !isDesktopExpanded && textareaSize ? `${textareaSize.height}px` : undefined,
                    maxHeight: !isDesktopExpanded && textareaSize ? `${textareaSize.maxHeight}px` : undefined,
                    borderTopLeftRadius: chatInputRadius,
                    borderTopRightRadius: chatInputRadius,
                  }}
                  rows={1}
                />
              </div>
            </div>
            {/* Coder, QA and Suggest stay one click away, collapsed so the empty composer stays short. */}
            {!isMobile && inputMode !== "shell" && (currentSessionId || newSessionDraftOpen) ? (
              <ComposerAgentTeam compact={isNarrowComposer} />
            ) : null}
            <div
              className={cn(
                "bg-transparent flex-shrink-0",
                footerPaddingClass,
                isMobile ? "flex items-center gap-x-1.5" : cn("flex items-center justify-between", footerGapClass),
              )}
              style={{
                borderBottomLeftRadius: chatInputRadius,
                borderBottomRightRadius: chatInputRadius,
              }}
              data-chat-input-footer="true"
            >
              {isMobile ? (
                <>
                  <div className="flex w-full items-center justify-between gap-x-1.5">
                    <div className="flex items-center gap-x-1.5">
                      <ComposerAttachmentControls
                        footerIconButtonClass={footerIconButtonClass}
                        iconSizeClass={iconSizeClass}
                        fileInputRef={fileInputRef}
                        handleLocalFileSelect={handleLocalFileSelect}
                        handlePickLocalFiles={handlePickLocalFiles}
                        openIssuePicker={openIssuePicker}
                        openPrPicker={openPrPicker}
                        onOpenSettings={onOpenSettings}
                      />
                      <PermissionAutoAcceptButton
                        footerIconButtonClass={footerIconButtonClass}
                        iconSizeClass={iconSizeClass}
                        permissionAutoAcceptEnabled={permissionAutoAcceptEnabled}
                        handlePermissionAutoAcceptToggle={handlePermissionAutoAcceptToggle}
                      />
                    </div>
                    <div className="flex items-center min-w-0 gap-x-1 justify-end">
                      <div className="flex items-center gap-x-1 flex-shrink-0">
                        <ComposerActionButtons
                          isMobile={isMobile}
                          footerIconButtonClass={footerIconButtonClass}
                          sendIconSizeClass={sendIconSizeClass}
                          stopIconSizeClass={stopIconSizeClass}
                          canSend={canSendComposer}
                          blockedReason={sendBlockedReason}
                          canAbort={canAbort}
                          hasContent={!!hasContent}
                          currentSessionId={currentSessionId}
                          newSessionDraftOpen={newSessionDraftOpen}
                          onPrimaryAction={handlePrimaryAction}
                          onQueueMessage={handleQueueMessage}
                          onAbort={handleAbort}
                        />
                      </div>
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <div className={cn("flex items-center flex-shrink-0", footerGapClass)}>
                    <ComposerAttachmentControls
                      footerIconButtonClass={footerIconButtonClass}
                      iconSizeClass={iconSizeClass}
                      fileInputRef={fileInputRef}
                      handleLocalFileSelect={handleLocalFileSelect}
                      handlePickLocalFiles={handlePickLocalFiles}
                      openIssuePicker={openIssuePicker}
                      openPrPicker={openPrPicker}
                      onOpenSettings={onOpenSettings}
                    />
                    <FocusModeButton
                      footerIconButtonClass={footerIconButtonClass}
                      iconSizeClass={iconSizeClass}
                      isExpandedInput={isExpandedInput}
                      onToggle={handleToggleExpandedInput}
                    />
                    {/* How the agent runs: work mode, execution mode, sandbox and permission
                        auto-accept share one frame. */}
                    <div
                      role="group"
                      data-composer-run-group
                      className="ml-0.5 flex flex-shrink-0 items-center gap-0.5 rounded-lg border border-[var(--interactive-border)] p-px"
                    >
                      <WorkModeSelector iconSizeClass={iconSizeClass} />
                      {groupsRunSettings ? (
                        <ComposerRunSettings
                          iconSizeClass={iconSizeClass}
                          autoAccept={permissionAutoAcceptEnabled}
                          onToggleAutoAccept={handlePermissionAutoAcceptToggle}
                        />
                      ) : (
                        <>
                          <ExecutionModeSelector iconSizeClass={iconSizeClass} showLabel />
                          <SandboxToggle iconSizeClass={iconSizeClass} showLabel />
                          <PermissionAutoAcceptButton
                            footerIconButtonClass={footerIconButtonClass}
                            iconSizeClass={iconSizeClass}
                            permissionAutoAcceptEnabled={permissionAutoAcceptEnabled}
                            handlePermissionAutoAcceptToggle={handlePermissionAutoAcceptToggle}
                            withTooltip
                            showLabel
                          />
                        </>
                      )}
                    </div>
                  </div>
                  <div className={cn("flex items-center flex-1 justify-end", footerGapClass, "md:gap-x-3")}>
                    <MemoModelControls className={cn("flex-1 min-w-0 justify-end")} />
                    <ComposerActionButtons
                      isMobile={isMobile}
                      footerIconButtonClass={footerIconButtonClass}
                      sendIconSizeClass={sendIconSizeClass}
                      stopIconSizeClass={stopIconSizeClass}
                      canSend={canSendComposer}
                      blockedReason={sendBlockedReason}
                      canAbort={canAbort}
                      hasContent={!!hasContent}
                      currentSessionId={currentSessionId}
                      newSessionDraftOpen={newSessionDraftOpen}
                      onPrimaryAction={handlePrimaryAction}
                      onQueueMessage={handleQueueMessage}
                      onAbort={handleAbort}
                    />
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      </form>

      {/* Issue Picker Dialog */}
      <GitHubIssuePickerDialog
        open={issuePickerOpen}
        onOpenChange={setIssuePickerOpen}
        mode="select"
        onSelect={(issue) => {
          setLinkedIssue(issue)
          setLinkedPr(null)
        }}
      />
      <GitHubPrPickerDialog
        open={prPickerOpen}
        onOpenChange={setPrPickerOpen}
        onSelect={(pr) => {
          setLinkedPr(pr)
          setLinkedIssue(null)
        }}
      />
      <LazyToolOutputDialog
        popup={attachmentPreview}
        onOpenChange={handleAttachmentPreviewOpenChange}
        syntaxTheme={{}}
        isMobile={isMobile}
      />
    </>
  )
}

ChatInputComponent.displayName = "ChatInput"

function ComposerAgentTeam({ compact }: { compact: boolean }) {
  const { t } = useI18n()
  const [open, setOpen] = React.useState(false)
  const panelId = React.useId()
  return (
    <div className="flex-shrink-0 px-2.5 pt-1">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((current) => !current)}
        className="inline-flex min-h-7 items-center gap-1 rounded-md px-1.5 typography-micro text-muted-foreground hover:bg-interactive-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Icon name={open ? "arrow-down-s" : "arrow-right-s"} className="h-3.5 w-3.5" aria-hidden="true" />
        {t("chat.agentTeam.groupLabel")}
      </button>
      {open ? (
        <div id={panelId}>
          <AgentTeamRow compact={compact} />
        </div>
      ) : null}
    </div>
  )
}

export const ChatInput = React.memo(ChatInputComponent)
