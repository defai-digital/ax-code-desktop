import React from "react"

import { Icon } from "@/components/icon/Icon"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { useSupervisionRows } from "@/hooks/useSupervisionRows"
import { useI18n } from "@/lib/i18n"
import { openSupervisedSession } from "@/lib/supervision/openSession"
import { SUPERVISION_PRESENTATION } from "@/lib/supervision/presentation"
import { isSessionTabActive, neighbourTab, resolveSessionTabs, type SessionTab } from "@/lib/supervision/sessionTabs"
import { cn } from "@/lib/utils"
import { useSupervisionStore } from "@/stores/useSupervisionStore"
import { useSessionUIStore } from "@/sync/session-ui-store"

import { StatusMark } from "./StatusMark"

const openTab = ({ row }: SessionTab) =>
  openSupervisedSession({ sessionId: row.sessionId, projectId: row.projectId, directory: row.directory })

/**
 * The sessions the user has open, from any project, in the order they were opened. Hidden below two tabs: one tab
 * would only repeat the title bar. Closing a tab edits this strip and never touches the session.
 */
export function SessionTabs() {
  const { t } = useI18n()
  const rows = useSupervisionRows()
  const openTabIds = useSupervisionStore((state) => state.openTabIds)
  const board = useSupervisionStore((state) => state.missionControlOpen || state.compareRunGroupKey !== null)
  const currentSessionId = useSessionUIStore((state) => state.currentSessionId)
  const listRef = React.useRef<HTMLUListElement>(null)
  const tabs = React.useMemo(() => resolveSessionTabs(openTabIds, rows), [openTabIds, rows])
  const activeIndex = tabs.findIndex((tab) => isSessionTabActive(tab, currentSessionId))
  const activeId = tabs[activeIndex]?.row.sessionId
  const visible = tabs.length > 1

  React.useEffect(() => {
    if (!activeId || !visible) return
    const items = Array.from(listRef.current?.children ?? []) as HTMLElement[]
    items.find((item) => item.dataset.sessionTab === activeId)?.scrollIntoView?.({ block: "nearest", inline: "nearest" })
  }, [activeId, visible])

  if (!visible) return null

  const focusTab = (index: number) =>
    listRef.current?.querySelectorAll<HTMLButtonElement>("[data-session-tab-open]")[index]?.focus()

  const close = (index: number) => {
    const next = neighbourTab(tabs, index)
    // Leave the session first: a tab is reopened for whichever session is on screen.
    if (index === activeIndex && !board && next) openTab(next)
    useSupervisionStore.getState().closeTabs(tabs[index].ids)
  }

  const handleKeyDown = (event: React.KeyboardEvent, index: number) => {
    if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault()
      close(index)
      // The strip keeps its order, so the next tab now sits at this index.
      requestAnimationFrame(() => focusTab(Math.min(index, tabs.length - 2)))
      return
    }
    const rtl = getComputedStyle(event.currentTarget).direction === "rtl"
    const target =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? tabs.length - 1
          : event.key === (rtl ? "ArrowLeft" : "ArrowRight")
            ? (index + 1) % tabs.length
            : event.key === (rtl ? "ArrowRight" : "ArrowLeft")
              ? (index - 1 + tabs.length) % tabs.length
              : null
    if (target === null) return
    event.preventDefault()
    focusTab(target)
  }

  // One stop in the tab order; arrow keys move inside the strip.
  const entryIndex = activeIndex === -1 ? 0 : activeIndex

  return (
    <div data-session-tabs className="flex min-w-0 flex-1 items-center gap-0.5 border-l border-border/50 pl-1">
      <ul
        ref={listRef}
        aria-label={t("supervision.tabs.label")}
        className="scrollbar-none flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto"
      >
        {tabs.map((tab, index) => {
          const { row } = tab
          const active = index === activeIndex && !board
          const state = t(SUPERVISION_PRESENTATION[row.state].label)
          const description = [row.title, row.projectLabel, state].filter(Boolean).join(" · ")
          return (
            <li
              key={row.sessionId}
              data-session-tab={row.sessionId}
              className={cn(
                "group/tab flex h-8 min-w-24 max-w-52 flex-[1_1_9rem] items-center rounded-md",
                active
                  ? "bg-interactive-selection text-foreground"
                  : "text-muted-foreground hover:bg-interactive-hover hover:text-foreground",
              )}
              onAuxClick={(event) => {
                if (event.button !== 1) return
                event.preventDefault()
                close(index)
              }}
            >
              <button
                type="button"
                data-session-tab-open
                data-session-state={row.state}
                tabIndex={index === entryIndex ? 0 : -1}
                aria-current={active ? "page" : undefined}
                aria-label={description}
                aria-keyshortcuts="Delete"
                title={description}
                onClick={() => openTab(tab)}
                onKeyDown={(event) => handleKeyDown(event, index)}
                className="flex h-full min-w-0 flex-1 items-center gap-1.5 rounded-md pl-2 text-left typography-meta focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              >
                <StatusMark kind={SUPERVISION_PRESENTATION[row.state].mark} />
                <span className="min-w-0 truncate">{row.title}</span>
              </button>
              <button
                type="button"
                tabIndex={-1}
                aria-label={t("supervision.tabs.close", { title: row.title })}
                title={t("supervision.tabs.close", { title: row.title })}
                onClick={() => close(index)}
                className={cn(
                  "mr-1 shrink-0 rounded p-0.5 hover:bg-interactive-hover focus-visible:opacity-100 group-hover/tab:opacity-100",
                  active ? "opacity-100" : "opacity-0",
                )}
              >
                <Icon name="close" className="h-3 w-3" aria-hidden="true" />
              </button>
            </li>
          )
        })}
      </ul>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            data-session-tabs-menu
            aria-label={t("supervision.tabs.all", { count: tabs.length })}
            title={t("supervision.tabs.all", { count: tabs.length })}
            className="inline-flex h-8 shrink-0 items-center rounded-md px-1 text-muted-foreground hover:bg-interactive-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Icon name="arrow-down-s" className="h-4 w-4" aria-hidden="true" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-[240px] max-w-[360px]">
          {tabs.map((tab, index) => (
            <DropdownMenuItem
              key={tab.row.sessionId}
              aria-current={index === activeIndex && !board ? "page" : undefined}
              onSelect={() => openTab(tab)}
            >
              <StatusMark kind={SUPERVISION_PRESENTATION[tab.row.state].mark} />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate typography-meta text-foreground">{tab.row.title}</span>
                <span className="truncate typography-micro text-muted-foreground">
                  {[t(SUPERVISION_PRESENTATION[tab.row.state].label), tab.row.projectLabel].filter(Boolean).join(" · ")}
                </span>
              </span>
            </DropdownMenuItem>
          ))}
          {activeIndex !== -1 ? (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                data-close-other-tabs
                onSelect={() =>
                  useSupervisionStore
                    .getState()
                    .closeTabs(tabs.filter((_, index) => index !== activeIndex).flatMap((tab) => tab.ids))
                }
              >
                {t("supervision.tabs.closeOthers")}
              </DropdownMenuItem>
            </>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
