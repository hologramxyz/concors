import { Cpu } from "lucide-react";
import { AntigravityIcon } from "@/agents/antigravity-icon";
import { ClaudeIcon } from "@/agents/paseo/claude-icon";
import { CodexIcon } from "@/agents/paseo/codex-icon";

/** Provider logo for a managed bot model ID (e.g. `openai/gpt-6.2-sol`), matching unified chat. */
export function ModelLogo({ model, size = 14 }: { model: string; size?: number }) {
  const lower = model.toLowerCase();
  const provider = lower.split("/")[0] ?? "";
  if (provider === "openai" || lower.includes("gpt") || lower.includes("codex")) {
    return <CodexIcon size={size} />;
  }
  if (provider === "anthropic" || lower.includes("claude")) {
    return <ClaudeIcon size={size} />;
  }
  if (provider === "google" || lower.includes("gemini")) {
    return <AntigravityIcon size={size} />;
  }
  return <Cpu size={size} className="shrink-0" aria-hidden="true" />;
}
