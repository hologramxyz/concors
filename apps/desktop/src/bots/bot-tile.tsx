import type { Bot } from "@concors/protocol";
import { ProviderIcon } from "@/agents/provider-icon";
import { projectInitial } from "@/workspace/project-initial";

/**
 * A bot's picture: its first letter on a square of its colour, which comes from the terminal
 * palette the theme already defines, with the harness it runs with in the corner. Sized and
 * rounded like a workspace's tile, so the two read as the same kind of thing.
 */
export function BotTile({
  bot,
  size = 20,
  badge = true,
}: {
  bot: Pick<Bot, "name" | "color" | "provider">;
  /** Pixels; sidebar rows use 20, like a workspace's tile. */
  size?: number;
  badge?: boolean;
}) {
  const radius = `min(var(--radius-sm), ${size * 0.15}px)`;
  return (
    <span
      aria-hidden="true"
      data-bot-tile={bot.color}
      className="relative flex shrink-0 items-center justify-center font-semibold"
      style={{
        width: size,
        height: size,
        borderRadius: radius,
        background: `var(--terminal-${bot.color})`,
        color: "var(--background)",
        fontSize: Math.round(size * 0.6),
      }}
    >
      <span className="[text-box:trim-both_cap_alphabetic]">{projectInitial(bot.name)}</span>
      {badge && (
        <span
          className="absolute -right-1 -bottom-1 flex items-center justify-center rounded-full bg-sidebar text-sidebar-foreground"
          style={{ width: size * 0.55, height: size * 0.55 }}
        >
          <ProviderIcon provider={bot.provider} size={Math.round(size * 0.4)} />
        </span>
      )}
    </span>
  );
}
