import React from "react"
import type { WikiMaintenanceStatus } from "@defai-digital/ax-code-sdk/v2"

import { Icon } from "@/components/icon/Icon"
import { Button } from "@/components/ui/button"
import { useEffectiveDirectory } from "@/hooks/useEffectiveDirectory"
import { useI18n, type I18nKey } from "@/lib/i18n"
import { canUseLocalElectronDesktopIPC, invokeDesktop } from "@/lib/desktop"
import { classifyWikiViewerResult, type WikiMaintenanceDisabledReason, type WikiViewerFailure } from "@/lib/wiki/api"
import {
  compareWikiPages,
  WIKI_FOLDER,
  wikiSourceFile,
  type WikiPage,
  type WikiPageChanges,
  type WikiPageFreshness,
} from "@/lib/wiki/pages"
import { isWikiMaintenanceActive } from "@/lib/wiki/snapshot"
import { useUIStore } from "@/stores/useUIStore"
import { useInputStore } from "@/sync/input-store"
import { useSessionUIStore } from "@/sync/session-ui-store"

import { useWikiGraph } from "./wiki/useWikiGraph"
import { useWikiRoot } from "./wiki/useWikiRoot"
import { WikiReader } from "./wiki/WikiReader"

const PHASE_KEY = {
  queued: "wiki.graph.phase.queued",
  running: "wiki.graph.phase.running",
} as const

function disabledReasonKey(reason: WikiMaintenanceDisabledReason): I18nKey {
  if (reason === "permissions") return "wiki.graph.maintenance.permissions"
  if (reason === "non_git") return "wiki.graph.maintenance.nonGit"
  // The runtime's unattached fallback (reason "disabled") means maintenance has not
  // started, not that the project cannot maintain a wiki.
  return "wiki.graph.maintenance.disabled"
}

/** One message per banner state; a failed phase uses its actionable hint instead of a label. */
function maintenanceBannerKey(status: WikiMaintenanceStatus): I18nKey | null {
  if (status.phase === "ready") return null
  if (status.phase === "disabled") {
    if (status.reason === "permissions") return disabledReasonKey("permissions")
    if (status.reason === "non_git") return disabledReasonKey("non_git")
    return disabledReasonKey("disabled")
  }
  if (status.phase === "failed") return "wiki.graph.maintenance.failed"
  return PHASE_KEY[status.phase]
}

function MaintenanceBanner({ status }: { status: WikiMaintenanceStatus | null }) {
  const { t } = useI18n()
  const key = status ? maintenanceBannerKey(status) : null
  if (!status || !key) return null
  const active = isWikiMaintenanceActive(status)
  return (
    <div className="flex items-center gap-2 border-b border-border/40 px-2 py-1 typography-micro text-muted-foreground">
      <span>{t(key)}</span>
      {active && status.total > 0 ? (
        <span>{t("wiki.graph.progress", { completed: status.completed, total: status.total })}</span>
      ) : null}
    </div>
  )
}

type ActionFailure =
  | { kind: "build" }
  | { kind: "refresh" }
  | { kind: "maintenance"; reason: WikiMaintenanceDisabledReason }
  | { kind: "viewer"; failure: WikiViewerFailure }

function viewerFailureKey(failure: WikiViewerFailure): I18nKey {
  if (failure === "runtime_unavailable") return "wiki.graph.viewerRuntimeUnavailable"
  if (failure === "wiki_missing") return "wiki.graph.viewerMissingWiki"
  if (failure === "export_incompatible") return "wiki.graph.viewerIncompatible"
  return "wiki.graph.viewerFailed"
}

function actionFailureKey(failure: ActionFailure): I18nKey {
  if (failure.kind === "build") return "wiki.graph.buildFailed"
  if (failure.kind === "refresh") return "wiki.graph.refreshFailed"
  if (failure.kind === "maintenance") return disabledReasonKey(failure.reason)
  return viewerFailureKey(failure.failure)
}

/** Reports what a refresh the person started here changed, once its pages have arrived. */
function useRefreshSummary({
  load,
  maintenance,
  settledRevision,
}: Pick<ReturnType<typeof useWikiGraph>, "load" | "maintenance" | "settledRevision">) {
  // `started` is the status the runtime answered the request with. It describes the time before the run, usually
  // "ready" at the old revision, so it must not settle the run.
  const [run, setRun] = React.useState<{ before: readonly WikiPage[]; started: WikiMaintenanceStatus } | null>(null)
  const [changes, setChanges] = React.useState<WikiPageChanges | null>(null)
  const pages = load?.status === "graph" ? load.graph.pages : undefined

  React.useEffect(() => {
    if (!run || !maintenance) return
    const { started } = run
    if (maintenance.phase === started.phase && maintenance.revision === started.revision) return
    if (maintenance.phase === "failed" || maintenance.phase === "disabled") {
      setRun(null)
      return
    }
    if (maintenance.phase !== "ready" || maintenance.revision === started.revision) return
    if (maintenance.revision !== settledRevision || !pages) return
    setChanges(compareWikiPages(run.before, pages))
    setRun(null)
  }, [run, maintenance, settledRevision, pages])

  return {
    changes,
    begin: () => {
      setChanges(null)
      setRun(null)
      return (started: WikiMaintenanceStatus) => setRun({ before: pages ?? [], started })
    },
  }
}

/**
 * Writes a draft about the page into the composer on screen; the person finishes and sends it. The page is named by
 * its path so the agent reads the file itself instead of a copy pasted into the prompt.
 */
function useAskAboutPage() {
  const { t } = useI18n()
  const composerOpen = useSessionUIStore((state) => Boolean(state.currentSessionId) || state.newSessionDraft.open)
  if (!composerOpen) return undefined
  return (page: WikiPage, freshness: WikiPageFreshness) => {
    const sessionId = useSessionUIStore.getState().currentSessionId ?? undefined
    const target = { title: page.title, path: `${WIKI_FOLDER}/${page.path}` }
    const text = t(freshness === "stale" ? "wiki.reader.askDraftStale" : "wiki.reader.askDraft", target)
    // Appended: whatever the person already typed stays.
    useInputStore.getState().setPendingInputText(text, "append", sessionId)
    const ui = useUIStore.getState()
    if (ui.isMobile) ui.setActiveMainTab("chat")
  }
}

const WikiGraphPanel: React.FC<{ directory: string }> = ({ directory }) => {
  const { t } = useI18n()
  const { load, maintenance, refreshing, settledRevision, requestRefresh } = useWikiGraph(directory)
  const root = useWikiRoot(directory)
  const summary = useRefreshSummary({ load, maintenance, settledRevision })
  const onAsk = useAskAboutPage()
  const [actionError, setActionError] = React.useState<ActionFailure | null>(null)
  const [opening, setOpening] = React.useState(false)
  const graph = load?.status === "graph" ? load.graph : null
  const openViewer = async () => {
    setOpening(true)
    setActionError(null)
    try {
      const result = classifyWikiViewerResult(await invokeDesktop("desktop_open_wiki_viewer", { directory }))
      if (!result.opened) setActionError({ kind: "viewer", failure: result.failure })
    } catch {
      setActionError({ kind: "viewer", failure: "failed" })
    } finally {
      setOpening(false)
    }
  }

  const runRefresh = async (source: "build" | "refresh") => {
    setActionError(null)
    const track = summary.begin()
    const outcome = await requestRefresh()
    if (outcome.status === "started") {
      track(outcome.maintenance)
      return
    }
    // A disabled runtime status is not a transport failure: say why nothing was queued.
    if (outcome.status === "disabled") setActionError({ kind: "maintenance", reason: outcome.reason })
    else setActionError({ kind: source })
  }

  if (load === null) {
    return (
      <div className="flex h-full items-center justify-center p-6" aria-busy="true">
        <p className="typography-ui-label text-muted-foreground">{t("wiki.graph.loading")}</p>
      </div>
    )
  }

  const busy = refreshing || isWikiMaintenanceActive(maintenance)

  if (!graph) {
    const message =
      load.status === "missing"
        ? t("wiki.graph.emptyBody")
        : load.status === "too_large"
          ? t("wiki.graph.tooLarge")
          : t("wiki.graph.error")
    return (
      <div className="flex h-full flex-col">
        <MaintenanceBanner status={maintenance} />
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
          {load.status === "missing" ? (
            <h2 className="typography-ui-label text-foreground">{t("wiki.graph.emptyTitle")}</h2>
          ) : null}
          <p className="max-w-sm typography-micro text-muted-foreground">{message}</p>
          {actionError ? (
            <p role="alert" className="typography-micro text-[var(--status-warning)]">
              {t(actionFailureKey(actionError))}
            </p>
          ) : null}
          <Button
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => void runRefresh(load.status === "missing" ? "build" : "refresh")}
          >
            {load.status === "missing" ? t("wiki.graph.build") : t("wiki.graph.refresh")}
          </Button>
        </div>
      </div>
    )
  }

  const { changes } = summary
  const pages = graph.pages ?? []

  const actions = (
    <>
      <Button
        variant="ghost"
        size="sm"
        disabled={busy}
        title={t("wiki.reader.refreshHint")}
        onClick={() => void runRefresh("refresh")}
      >
        <Icon name="refresh" className="h-3.5 w-3.5" aria-hidden="true" />
        {t("wiki.graph.refresh")}
      </Button>
      {canUseLocalElectronDesktopIPC() ? (
        <Button variant="ghost" size="sm" disabled={opening} onClick={() => void openViewer()}>
          <Icon name="node-tree" className="h-3.5 w-3.5" aria-hidden="true" />
          {t("wiki.graph.openViewer")}
        </Button>
      ) : null}
    </>
  )

  return (
    <div className="flex h-full flex-col bg-background" data-wiki-view>
      <MaintenanceBanner status={maintenance} />
      {actionError ? (
        <p
          role="alert"
          className="shrink-0 border-b border-border/40 px-2 py-1 typography-micro text-[var(--status-warning)]"
        >
          {t(actionFailureKey(actionError))}
        </p>
      ) : changes ? (
        <p
          role="status"
          data-wiki-refresh-summary
          className="shrink-0 border-b border-border/40 px-2 py-1 typography-micro text-muted-foreground"
        >
          {changes.added + changes.updated + changes.removed > 0
            ? t("wiki.reader.refreshDone", { ...changes })
            : t("wiki.reader.refreshNoChanges")}
        </p>
      ) : null}
      {pages.length > 0 ? (
        <WikiReader
          pages={pages}
          resolveSource={(source) => (root.known ? wikiSourceFile(directory, root.prefix, source) : null)}
          linkFileNames={root.known && wikiSourceFile(directory, root.prefix, "file") !== null}
          onOpenFile={(path) => useUIStore.getState().openContextFile(directory, path)}
          onAsk={onAsk}
          actions={actions}
        />
      ) : (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
          <p className="max-w-sm typography-meta text-muted-foreground">{t("wiki.reader.noPages")}</p>
          <div className="flex gap-1">{actions}</div>
        </div>
      )}
    </div>
  )
}

export const WikiGraphView: React.FC = () => {
  const { t } = useI18n()
  const directory = useEffectiveDirectory()
  if (!directory) {
    return (
      <div className="flex h-full items-center justify-center bg-background p-6 text-center">
        <p className="typography-ui-label text-muted-foreground">{t("wiki.graph.noDirectory")}</p>
      </div>
    )
  }
  return <WikiGraphPanel key={directory} directory={directory} />
}
