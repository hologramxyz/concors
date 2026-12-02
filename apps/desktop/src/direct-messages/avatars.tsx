import type { DmMember } from "@concors/api-client";
import { botColor } from "./model";
import { BotTile } from "@/bots/bot-tile";
import { initial } from "@/team/access";
import { cn } from "cn";

/**
 * A member's face, as the rest of the app draws them: a person as the round initial the Share
 * dialog and workspace header use, a bot as its square tile in its colour. Round is a person,
 * square is a bot, everywhere.
 */
export function MemberAvatar({
  member,
  size = 20,
  className,
}: {
  member: Pick<DmMember, "kind" | "name" | "color">;
  size?: number;
  className?: string;
}) {
  if (member.kind === "bot")
    return (
      <span className={cn("inline-flex shrink-0", className)}>
        <BotTile
          bot={{ name: member.name, color: botColor(member.color), provider: "" }}
          size={size}
          badge={false}
        />
      </span>
    );
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-full bg-muted font-semibold text-foreground",
        className,
      )}
      style={{ width: size, height: size, fontSize: Math.round(size * 0.5) }}
    >
      {initial(member.name)}
    </span>
  );
}

/** Up to two faces, overlapping, for a conversation's row; one for a conversation with one. */
export function MemberStack({
  members,
  size = 20,
}: {
  members: readonly DmMember[];
  size?: number;
}) {
  const shown = members.slice(0, 2);
  if (!shown.length) return <span className="shrink-0" style={{ width: size, height: size }} />;
  return (
    <span className="flex shrink-0 items-center -space-x-1.5" aria-hidden="true">
      {shown.map((member) => (
        <MemberAvatar
          key={member.id}
          member={member}
          size={shown.length > 1 ? size - 2 : size}
          className="ring-2 ring-sidebar"
        />
      ))}
    </span>
  );
}
