import type { AgentInfo } from "@concors/protocol";
import { Shield, ShieldOff } from "lucide-react";
import { ControlPicker } from "./control-picker";

export function AgentModePicker({
  agent,
  fallback,
  disabled,
  onSelect,
}: {
  agent: AgentInfo;
  fallback?: AgentInfo["controls"];
  disabled: boolean;
  onSelect: (mode: string) => void;
}) {
  if ((agent.engine ?? agent.provider) === "codex") return null;
  const controls = agent.controls ?? fallback;
  if (!controls?.modes.length) return null;
  const selected = controls.modes.find((mode) => mode.id === agent.settings?.nativeMode);
  const value = selected?.id ?? controls.currentMode ?? "";
  return (
    <ControlPicker
      label="Agent mode"
      showValue
      value={value}
      icon={
        value === "bypassPermissions" ? (
          <ShieldOff className="size-ds-icon-sm text-status-warning-mark" />
        ) : (
          <Shield className="size-ds-icon-sm" />
        )
      }
      disabled={disabled || !agent.controls}
      dimWhenDisabled
      options={controls.modes}
      onSelect={onSelect}
    />
  );
}
