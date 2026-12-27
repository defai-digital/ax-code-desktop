import { redactWebMcpText } from "../../../../../shared/webmcp-redaction.mjs"
import { getPermissionPatterns, normalizePermissionName } from "@/lib/permissions/permissionPayload"
import type { PermissionRequest } from "@/types/permission"
import type { QuestionRequest } from "@/types/question"
import type { SessionMessageRecord } from "@/types/sessionMessages"

export type Request = {
  id: number
  requiresReview?: boolean
  kind: "message" | "answer" | "permission" | "stop"
  target?: string
  text?: string
  reply?: "once" | "reject"
}
export type QuestionView = { id: string; text: string; options: string[]; custom: boolean }
export type PermissionView = { id: string; name: string; detail: string; canAllow: boolean; hidesChange: boolean }
export type Screen = {
  title: string
  status: string
  messages: { role: string; text: string }[]
  running: boolean
  canSend: boolean
  confirmFirst: boolean
  needsDesktop: boolean
  question?: QuestionView
  permission?: PermissionView & { note: string }
}

export function recentText(records: SessionMessageRecord[]): Screen["messages"] {
  const messages: Screen["messages"] = []
  let remaining = 12_000
  for (const { info, parts } of records.slice(-24).reverse()) {
    if (info.role !== "user" && info.role !== "assistant") continue
    const text = redactWebMcpText(
      parts
        .flatMap((part) => (part.type === "text" && !part.synthetic && !part.ignored ? [part.text] : []))
        .join("\n")
        .trim(),
    )
    if (!text) continue
    const excerpt = text.slice(-Math.min(remaining, 3000))
    messages.unshift({ role: info.role, text: excerpt === text ? text : "…" + excerpt })
    remaining -= excerpt.length
    if (!remaining) break
  }
  return messages
}

// The phone shows one question with one answer. Anything else is answered on the desktop.
export function questionTarget(requests: QuestionRequest[]): (QuestionView & { sessionId: string }) | undefined {
  const request = requests[0]
  const question = request?.questions[0]
  if (!question || requests.length !== 1 || request.questions.length !== 1 || question.multiple) return undefined
  const options = question.options.map((option) => option.label)
  const custom = question.custom !== false
  const shown = [question.question, ...options].join("\n")
  if ((!custom && !options.length) || shown.length > 4000 || redactWebMcpText(shown) !== shown) return undefined
  return { id: request.id, sessionId: request.sessionID, text: question.question, options, custom }
}

const DETAIL_LIMIT = 2000
// Tools whose pattern says everything the decision needs. Others, such as a destructive command or a sandbox
// exception, explain themselves in fields that only the desktop card shows.
const PATTERN_TOOLS = new Set(["read", "glob", "grep", "list", "webfetch", "websearch", "codesearch", "external_directory"])

function describePermission(name: string, request: PermissionRequest) {
  const metadata = request.metadata ?? {}
  const patterns = getPermissionPatterns(request).join("\n")
  if (name === "bash") {
    // The runtime leaves `bashCommand` out when `command` was redacted or is too long to judge.
    const command = metadata.bashCommand
    if (typeof command !== "string" || !command.trim()) {
      return { raw: typeof metadata.command === "string" ? metadata.command : patterns, complete: false }
    }
    const cwd = typeof metadata.bashCwd === "string" ? metadata.bashCwd + "\n" : ""
    return { raw: cwd + command, complete: true }
  }
  if (name === "edit" && typeof metadata.diff === "string" && metadata.diff.trim()) {
    const withDiff = patterns + "\n\n" + metadata.diff
    // A path is enough to decide on an edit, as long as the phone says that the change is missing.
    const fits = withDiff.length <= DETAIL_LIMIT && redactWebMcpText(withDiff) === withDiff
    return { raw: fits ? withDiff : patterns, complete: true, hidesChange: !fits }
  }
  // A web request that carries more than its address needs the desktop card.
  const extra = metadata.headers || metadata.body || (metadata.method && metadata.method !== "GET")
  return { raw: patterns, complete: PATTERN_TOOLS.has(name) && !extra }
}

/**
 * The first waiting tool request. It can be allowed from the phone only when the phone shows everything that
 * decides what the tool will do.
 */
export function permissionTarget(requests: PermissionRequest[]): (PermissionView & { sessionId: string }) | undefined {
  const request = requests[0]
  if (!request) return undefined
  const name = normalizePermissionName(request.permission)
  const { raw, complete, hidesChange = false } = describePermission(name, request)
  const detail = redactWebMcpText(raw)
  return {
    id: request.id,
    sessionId: request.sessionID,
    name,
    detail: detail.length > DETAIL_LIMIT ? detail.slice(0, DETAIL_LIMIT) + "…" : detail,
    canAllow:
      complete &&
      detail === raw &&
      raw.trim() !== "" &&
      raw.length <= DETAIL_LIMIT &&
      !raw.split("\n").includes("*") &&
      !/[\u202a-\u202e\u2066-\u2069]/.test(raw) &&
      request.interactiveOnly !== true &&
      request.metadata?.requireInteractive !== true,
    hidesChange,
  }
}

/** True when the request still fits what the conversation is waiting for. */
export function isCurrent(request: Request, screen: Screen): boolean {
  switch (request.kind) {
    case "message":
      return screen.canSend
    case "stop":
      return screen.running
    case "answer":
      return screen.question?.id === request.target
    case "permission":
      return (
        screen.permission?.id === request.target && (request.reply === "reject" || Boolean(screen.permission?.canAllow))
      )
  }
}
