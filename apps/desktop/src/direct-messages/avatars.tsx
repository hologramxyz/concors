import type { DmMember } from "@concors/api-client";
import { BotCharacter } from "@/bots/bot-character";
import { botLook, memberLook } from "@/bots/character";
import { useBots } from "@/bots/use-bots";
import { initial } from "@/team/access";
import { cn } from "cn";

/**
 * A member's face, as the rest of the app draws them: a person as the round initial the Share
 * dialog and workspace header use, a bot as its character, a little wider than a face so it reads
 * at the same height. A bot on the machine in view wears what it wears there; any other, what its
 * owner's app sent with it.
 */
export function MemberAvatar({
  member,
  size = 20,
  live = false,
  className,
}: {
  member: Pick<DmMember, "kind" | "name" | "color"> & { botId?: string | undefined };
  size?: number;
  /** A bot's message: its eyes follow the pointer and blink. */
  live?: boolean;
  className?: string;
}) {
  const local = useBots().find((bot) => member.botId && bot.id === member.botId);
  if (member.kind === "bot")
    return (
      <span className={cn("inline-flex shrink-0 items-center", className)}>
        <BotCharacter
          look={local ? botLook(local) : memberLook(member)}
          width={Math.round(size * 1.25)}
          live={live}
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
  size = 18,
}: {
  members: readonly DmMember[];
  size?: number;
}) {
  const shown = members.slice(0, 2);
  if (!shown.length) return <span className="shrink-0" style={{ width: size, height: size }} />;
  return (
    <span className="flex shrink-0 items-center -space-x-1" aria-hidden="true">
      {shown.map((member) => (
        <MemberAvatar key={member.id} member={member} size={size} className="ring-2 ring-sidebar" />
      ))}
    </span>
  );
}
