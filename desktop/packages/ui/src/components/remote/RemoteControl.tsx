import React from "react"
import { QRCodeSVG } from "qrcode.react"

import { redactWebMcpText } from "../../../../../shared/webmcp-redaction.mjs"

import { useScopedPermissions, useScopedQuestions } from "@/components/chat/hooks/useScopedBlockingRequests"
import { collectVisibleSessionIdsForBlockingRequests } from "@/components/chat/lib/blockingRequests"
import { Icon } from "@/components/icon/Icon"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { resolveSessionSendConfig } from "@/hooks/useQueuedMessageAutoSend"
import { ascendingId } from "@/lib/ax-code/client"
import { API_ENDPOINTS } from "@/lib/http"
import { useI18n } from "@/lib/i18n"
import { useMessageQueueStore } from "@/stores/messageQueueStore"
import { usePermissionStore } from "@/stores/permissionStore"
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore"
import {
  useDirectoryChildStore,
  useDirectorySync,
  useEnsureSessionMessages,
  useSessionMessageRecords,
  useSessionStatus,
} from "@/sync/sync-context"
import { abortCurrentOperation, respondToPermission, respondToQuestion } from "@/sync/session-actions"
import { useSessionUIStore } from "@/sync/session-ui-store"

import { isCurrent, permissionTarget, questionTarget, recentText, type Request, type Screen } from "./projection"
import { useShareRequest } from "./shareRequest"

type Target = { sessionId: string; directory: string; title: string }
type Grant = {
  state: "connecting" | "publishing" | "waiting" | "pairing" | "confirm" | "live" | "away" | "resuming" | "ended"
  code?: string
  link?: string
  pending?: Request
  expires?: number
  owner?: string
  conflict?: boolean
  accepted?: boolean
}
type Status = "sent" | "queued" | "declined" | "unknown"
type Result = { id: number; status: Status }
type LogEntry = { key: string; time: number; kind: Request["kind"]; text: string; status: Status }

// The local server can be slow to answer after the computer wakes. The grant itself outlives this.
const OFFLINE_LIMIT = 60_000
const POLL_INTERVAL = 1500
const LOG_LIMIT = 5

class OwnerLostError extends Error {}

// A replacement share can start while the previous one is still being revoked.
let releasing: Promise<unknown> = Promise.resolve()

async function exchange(body: Record<string, unknown>): Promise<Grant> {
  const response = await fetch(API_ENDPOINTS.system.remoteControl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    keepalive: body.action === "stop",
    signal: AbortSignal.timeout(7000),
  })
  if (response.status === 409) return { state: "ended", conflict: true }
  if (response.status === 403) throw new OwnerLostError("Remote control has ended")
  if (!response.ok) throw new Error("Remote control unavailable")
  return response.json()
}

const ownsSession = ({ sessionId, directory }: Target) =>
  useSessionUIStore.getState().getDirectoryForSession(sessionId) === directory

/** Deleted, archived or moved. A long session list can leave out an idle one that still exists. */
function isGone({ sessionId, directory }: Target) {
  const { activeSessions, archivedSessions } = useGlobalSessionsStore.getState()
  if (archivedSessions.some((session) => session.id === sessionId)) return true
  const found = useSessionUIStore.getState().getDirectoryForSession(sessionId)
  if (found) return found !== directory
  return !activeSessions.some((session) => session.id === sessionId)
}

/**
 * Remote control for one conversation. `current` is the conversation on screen, which is what a new share takes.
 * A running share keeps its own conversation, so this stays mounted while the user looks at other ones.
 */
export function RemoteControl({ current }: { current?: Target }): React.ReactNode {
  const shareRequest = useShareRequest()
  const { t, locale } = useI18n()
  const [open, setOpen] = React.useState(false)
  const [grant, setGrant] = React.useState<Grant>()
  const [shared, setShared] = React.useState<Target>()
  const [confirmFirst, setConfirmFirst] = React.useState(false)
  const [sending, setSending] = React.useState(false)
  const [log, setLog] = React.useState<LogEntry[]>([])
  const generation = React.useRef(0)
  const owner = React.useRef<string | undefined>(undefined)
  const target = React.useRef<Target | undefined>(undefined)
  const sendConfig = React.useRef<ReturnType<typeof resolveSessionSendConfig> | undefined>(undefined)
  const polling = React.useRef<Promise<void> | undefined>(undefined)
  const deciding = React.useRef<string | undefined>(undefined)
  const mounted = React.useRef(true)
  const result = React.useRef<Result | undefined>(undefined)
  const lastAnswer = React.useRef(0)
  const missing = React.useRef(0)

  const active = Boolean(grant && grant.state !== "ended")
  const sessionId = active && shared ? shared.sessionId : ""
  const directory = active ? shared?.directory : undefined
  const store = useDirectoryChildStore(directory)
  const records = useSessionMessageRecords(sessionId, directory)
  const status = useSessionStatus(sessionId, directory)
  // Subagents block their parent, so their requests belong to the shared conversation too.
  const links = useDirectorySync(
    React.useCallback(
      (state) =>
        sessionId ? state.session.map((session) => session.id + "\t" + (session.parentID ?? "")).join("\n") : "",
      [sessionId],
    ),
    directory,
  )
  const scope = React.useMemo(() => {
    const sessions = links.split("\n").map((line) => {
      const [id, parentID] = line.split("\t")
      return { id, parentID: parentID || undefined }
    })
    return collectVisibleSessionIdsForBlockingRequests(sessions, sessionId || null)
  }, [links, sessionId])
  const questions = useScopedQuestions(store, scope)
  const permissions = useScopedPermissions(store, scope)
  const question = React.useMemo(() => questionTarget(questions), [questions])
  const permission = React.useMemo(() => permissionTarget(permissions), [permissions])
  const autoAccept = usePermissionStore((state) => {
    const id = sessionId || current?.sessionId
    return Boolean(id && state.isSessionAutoAccepting(id))
  })
  // The store drops the messages of a conversation that has been off screen for a while. Load them again then.
  useEnsureSessionMessages(records.length ? "" : sessionId, directory)

  const title = shared && shared.sessionId === current?.sessionId ? current.title : (shared?.title ?? "")
  const screen = React.useMemo<Screen>(() => {
    const running = status?.type === "busy" || status?.type === "retry"
    let label = t("miniChat.status.idle")
    if (running) label = t("supervision.state.running")
    if (questions.length) label = t("supervision.state.question")
    if (permissions.length) label = t("supervision.state.permission")
    const allowed = confirmFirst ? undefined : permission
    let note = ""
    if (allowed?.hidesChange) note = t("remote.phone.change")
    if (allowed && !allowed.canAllow) note = t("remote.phone.desktop")
    return {
      title: redactWebMcpText(title).slice(0, 200),
      messages: recentText(records),
      status: label,
      running,
      canSend: running || !questions.length,
      confirmFirst,
      needsDesktop: Boolean((permissions.length && !allowed) || (questions.length && !question)),
      question: question && {
        id: question.id,
        text: question.text,
        options: question.options,
        custom: question.custom,
      },
      permission: allowed && {
        id: allowed.id,
        name: allowed.name,
        detail: allowed.detail,
        canAllow: allowed.canAllow,
        hidesChange: allowed.hidesChange,
        note,
      },
    }
  }, [confirmFirst, permission, permissions.length, question, questions.length, records, status, t, title])
  const latest = React.useRef({ screen, question, permission })
  React.useLayoutEffect(() => {
    latest.current = { screen, question, permission }
  }, [screen, question, permission])

  const stop = React.useCallback(() => {
    generation.current++
    const token = owner.current
    owner.current = undefined
    result.current = undefined
    if (token) releasing = exchange({ owner: token, action: "stop" }).catch(() => undefined)
    else if (polling.current) releasing = polling.current
    if (mounted.current) {
      setSending(false)
      setGrant(undefined)
      setOpen(false)
    }
  }, [])

  React.useEffect(() => {
    mounted.current = true
    window.addEventListener("pagehide", stop)
    return () => {
      mounted.current = false
      window.removeEventListener("pagehide", stop)
      stop()
    }
  }, [stop])

  const labels = React.useCallback(
    () => ({
      language: locale,
      compare: t("remote.phone.compare"),
      ends: t("remote.phone.ends", { time: "{time}" }),
      end: t("remote.stop"),
      leave: t("remote.phone.leave"),
      ended: t("remote.phone.ended"),
      reconnecting: t("remote.phone.reconnecting"),
      you: t("chat.timeline.role.user"),
      message: t("remote.phone.message"),
      send: t("rightSidebar.contextNotesTodo.sendDialog.actions.send"),
      stop: t("remote.phone.stop"),
      asks: t("remote.phone.asks"),
      answer: t("remote.answer"),
      approve: t("supervision.state.permission"),
      allow: t("chat.permissionCard.actions.allowOnce"),
      deny: t("chat.permissionCard.actions.deny"),
      desktop: t("remote.phone.desktop"),
      sending: t("remote.phone.sending"),
      waiting: t("remote.phone.waiting"),
      sent: t("remote.phone.sent"),
      queued: t("remote.phone.queued"),
      declined: t("remote.phone.declined"),
      stale: t("remote.phone.declined"),
      unknown: t("remote.phone.unknown"),
      command: t("remote.phone.command"),
      characters: t("remote.phone.characters"),
    }),
    [locale, t],
  )

  const exchangeView = React.useCallback(
    async (action: string, code?: string) => {
      const starting = action === "start"
      if (starting ? Boolean(owner.current) : !owner.current) return
      const token = owner.current
      const started = generation.current
      const sent = result.current
      try {
        const next = await exchange({
          owner: token,
          action,
          code,
          result: sent,
          ...(starting ? { labels: labels() } : { snapshot: latest.current.screen }),
        })
        if (!mounted.current || token !== owner.current || started !== generation.current) {
          if (next.owner) await exchange({ owner: next.owner, action: "stop" })
          return
        }
        lastAnswer.current = Date.now()
        if (sent === result.current) result.current = undefined
        if (next.owner) owner.current = next.owner
        if (next.state === "ended") {
          owner.current = undefined
          result.current = undefined
          setSending(false)
        }
        setGrant(next.pending?.id === result.current?.id && next.pending ? { ...next, pending: undefined } : next)
      } catch (error) {
        if (!mounted.current || token !== owner.current || started !== generation.current) return
        const lost = error instanceof OwnerLostError || Date.now() - lastAnswer.current > OFFLINE_LIMIT
        if (!starting && !lost) return
        stop()
        setGrant({ state: "ended" })
        setOpen(true)
      }
    },
    [labels, stop],
  )

  const sync = React.useCallback(
    async (action = "poll", code?: string) => {
      if (action === "poll" && polling.current) return
      const started = generation.current
      if (action === "start") await releasing
      while (polling.current) await polling.current
      if (!mounted.current || started !== generation.current) return
      polling.current = exchangeView(action, code).finally(() => {
        polling.current = undefined
      })
      await polling.current
    },
    [exchangeView],
  )

  React.useEffect(() => {
    if (!active) return
    const timer = window.setInterval(() => {
      const session = target.current
      if (!session) return
      // A short gap also occurs while a project's list reloads.
      missing.current = isGone(session) ? missing.current + 1 : 0
      if (missing.current > 8) return stop()
      // Another project's defaults apply once the user leaves this conversation.
      if (useSessionUIStore.getState().currentSessionId === session.sessionId) {
        sendConfig.current = resolveSessionSendConfig(session.sessionId)
      }
      void sync()
    }, POLL_INTERVAL)
    return () => window.clearInterval(timer)
  }, [active, stop, sync])

  const share = React.useCallback(
    (next: Target) => {
      const running = active && target.current
      if (running && running.sessionId === next.sessionId && running.directory === next.directory) return setOpen(true)
      if (running) stop()
      target.current = next
      missing.current = 0
      sendConfig.current = resolveSessionSendConfig(next.sessionId)
      setShared(next)
      setLog([])
      setConfirmFirst(false)
      setOpen(true)
      setGrant({ state: "connecting" })
      void sync("start")
    },
    [active, stop, sync],
  )

  React.useEffect(() => {
    if (!current || shareRequest?.sessionId !== current.sessionId || shareRequest.directory !== current.directory) return
    let cancelled = false
    queueMicrotask(() => {
      if (cancelled || useShareRequest.getState() !== shareRequest) return
      useShareRequest.setState(null, true)
      share(current)
    })
    return () => {
      cancelled = true
    }
  }, [current, share, shareRequest])

  // Runs a claimed request through the same clients the desktop controls use.
  const perform = async (request: Request, session: Target): Promise<Status> => {
    const text = request.text ?? ""
    const live = latest.current
    switch (request.kind) {
      case "stop":
        return (await abortCurrentOperation(session.sessionId)) ? "sent" : "unknown"
      case "permission":
        if (!live.permission || !request.reply) return "declined"
        await respondToPermission(live.permission.sessionId, live.permission.id, request.reply)
        return "sent"
      case "answer":
        if (!live.question) return "declined"
        await respondToQuestion(live.question.sessionId, live.question.id, [[text]])
        return "sent"
      case "message": {
        const { providerID, modelID, agent, variant } = sendConfig.current ?? {}
        if (!providerID || !modelID) return "declined"
        if (live.screen.running) {
          const queue = useMessageQueueStore.getState()
          const config = { providerID, modelID, agent, variant }
          return queue.addToQueue(session.sessionId, { content: text, plainText: true, sendConfig: config }) ? "queued" : "declined"
        }
        await useSessionUIStore
          .getState()
          .sendMessage(text, providerID, modelID, agent, undefined, undefined, undefined, variant, "normal", {
            sessionId: session.sessionId,
            messageId: ascendingId("msg"),
          })
        return "sent"
      }
    }
  }

  const decide = async (request: Request, decision: "automatic" | "approve" | "reject") => {
    const token = owner.current
    const session = target.current
    if (!token || !session || deciding.current === token) return
    deciding.current = token
    setSending(true)
    let outcome: Status | undefined
    try {
      await polling.current
      if (token !== owner.current || result.current?.id === request.id) return
      if (decision === "reject" || !isCurrent(request, latest.current.screen)) {
        outcome = "declined"
        return
      }
      const reviewed = decision === "approve"
      if (!reviewed && request.kind !== "stop" && latest.current.screen.confirmFirst) return
      const claim = await exchange({ owner: token, action: "consume", id: request.id, reviewed })
      if (!claim.accepted || token !== owner.current) return
      outcome = "declined"
      if (!ownsSession(session) || isGone(session) || !isCurrent(request, latest.current.screen)) return
      outcome = "unknown"
      outcome = await perform(request, session)
    } catch {
      // Before the claim nothing ran, and the next poll offers the request again. After it, the outcome stays
      // unknown: the phone is told to look, and nothing is sent twice.
    } finally {
      if (deciding.current === token) deciding.current = undefined
      if (mounted.current && token === owner.current) {
        if (outcome) {
          const status = outcome
          result.current = { id: request.id, status }
          setGrant((state) => (state?.pending?.id === request.id ? { ...state, pending: undefined } : state))
          const text = request.text ?? request.reply ?? ""
          const entry = { key: token + request.id, time: Date.now(), kind: request.kind, text, status }
          setLog((entries) => [entry, ...entries].slice(0, LOG_LIMIT))
        }
        setSending(false)
        void sync("refresh")
      }
    }
  }
  const decideRef = React.useRef(decide)
  React.useLayoutEffect(() => {
    decideRef.current = decide
  })

  // Stopping is always safe, so it never waits for a desktop decision.
  const request = grant?.pending
  const asks = Boolean(request && (confirmFirst || request.requiresReview) && request.kind !== "stop")
  // Every poll brings a new grant object, which retries a claim that failed to reach the server.
  React.useEffect(() => {
    if (grant?.pending && !asks) void decideRef.current(grant.pending, "automatic")
  }, [grant, asks])
  // Once per request, so the user can close the dialog to read the conversation first.
  const asked = asks ? request?.id : undefined
  React.useEffect(() => {
    if (asked) setOpen(true)
  }, [asked])

  const phase = grant?.state
  React.useEffect(() => {
    if (phase === "waiting" || phase === "confirm" || phase === "ended") setOpen(true)
  }, [phase])

  if (!grant && !current) return null

  let label = t("remote.name")
  if (active) label = t("remote.start")
  if (phase === "publishing") label = t("remote.publishing")
  if (grant?.link) label = t("remote.scan")
  if (grant?.code) label = t("remote.verify")
  if (phase === "live") label = t("remote.live")
  if (phase === "away" || phase === "resuming") label = t("remote.away")
  if (asks) label = t("remote.review")
  if (phase === "ended") label = grant?.conflict ? t("remote.busy") : t("remote.fail")

  const connected = phase === "live" || phase === "away" || phase === "resuming"
  const showStatus = asks || connected
  const kinds: Record<Request["kind"], string> = {
    message: t("rightSidebar.contextNotesTodo.sendDialog.actions.send"),
    answer: t("remote.answer"),
    permission: t("supervision.state.permission"),
    stop: t("remote.phone.stop"),
  }
  const outcomes: Record<Status, string> = {
    sent: t("remote.phone.sent"),
    queued: t("remote.phone.queued"),
    declined: t("remote.phone.declined"),
    unknown: t("remote.phone.unknown"),
  }
  const replies: Record<string, string> = {
    once: t("chat.permissionCard.actions.allowOnce"),
    reject: t("chat.permissionCard.actions.deny"),
  }
  return (
    <div className="app-region-no-drag ml-1 shrink-0">
      <Button
        variant={active ? "default" : "ghost"}
        size="sm"
        title={active && shared ? label + " · " + title : label}
        aria-label={showStatus ? label : t("remote.name")}
        onClick={() => {
          if (active || !current) setOpen(true)
          else share(current)
        }}
      >
        <Icon name="share-2" className="h-4 w-4" />
        <span className="hidden lg:inline">{showStatus ? label : t("remote.name")}</span>
        {active && <span aria-hidden>•</span>}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md">
          <DialogTitle>{t("remote.name")}</DialogTitle>
          <DialogDescription className="break-words">{title} · Cloudflare</DialogDescription>
          <p className="typography-body text-muted-foreground">{t("remote.scope")}</p>
          {autoAccept && <p className="typography-body text-status-warning">{t("remote.autoAccept")}</p>}
          {grant && (
            <p role="status">
              {label}
              {grant.expires && " · " + t("remote.phone.ends", { time: new Date(grant.expires).toLocaleTimeString() })}
            </p>
          )}
          {grant?.link && (
            <div className="flex justify-center">
              <QRCodeSVG marginSize={4} size={220} value={grant.link} title={t("remote.scan")} />
            </div>
          )}
          {grant?.code && <strong className="text-center tracking-widest typography-heading-1">{grant.code}</strong>}
          {asks && request && (
            <>
              {request.kind === "answer" && question && <p>{question.text}</p>}
              <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-all border p-3" dir="auto">
                {request.text}
              </pre>
            </>
          )}
          {active && (
            <label className="flex items-center gap-2 typography-body">
              <Checkbox
                checked={confirmFirst}
                disabled={asks || sending}
                onChange={setConfirmFirst}
                ariaLabel={t("remote.confirmFirst")}
              />
              <span>{t("remote.confirmFirst")}</span>
            </label>
          )}
          {connected && log.length > 0 && (
            <div className="typography-meta text-muted-foreground">
              <p>{t("remote.recent")}</p>
              <ul>
                {log.map((entry) => (
                  <li key={entry.key} className="truncate" title={entry.text}>
                    {new Date(entry.time).toLocaleTimeString()} · {kinds[entry.kind]} · {outcomes[entry.status]}
                    {entry.text && " · " + (entry.kind === "permission" ? replies[entry.text] : entry.text)}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            {active ? (
              <Button variant="destructive" onClick={stop}>
                {t("remote.stop")}
              </Button>
            ) : (
              <Button
                onClick={() => {
                  const next = shared && !isGone(shared) ? shared : current
                  if (next) share(next)
                }}
              >
                {t("projects.import.actions.retry")}
              </Button>
            )}
            {grant?.code && (
              <Button onClick={() => void sync("allow", grant.code)}>{t("notificationCenter.allow")}</Button>
            )}
            {asks && request && (
              <>
                <Button disabled={sending} variant="outline" onClick={() => void decide(request, "reject")}>
                  {t("chat.permissionRequest.actions.reject")}
                </Button>
                <Button disabled={sending || !isCurrent(request, screen)} onClick={() => void decide(request, "approve")}>
                  {kinds[request.kind]}
                </Button>
              </>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
