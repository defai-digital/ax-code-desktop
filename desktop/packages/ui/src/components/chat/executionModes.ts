import type { IconName } from "@/components/icon/icons"
import type { I18nKey } from "@/lib/i18n"
import type { ExecutionMode } from "@/stores/useExecutionModeStore"

export type ExecutionModeMeta = {
  value: ExecutionMode
  icon: IconName
  labelKey: I18nKey
  hintKey: I18nKey
}

export const EXECUTION_MODES: ExecutionModeMeta[] = [
  {
    value: "manual",
    icon: "hand",
    labelKey: "chat.chatInput.executionMode.manual",
    hintKey: "chat.chatInput.executionMode.manualHint",
  },
  {
    value: "autonomous",
    icon: "ax-auto",
    labelKey: "chat.chatInput.executionMode.autonomous",
    hintKey: "chat.chatInput.executionMode.autonomousHint",
  },
  {
    value: "long-run",
    icon: "timer",
    labelKey: "chat.chatInput.executionMode.longRun",
    hintKey: "chat.chatInput.executionMode.longRunHint",
  },
]
