import { Plug } from "lucide-react";
import type { McpDirectoryEntry } from "./mcp-directory";

const files = import.meta.glob<string>("./mcp-logos/*.{svg,png,ico}", {
  eager: true,
  query: "?url",
  import: "default",
});

const logos = new Map(
  Object.entries(files).map(([path, url]) => [
    path.slice("./mcp-logos/".length, path.lastIndexOf(".")),
    url,
  ]),
);

export function McpLogo({ entry }: { entry: McpDirectoryEntry | undefined }) {
  const src = entry && logos.get(entry.name);
  if (!src)
    return <Plug aria-hidden="true" className="size-ds-icon-lg shrink-0 text-fg-secondary" />;
  const tone = ["linear", "vercel", "sentry", "intercom"].includes(entry.name)
    ? "dark:grayscale dark:invert"
    : entry.name === "paypal"
      ? "dark:brightness-150"
      : "";
  return (
    <img
      alt=""
      draggable={false}
      src={src}
      className={`size-ds-icon-lg shrink-0 object-contain ${tone}`}
    />
  );
}
