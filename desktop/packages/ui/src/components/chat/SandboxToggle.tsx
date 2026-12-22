import React from "react"
import { Icon } from "@/components/icon/Icon"
import { cn } from "@/lib/utils"
import { useI18n } from "@/lib/i18n"
import { useDirectoryStore } from "@/stores/useDirectoryStore"
import { useSandboxStore } from "@/stores/useSandboxStore"
import { normalizeDirectoryKey } from "@/stores/utils/directoryKey"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"

interface SandboxToggleProps {
  className?: string
  iconSizeClass?: string
  /** When true, wraps the control in a tooltip (composer footer). */
  withTooltip?: boolean
  /** Print the state beside the icon. */
  showLabel?: boolean
}

export const SandboxToggle: React.FC<SandboxToggleProps> = ({
  className,
  iconSizeClass = "h-[18px] w-[18px]",
  withTooltip = true,
  showLabel = false,
}) => {
  const { t } = useI18n()
  const currentDirectory = useDirectoryStore((s) => s.currentDirectory)
  // Must match the key the store writes under (normalizeDirectoryKey), not a
  // plain trim — otherwise unnormalized paths (trailing slash, backslashes)
  // subscribe to a key the store never populates.
  const dirKey = normalizeDirectoryKey(currentDirectory)

  const sandbox = useSandboxStore((s) => s.sandboxByDirectory[dirKey])
  const pending = useSandboxStore((s) => s.pendingByDirectory[dirKey] === true)
  const loadSandbox = useSandboxStore((s) => s.loadSandbox)
  const setSandbox = useSandboxStore((s) => s.setSandbox)

  React.useEffect(() => {
    void loadSandbox(currentDirectory)
  }, [currentDirectory, loadSandbox])

  const isOn = sandbox === true
  // A state that was never read is not "off": name the control without claiming either.
  const label =
    sandbox === undefined
      ? t("chat.chatInput.sandbox.title")
      : t(isOn ? "chat.chatInput.sandbox.on" : "chat.chatInput.sandbox.off")
  // A failed read leaves the value unset (the store clears pending without
  // writing a state). Treat unknown as off and let the click write instead of
  // leaving the control disabled forever with no way to retry.
  const disabled = pending

  const button = (
    <button
      type="button"
      aria-label={label}
      // Native title remains as a fallback when the tooltip cannot attach (e.g. disabled).
      title={label}
      aria-pressed={isOn}
      disabled={disabled}
      onClick={() => {
        if (disabled) return
        void setSandbox(currentDirectory, !isOn)
      }}
      onMouseDown={(event) => {
        // Keep focus in the composer textarea when the control is interactive.
        if (!disabled) {
          event.preventDefault()
        }
      }}
      className={cn(
        "flex h-7 flex-shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground outline-none transition-colors",
        showLabel ? "gap-1 px-1.5 typography-micro" : "w-7",
        "hover:bg-interactive-hover hover:text-foreground",
        "focus-visible:ring-2 focus-visible:ring-[var(--interactive-focus-ring)]",
        "disabled:cursor-not-allowed disabled:opacity-50",
        isOn && "bg-interactive-selection text-[var(--status-info)] hover:text-[var(--status-info)]",
        className,
      )}
    >
      <Icon
        name={pending ? "loader-4" : isOn ? "shield-check" : "lock-unlock"}
        className={cn(iconSizeClass, "flex-shrink-0", pending && "animate-spin")}
      />
      {showLabel ? <span className="max-w-[9rem] truncate">{label}</span> : null}
    </button>
  )

  if (!withTooltip) {
    return button
  }

  // Disabled buttons do not receive pointer events, so wrap them so the tooltip
  // can still open and explain the current sandbox state while loading.
  const trigger = disabled ? (
    <span className="inline-flex" aria-disabled={true}>
      {button}
    </span>
  ) : (
    button
  )

  return (
    <Tooltip delayDuration={400}>
      <TooltipTrigger asChild>{trigger}</TooltipTrigger>
      <TooltipContent side="top" sideOffset={8}>
        {label}
      </TooltipContent>
    </Tooltip>
  )
}
