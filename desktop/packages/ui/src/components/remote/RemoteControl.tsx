import React from "react"
import { QRCodeSVG } from "qrcode.react"

import { redactWebMcpText } from "../../../../../shared/webmcp-redaction.mjs"

import { Icon } from "@/components/icon/Icon"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { resolveSessionSendConfig } from "@/hooks/useQueuedMessageAutoSend"
import { ascendingId } from "@/lib/ax-code/client"
import { API_ENDPOINTS } from "@/lib/http"
import { useI18n } from "@/lib/i18n"
import {
  useEnsureSessionMessages,
  useSessionMessageRecords,
  useSessionStatus,
  useSessionQuestions,
  useSessionPermissions,
} from "@/sync/sync-context"
import { respondToQuestion } from "@/sync/session-actions"
import { useSessionUIStore } from "@/sync/session-ui-store"

import { canConfirm, questionTarget, recentText, type Request, type Screen } from "./projection"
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
type Result = { id: number; status: "sent" | "unknown" | "declined" }

// A sidebar switch can mount the next session while the previous owner is still revoking.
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
  if (!response.ok) throw new Error("Remote control unavailable")
  return response.json()
}

export function RemoteControl(props: Target): React.ReactNode {
  return <SessionControl key={props.sessionId + ":" + props.directory} {...props} />
}

function SessionControl({ sessionId, directory, title }: Target): React.ReactNode {
  const shareRequest = useShareRequest()
  const generation = React.useRef(0)
  const { t } = useI18n()
  const [open, setOpen] = React.useState(false)
  const [grant, setGrant] = React.useState<Grant>()
  const [sending, setSending] = React.useState(false)
  const owner = React.useRef<string | undefined>(undefined)
  const polling = React.useRef<Promise<void> | undefined>(undefined)
  const deciding = React.useRef<string | undefined>(undefined)
  const mounted = React.useRef(true)
  const result = React.useRef<Result | undefined>(undefined)
  const active = Boolean(grant && grant.state !== "ended")
  const records = useSessionMessageRecords(active ? sessionId : "", directory)
  const questions = useSessionQuestions(active ? sessionId : "", directory)
  const permissions = useSessionPermissions(active ? sessionId : "", directory)
  const status = useSessionStatus(active ? sessionId : "", directory)
  const question = React.useMemo(() => questionTarget(questions), [questions])
  useEnsureSessionMessages(active ? sessionId : "", directory)
  const screen = React.useMemo<Screen>(() => {
    const messages = active ? recentText(records) : []
    const blocked = permissions.length > 0
    const running = status?.type === "busy" || status?.type === "retry"
    let label = t("miniChat.status.idle")
    if (running) label = t("supervision.state.running")
    if (questions.length) label = t("supervision.state.question")
    if (blocked) label = t("supervision.state.permission")
    return {
      title: redactWebMcpText(title).slice(0, 200),
      messages,
      status: label,
      questionId: question?.id,
      question: question?.text,
      revision: JSON.stringify([
        records.at(-1)?.info.id,
        status?.type,
        questions.map((q) => q.id),
        question?.text,
        blocked,
      ]),
      canSend: !blocked && (questions.length ? Boolean(question) : !running && records.length > 0),
    }
  }, [active, records, status, question, questions, permissions.length, t, title])
  const latest = React.useRef(screen)
  React.useLayoutEffect(() => {
    latest.current = screen
  }, [screen])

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

  const exchangeView = React.useCallback(
    async (action: string, code?: string) => {
      if (action === "start" ? Boolean(owner.current) : !owner.current) return
      const token = owner.current
      const started = generation.current
      const sent = result.current
      try {
        const next = await exchange({
          owner: token,
          action,
          code,
          result: sent,
          snapshot: action === "start" ? undefined : latest.current,
        })
        if (!mounted.current || token !== owner.current || started !== generation.current) {
          if (next.owner) await exchange({ owner: next.owner, action: "stop" })
          return
        }
        if (sent === result.current) result.current = undefined
        if (next.owner) owner.current = next.owner
        if (next.state === "ended") {
          owner.current = undefined
          result.current = undefined
          setSending(false)
        }
        setGrant(next.pending?.id === result.current?.id && next.pending ? { ...next, pending: undefined } : next)
      } catch {
        if (mounted.current && token === owner.current && started === generation.current) {
          stop()
          setGrant({ state: "ended" })
          setOpen(true)
        }
      }
    },
    [stop],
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
    const timer = window.setInterval(() => void sync(), 1500)
    return () => window.clearInterval(timer)
  }, [active, sync])

  const showShare = React.useCallback(() => {
    setOpen(true)
    if (!active) {
      setGrant({ state: "connecting" })
      void sync("start")
    }
  }, [active, sync])

  React.useEffect(() => {
    if (shareRequest?.sessionId !== sessionId || shareRequest.directory !== directory) return
    let cancelled = false
    queueMicrotask(() => {
      if (cancelled || useShareRequest.getState() !== shareRequest) return
      useShareRequest.setState(null, true)
      showShare()
    })
    return () => {
      cancelled = true
    }
  }, [directory, sessionId, shareRequest, showShare])

  const decide = async (request: Request, approve: boolean) => {
    const token = owner.current
    if (!token || deciding.current === token) return
    deciding.current = token
    setSending(true)
    let outcome: Result["status"] | undefined
    try {
      await polling.current
      if (token !== owner.current) return
      if (!approve) {
        outcome = "declined"
        return
      }
      if (!canConfirm(request, latest.current)) return
      const config = resolveSessionSendConfig(sessionId)
      if (!question && (!config.providerID || !config.modelID)) {
        outcome = "declined"
        return
      }
      const check = await exchange({ owner: token, action: "consume", id: request.id, revision: request.revision })
      if (!check.accepted || token !== owner.current) return
      outcome = "declined"
      const store = useSessionUIStore.getState()
      if (
        store.currentSessionId !== sessionId ||
        store.getDirectoryForSession(sessionId) !== directory ||
        !canConfirm(request, latest.current)
      )
        return
      outcome = "unknown"
      if (question) await respondToQuestion(sessionId, question.id, [[request.text]])
      else if (config.providerID && config.modelID) {
        await store.sendMessage(
          request.text,
          config.providerID,
          config.modelID,
          config.agent,
          undefined,
          undefined,
          undefined,
          config.variant,
          "normal",
          { sessionId, messageId: ascendingId("msg") },
        )
      }
      outcome = "sent"
    } catch {
      if (outcome !== "unknown") {
        if (owner.current === token) stop()
        return
      }
    } finally {
      if (deciding.current === token) deciding.current = undefined
      if (mounted.current && token === owner.current) {
        if (outcome) {
          result.current = { id: request.id, status: outcome }
          setGrant((current) => (current?.pending?.id === request.id ? { ...current, pending: undefined } : current))
        }
        setSending(false)
        void sync("refresh")
      }
    }
  }

  const phase = grant?.state
  React.useEffect(() => {
    if (phase === "waiting" || phase === "confirm" || phase === "ended") setOpen(true)
  }, [phase])

  const request = grant?.pending
  let label = t("remote.name")
  if (active) label = t("remote.start")
  if (grant?.state === "publishing") label = t("remote.publishing")
  if (grant?.link) label = t("remote.scan")
  if (grant?.code) label = t("remote.verify")
  if (grant?.state === "live") label = t("remote.live")
  if (grant?.state === "away") label = t("remote.away")
  if (request) label = t("remote.review")
  if (grant?.state === "ended") label = grant.conflict ? t("remote.busy") : t("remote.fail")

  const showStatus = request || phase === "live" || phase === "away"
  return (
    <div className="app-region-no-drag ml-1 shrink-0">
      <Button
        variant={active ? "default" : "ghost"}
        size="sm"
        title={label}
        aria-label={showStatus ? label : t("remote.name")}
        onClick={showShare}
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
          {grant && (
            <p role="status">
              {label} {grant.expires && new Date(grant.expires).toLocaleTimeString()}
            </p>
          )}
          {grant?.link && (
            <div className="flex justify-center">
              <QRCodeSVG marginSize={4} size={220} value={grant.link} title={t("remote.scan")} />
            </div>
          )}
          {grant?.code && <strong className="text-center tracking-widest typography-heading-1">{grant.code}</strong>}
          {request && (
            <>
              {question && <p>{question.text}</p>}
              <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-all border p-3" dir="auto">
                {request.text}
              </pre>
            </>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            {active ? (
              <Button variant="destructive" onClick={stop}>
                {t("remote.stop")}
              </Button>
            ) : (
              <Button onClick={showShare}>{t("projects.import.actions.retry")}</Button>
            )}
            {grant?.code && (
              <Button onClick={() => void sync("allow", grant.code)}>{t("notificationCenter.allow")}</Button>
            )}
            {request && (
              <>
                <Button disabled={sending} variant="outline" onClick={() => void decide(request, false)}>
                  {t("chat.permissionRequest.actions.reject")}
                </Button>
                <Button disabled={sending || !canConfirm(request, screen)} onClick={() => void decide(request, true)}>
                  {question ? t("remote.answer") : t("rightSidebar.contextNotesTodo.sendDialog.actions.send")}
                </Button>
              </>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
