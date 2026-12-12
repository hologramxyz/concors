import { Cpu } from "lucide-react";
import anthropic from "./provider-logos/anthropic.svg";
import deepseek from "./provider-logos/deepseek-color.svg";
import google from "./provider-logos/google-color.svg";
import moonshot from "./provider-logos/moonshot.svg";
import openai from "./provider-logos/openai.svg";
import zai from "./provider-logos/zai.svg";

const logos = new Map([
  ["anthropic", anthropic],
  ["deepseek", deepseek],
  ["google", google],
  ["moonshotai", moonshot],
  ["openai", openai],
  ["z-ai", zai],
]);

// Prefer the OpenRouter provider ID. Older servers can also send a bare model name.
function logoFor(model: string) {
  const id = model.toLowerCase();
  const slash = id.indexOf("/");
  if (slash !== -1) return logos.get(id.slice(0, slash));
  if (id.startsWith("gpt") || id.startsWith("codex")) return openai;
  if (id.startsWith("claude")) return anthropic;
  if (id.startsWith("gemini")) return google;
  if (id.startsWith("deepseek")) return deepseek;
  if (id.startsWith("kimi")) return moonshot;
  if (id.startsWith("glm")) return zai;
  return logos.get(id);
}

export function ModelLogo({ model, size = 14 }: { model: string; size?: number }) {
  const logo = logoFor(model);
  if (!logo) return <Cpu size={size} className="shrink-0" aria-hidden="true" />;
  return (
    <img
      src={logo}
      alt=""
      draggable={false}
      width={size}
      height={size}
      className={logo === deepseek || logo === google ? "shrink-0" : "shrink-0 dark:invert"}
    />
  );
}
