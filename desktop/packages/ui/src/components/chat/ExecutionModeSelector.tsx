import React from "react"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Icon } from "@/components/icon/Icon"
import { cn } from "@/lib/utils"
import { useI18n } from "@/lib/i18n"
import { useDirectoryStore } from "@/stores/useDirectoryStore"
import { useExecutionModeStore, type ExecutionMode } from "@/stores/useExecutionModeStore"
import { isPrimaryExecutionMode, isUnattendedExecutionMode } from "@/lib/composerControls"
import { normalizeDirectoryKey } from "@/stores/utils/directoryKey"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { EXECUTION_MODES, type ExecutionModeMeta } from "./executionModes"

interface ExecutionModeSelectorProps {
  className?: string
  iconSizeClass?: string
  /** Print the mode name beside the icon. */
  showLabel?: boolean
}

export const ExecutionModeSelector: React.FC<ExecutionModeSelectorProps> = ({
  className,
  iconSizeClass = "h-[18px] w-[18px]",
  showLabel = false,
}) => {
  const { t } = useI18n()
  const currentDirectory = useDirectoryStore((s) => s.currentDirectory)
  // Must match the key the store writes under (normalizeDirectoryKey), not a
  // plain trim — otherwise unnormalized paths (trailing slash, backslashes)
  // subscribe to a key the store never populates.
  const dirKey = normalizeDirectoryKey(currentDirectory)

  const mode = useExecutionModeStore((s) => s.modeByDirectory[dirKey])
  const pending = useExecutionModeStore((s) => s.pendingByDirectory[dirKey] === true)
  const loadMode = useExecutionModeStore((s) => s.loadMode)
  const setMode = useExecutionModeStore((s) => s.setMode)

  React.useEffect(() => {
    void loadMode(currentDirectory)
  }, [currentDirectory, loadMode])

  const activeMeta = EXECUTION_MODES.find((m) => m.value === mode)
  const unattended = isUnattendedExecutionMode(mode)
  const title = t("chat.chatInput.executionMode.title")
  const activeLabel = activeMeta ? t(activeMeta.labelKey) : title
  const tooltipLabel = activeMeta ? `${title}: ${activeLabel}` : title

  const renderModeItem = (option: ExecutionModeMeta) => (
    <DropdownMenuRadioItem
      key={option.value}
      value={option.value}
      disabled={pending}
      data-execution-mode={option.value}
      className="items-start gap-2"
    >
      <Icon name={option.icon} className="mt-0.5 h-4 w-4 flex-shrink-0" />
      <span className="flex min-w-0 flex-col">
        <span className="typography-meta text-foreground">{t(option.labelKey)}</span>
        <span className="typography-micro text-muted-foreground">{t(option.hintKey)}</span>
      </span>
    </DropdownMenuRadioItem>
  )

  return (
    <DropdownMenu>
      <Tooltip delayDuration={400}>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              aria-label={tooltipLabel}
              title={tooltipLabel}
              data-active={unattended ? "true" : undefined}
              className={cn(
                "flex h-7 flex-shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground outline-none transition-colors",
                showLabel ? "gap-1 px-1.5 typography-micro" : "w-7",
                "hover:bg-interactive-hover hover:text-foreground",
                "focus-visible:ring-2 focus-visible:ring-[var(--interactive-focus-ring)]",
                "data-[state=open]:bg-interactive-selection data-[state=open]:text-foreground",
                unattended &&
                  "bg-interactive-selection text-[var(--status-info)] hover:text-[var(--status-info)] data-[state=open]:text-[var(--status-info)]",
                className,
              )}
            >
              <Icon
                name={pending ? "loader-4" : (activeMeta?.icon ?? "hand")}
                className={cn(iconSizeClass, "flex-shrink-0", pending && "animate-spin")}
              />
              {showLabel ? <span className="max-w-[8rem] truncate">{activeLabel}</span> : null}
            </button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent side="top" sideOffset={8}>
          {tooltipLabel}
        </TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="start" className="min-w-[260px]">
        <DropdownMenuLabel className="typography-meta text-muted-foreground">{title}</DropdownMenuLabel>
        <DropdownMenuRadioGroup
          value={mode ?? ""}
          onValueChange={(value) => {
            if (pending) return
            void setMode(currentDirectory, value as ExecutionMode)
          }}
        >
          {EXECUTION_MODES.filter((option) => isPrimaryExecutionMode(option.value)).map(renderModeItem)}
          {/* Long-run is the same choice as Manual and Auto, so it lives in this radio group,
              set apart because it keeps working for up to 72 hours. */}
          <DropdownMenuSeparator />
          {EXECUTION_MODES.filter((option) => !isPrimaryExecutionMode(option.value)).map(renderModeItem)}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
