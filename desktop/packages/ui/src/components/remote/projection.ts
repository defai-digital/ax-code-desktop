import { redactWebMcpText } from "../../../../../shared/webmcp-redaction.mjs"
import type { SessionMessageRecord } from "@/types/sessionMessages"
import type { QuestionRequest } from "@/types/question"

export type Request = { id: number; text: string; revision: string }
export type Screen = {
  title: string
  status: string
  messages: { role: string; text: string }[]
  questionId?: string
  question?: string
  revision: string
  canSend: boolean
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

// Only a single free-form question can be represented by the phone's text field.
export function questionTarget(requests: QuestionRequest[]) {
  const request = requests[0]
  const question = request?.questions[0]
  if (
    !question ||
    requests.length !== 1 ||
    request.questions.length !== 1 ||
    question.multiple ||
    question.custom === false ||
    question.question.length > 2000
  )
    return undefined
  if (redactWebMcpText(question.question) !== question.question) return undefined
  return { id: request.id, text: question.question }
}

export function canConfirm(request: Request, screen: Screen) {
  return (
    request.revision === screen.revision &&
    screen.canSend &&
    !/^[!/]/.test(request.text.trimStart()) &&
    !/[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(request.text.replaceAll("\n", "").replaceAll("\t", ""))
  )
}
