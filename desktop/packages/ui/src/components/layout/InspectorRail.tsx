import React from "react"

import { Icon } from "@/components/icon/Icon"
import type { IconName } from "@/components/icon/icons"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { useSupervisionRow } from "@/hooks/useSupervisionRows"
import { useI18n } from "@/lib/i18n"
import { formatShortcutForDisplay, getEffectiveShortcutCombo } from "@/lib/shortcuts"
import { closeBesideChat, openBesideChat, type BesideChatView } from "@/lib/supervision/openBesideChat"
import { canOpenSessionWindow, openSessionWindow } from "@/lib/supervision/openSessionWindow"
import { cn } from "@/lib/utils"
import { useDirectoryStore } from "@/stores/useDirectoryStore"
import { useSupervisionStore } from "@/stores/useSupervisionStore"
import { useUIStore } from "@/stores/useUIStore"
import { useSessionUIStore } from "@/sync/session-ui-store"

type RailEntry = {
  view: BesideChatView
  icon: IconName
  labelKey:
    | "supervision.inspector.changes"
    | "splitPane.tab.files"
    | "splitPane.tab.git"
    | "splitPane.tab.plan"
    | "splitPane.tab.context"
    | "splitPane.tab.wiki"
    | "splitPane.tab.terminal"
    | "splitPane.tab.board"
  shortcutId?: string
}

const ENTRIES: RailEntry[] = [
  { view: "diff", icon: "git-commit", labelKey: "supervision.inspector.changes" },
  { view: "files", icon: "folder-3", labelKey: "splitPane.tab.files" },
  { view: "git", icon: "git-branch", labelKey: "splitPane.tab.git" },
  { view: "board", icon: "git-pull-request", labelKey: "splitPane.tab.board" },
  { view: "plan", icon: "list-check-2", labelKey: "splitPane.tab.plan" },
  { view: "context", icon: "layout-column", labelKey: "splitPane.tab.context" },
  { view: "wiki", icon: "book-open", labelKey: "splitPane.tab.wiki" },
]

const TERMINAL_ENTRY: RailEntry = {
  view: "terminal",
  icon: "terminal-box",
  labelKey: "splitPane.tab.terminal",
  shortcutId: "toggle_terminal",
}

/** Labeled or compact inspector navigation beside the chat. */
export const InspectorRail: React.FC = () => {
  const { t } = useI18n()
  const toggleRef = React.useRef<HTMLButtonElement>(null)
  const badgeDescriptionId = React.useId()
  const expanded = useSupervisionStore((s) => s.inspectorLabels)
  const setExpanded = useSupervisionStore((s) => s.setInspectorLabels)
  const collapsed = useSupervisionStore((s) => s.inspectorCollapsed)
  const setCollapsed = useSupervisionStore((s) => s.setInspectorCollapsed)
  const isMobile = useUIStore((state) => state.isMobile)
  const splitPaneEnabled = useUIStore((state) => state.splitPaneEnabled)
  const splitPaneRightTab = useUIStore((state) => state.splitPaneRightTab)
  const isBottomTerminalOpen = useUIStore((state) => state.isBottomTerminalOpen)
  const shortcutOverrides = useUIStore((state) => state.shortcutOverrides)
  const currentSessionId = useSessionUIStore((state) => state.currentSessionId)
  const directory = useDirectoryStore((state) => state.currentDirectory)
  const changedFiles = useSupervisionRow(currentSessionId)?.evidence?.files ?? 0

  if (isMobile) return null

  if (collapsed) {
    return (
      <nav
        aria-label={t("supervision.inspector.tools")}
        data-inspector-rail="true"
        data-inspector-collapsed="true"
        className="inspector-rail flex w-8 flex-shrink-0 flex-col items-center border-l border-border/40 bg-background p-1"
      >
        <button
          type="button"
          aria-expanded={false}
          aria-label={t("supervision.inspector.tools")}
          title={t("supervision.inspector.tools")}
          onClick={() => setCollapsed(false)}
          className="flex min-h-10 w-full items-center justify-center rounded-md text-muted-foreground hover:bg-interactive-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Icon name="arrow-left-s" className="h-4 w-4" aria-hidden="true" />
        </button>
      </nav>
    )
  }

  const isActive = (view: BesideChatView): boolean =>
    view === "terminal" ? isBottomTerminalOpen : splitPaneEnabled && splitPaneRightTab === view

  const handleClick = (view: BesideChatView) => {
    if (isActive(view)) {
      closeBesideChat(view)
      return
    }
    openBesideChat(view)
  }

  const renderEntry = (entry: RailEntry) => {
    const active = isActive(entry.view)
    const label = t(entry.labelKey)
    const shortcut = entry.shortcutId
      ? formatShortcutForDisplay(getEffectiveShortcutCombo(entry.shortcutId, shortcutOverrides))
      : null
    const badge = entry.view === "diff" && changedFiles > 0 ? changedFiles : null
    const badgeDescription =
      badge === null
        ? null
        : badge === 1
          ? t("diffView.summary.changedFilesSingle", { count: badge })
          : t("diffView.summary.changedFilesPlural", { count: badge })
    return (
      <Tooltip key={entry.view}>
        <TooltipTrigger asChild>
          <button
            type="button"
            onClick={() => handleClick(entry.view)}
            aria-label={label}
            aria-describedby={badgeDescription ? badgeDescriptionId : undefined}
            aria-pressed={active}
            className={cn(
              "relative inline-flex min-h-8 w-full items-center gap-2 rounded-md px-2 py-1 transition-colors",
              expanded ? "justify-start" : "justify-center",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--interactive-focus-ring)]",
              active
                ? "bg-[var(--interactive-hover)] text-foreground"
                : "text-muted-foreground hover:bg-[var(--interactive-hover)]/50 hover:text-foreground",
            )}
          >
            <span className="relative inline-flex h-4 w-4 shrink-0">
              <Icon name={entry.icon} className="h-4 w-4" aria-hidden="true" />
              {badge !== null ? (
                <span
                  aria-hidden="true"
                  className="absolute -right-2 -top-2 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 typography-micro font-medium leading-none text-primary-foreground"
                >
                  {badge > 99 ? "99+" : badge}
                </span>
              ) : null}
            </span>
            {expanded ? (
              <span className="min-w-0 text-left typography-meta [overflow-wrap:anywhere]">{label}</span>
            ) : null}
            {badgeDescription ? (
              <span id={badgeDescriptionId} hidden>
                {badgeDescription}
              </span>
            ) : null}
          </button>
        </TooltipTrigger>
        <TooltipContent side="left">
          <span>{label}</span>
          {badgeDescription ? <span className="ml-2 text-muted-foreground">{badgeDescription}</span> : null}
          {shortcut ? <span className="ml-2 text-muted-foreground">{shortcut}</span> : null}
        </TooltipContent>
      </Tooltip>
    )
  }

  return (
    <nav
      aria-label={t("supervision.inspector.tools")}
      data-expanded={expanded}
      onKeyDown={(event) => {
        // The rail menu renders in a portal, but its events still bubble here: its Escape only closes the menu.
        if (event.key === "Escape" && expanded && event.currentTarget.contains(event.target as Node)) {
          event.preventDefault()
          event.stopPropagation()
          setExpanded(false)
          toggleRef.current?.focus()
        }
      }}
      className="inspector-rail flex flex-shrink-0 flex-col items-center gap-1 overflow-y-auto border-l border-border/40 bg-background p-1"
      data-inspector-rail="true"
    >
      {/* One control for the rail itself: two chevrons pointing opposite ways read as one broken toggle. */}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            ref={toggleRef}
            type="button"
            aria-label={t("supervision.inspector.tools")}
            title={t("supervision.inspector.tools")}
            className={cn(
              "flex min-h-8 w-full items-center gap-2 rounded-md px-2 py-1 text-muted-foreground hover:bg-interactive-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              expanded ? "justify-start" : "justify-center",
            )}
          >
            <Icon name="more" className="h-4 w-4 shrink-0" aria-hidden="true" />
            {expanded ? (
              <span className="min-w-0 text-left typography-meta">{t("supervision.inspector.tools")}</span>
            ) : null}
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem data-inspector-labels onSelect={() => setExpanded(!expanded)}>
            {t(expanded ? "supervision.inspector.hideLabels" : "supervision.inspector.showLabels")}
          </DropdownMenuItem>
          <DropdownMenuItem data-inspector-hide onSelect={() => setCollapsed(true)}>
            {t("supervision.inspector.hide")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {ENTRIES.map(renderEntry)}
      <div className="my-1 h-px w-5 bg-border/60" aria-hidden="true" />
      {renderEntry(TERMINAL_ENTRY)}
      {currentSessionId && canOpenSessionWindow() ? (
        <button
          type="button"
          aria-label={t("supervision.navigation.openInWindow")}
          title={t("supervision.navigation.openInWindow")}
          onClick={() =>
            void openSessionWindow(
              { sessionId: currentSessionId, directory: directory || null },
              t("supervision.navigation.openInWindowFailed"),
            )
          }
          className="mt-auto inline-flex min-h-8 w-full items-center justify-center rounded-md text-muted-foreground hover:bg-interactive-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          data-open-session-window
        >
          <Icon name="window" className="h-4 w-4" aria-hidden="true" />
        </button>
      ) : null}
    </nav>
  )
}
