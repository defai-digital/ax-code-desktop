import React from "react"

import { Icon } from "@/components/icon/Icon"
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { isPrimaryExecutionMode } from "@/lib/composerControls"
import { useI18n } from "@/lib/i18n"
import { cn } from "@/lib/utils"
import { useDirectoryStore } from "@/stores/useDirectoryStore"
import { useExecutionModeStore, type ExecutionMode } from "@/stores/useExecutionModeStore"
import { useSandboxStore } from "@/stores/useSandboxStore"
import { normalizeDirectoryKey } from "@/stores/utils/directoryKey"

import { EXECUTION_MODES, type ExecutionModeMeta } from "./executionModes"

interface ComposerRunSettingsProps {
  iconSizeClass: string
  autoAccept: boolean
  onToggleAutoAccept: () => void
}

/**
 * Execution mode, sandbox and auto-accept behind one labelled control, for a composer too narrow to print each state.
 * They stay three separate settings. The two states that remove a safeguard keep a mark on the closed control.
 */
export function ComposerRunSettings({ iconSizeClass, autoAccept, onToggleAutoAccept }: ComposerRunSettingsProps) {
  const { t } = useI18n()
  const directory = useDirectoryStore((state) => state.currentDirectory)
  const key = normalizeDirectoryKey(directory)
  const mode = useExecutionModeStore((state) => state.modeByDirectory[key])
  const modePending = useExecutionModeStore((state) => state.pendingByDirectory[key] === true)
  const loadMode = useExecutionModeStore((state) => state.loadMode)
  const setMode = useExecutionModeStore((state) => state.setMode)
  const sandbox = useSandboxStore((state) => state.sandboxByDirectory[key])
  const sandboxPending = useSandboxStore((state) => state.pendingByDirectory[key] === true)
  const loadSandbox = useSandboxStore((state) => state.loadSandbox)
  const setSandbox = useSandboxStore((state) => state.setSandbox)

  React.useEffect(() => {
    void loadMode(directory)
    void loadSandbox(directory)
  }, [directory, loadMode, loadSandbox])

  const active = EXECUTION_MODES.find((option) => option.value === mode)
  const modeTitle = t("chat.chatInput.executionMode.title")
  const modeLabel = active ? t(active.labelKey) : modeTitle
  const sandboxLabel =
    sandbox === undefined
      ? t("chat.chatInput.sandbox.title")
      : t(sandbox ? "chat.chatInput.sandbox.on" : "chat.chatInput.sandbox.off")
  const autoAcceptLabel = t(
    autoAccept ? "chat.chatInput.permissionAutoAccept.on" : "chat.chatInput.permissionAutoAccept.off",
  )
  const summary = [active ? `${modeTitle}: ${modeLabel}` : modeTitle, sandboxLabel, autoAcceptLabel].join(", ")

  const renderMode = (option: ExecutionModeMeta) => (
    <DropdownMenuRadioItem
      key={option.value}
      value={option.value}
      disabled={modePending}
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
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          data-composer-run-settings
          aria-label={summary}
          title={summary}
          className="flex h-7 flex-shrink-0 cursor-pointer items-center gap-1 rounded-md px-1.5 typography-micro text-muted-foreground outline-none transition-colors hover:bg-interactive-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-[var(--interactive-focus-ring)]"
        >
          <Icon name={active?.icon ?? "hand"} className={cn(iconSizeClass, "flex-shrink-0")} aria-hidden="true" />
          <span className="max-w-[6rem] truncate">{modeLabel}</span>
          {sandbox === false ? (
            <Icon name="lock-unlock" data-run-mark="sandbox-off" className="h-3.5 w-3.5" aria-hidden="true" />
          ) : null}
          {autoAccept ? (
            <Icon
              name="shield-check"
              data-run-mark="auto-accept"
              className="h-3.5 w-3.5 text-[var(--status-warning)]"
              aria-hidden="true"
            />
          ) : null}
          <Icon name="arrow-down-s" className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-[260px]">
        <DropdownMenuLabel className="typography-meta text-muted-foreground">{modeTitle}</DropdownMenuLabel>
        <DropdownMenuRadioGroup
          value={mode ?? ""}
          onValueChange={(value) => {
            if (!modePending) void setMode(directory, value as ExecutionMode)
          }}
        >
          {EXECUTION_MODES.filter((option) => isPrimaryExecutionMode(option.value)).map(renderMode)}
          <DropdownMenuSeparator />
          {EXECUTION_MODES.filter((option) => !isPrimaryExecutionMode(option.value)).map(renderMode)}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        {sandbox === undefined ? (
          // Not read yet or the read failed: an unchecked box would claim it is off. Choosing it turns the sandbox on.
          <DropdownMenuItem
            data-run-setting="sandbox"
            disabled={sandboxPending}
            onSelect={() => void setSandbox(directory, true)}
          >
            {sandboxLabel}
          </DropdownMenuItem>
        ) : (
          <DropdownMenuCheckboxItem
            data-run-setting="sandbox"
            checked={sandbox}
            disabled={sandboxPending}
            onCheckedChange={(checked) => void setSandbox(directory, checked)}
          >
            <span className="pr-6">{sandboxLabel}</span>
          </DropdownMenuCheckboxItem>
        )}
        <DropdownMenuCheckboxItem
          data-run-setting="auto-accept"
          checked={autoAccept}
          onCheckedChange={() => onToggleAutoAccept()}
        >
          <span className="flex min-w-0 flex-col pr-6">
            <span>{autoAcceptLabel}</span>
            <span className="typography-micro text-muted-foreground">
              {t("chat.chatInput.permissionAutoAccept.scopeHint")}
            </span>
          </span>
        </DropdownMenuCheckboxItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
