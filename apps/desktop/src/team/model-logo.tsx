import { Cpu } from "lucide-react";
import { AntigravityIcon } from "@/agents/antigravity-icon";
import { ClaudeIcon } from "@/agents/paseo/claude-icon";
import { CodexIcon } from "@/agents/paseo/codex-icon";

/** Provider logo for a managed bot model ID (e.g. `openai/gpt-6.2-sol`), matching unified chat. */
export function ModelLogo({ model, size = 14 }: { model: string; size?: number }) {
  const lower = model.toLowerCase();
  const provider = lower.split("/")[0] ?? "";
  const mark =
    provider === "deepseek"
      ? ["D", "#3465ee"]
      : provider === "moonshotai"
        ? ["K", "#1d2436"]
        : provider === "z-ai"
          ? ["Z", "#7052cb"]
          : null;
  if (mark) {
    return (
      <span
        aria-hidden="true"
        className="inline-grid shrink-0 place-items-center rounded-[4px] font-sans font-bold text-white"
        style={{
          width: size,
          height: size,
          fontSize: size * 0.74,
          lineHeight: 1,
          background: mark[1],
        }}
      >
        {mark[0]}
      </span>
    );
  }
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
