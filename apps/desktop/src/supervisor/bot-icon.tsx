import type { ComponentProps } from "react";
import { BotAvatar } from "./bot-avatar";

/**
 * A Supervisor's avatar wherever a small mark is drawn (sidebar rows, chat rows, mentions, the
 * board). These stay still; only the large avatars animate.
 */
export function BotIcon(props: ComponentProps<typeof BotAvatar>) {
  return <BotAvatar role={props["aria-label"] ? "img" : undefined} {...props} />;
}

/** The original Supervisor's avatar, as an icon component for the navigation list. */
export function SupervisorIcon({ className }: { className?: string }) {
  return <BotAvatar shape="supervisor" className={className} aria-hidden="true" />;
}
