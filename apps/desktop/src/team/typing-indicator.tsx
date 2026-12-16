import { useEffect, useState } from "react";
import type { TeamRoomView, TeamView } from "@concors/api-client";

/** Its height (h-5), kept above the composer whether or not anyone types. */
export const TYPING_LINE = "1.25rem";

export function TypingIndicator({
  typing,
  members,
  threadId,
  user,
}: {
  typing: TeamRoomView["typing"];
  members: TeamView["members"];
  threadId: string | null;
  user: string | null;
}) {
  // Expire locally as well, in case the next room poll never arrives.
  const [now, setNow] = useState(Date.now);
  const active = (typing ?? []).filter(
    (row) => row.threadId === threadId && row.userId !== user && Date.parse(row.expiresAt) > now,
  );
  const expires = Math.min(...active.map((row) => Date.parse(row.expiresAt)));
  useEffect(() => {
    if (!Number.isFinite(expires)) return;
    const timeout = setTimeout(() => setNow(Date.now()), Math.max(0, expires - Date.now()) + 10);
    return () => clearTimeout(timeout);
  }, [expires]);
  const names = active.flatMap(({ userId }) => {
    const member = members.find((m) => m.id === userId);
    return member ? [member.name] : [];
  });
  return (
    <div
      role="status"
      data-team-typing=""
      className="flex h-5 items-center gap-2 overflow-hidden px-1 text-xs text-muted-foreground"
    >
      {names.length > 0 && (
        <>
          <span aria-hidden="true" className="team-typing flex gap-1">
            <span />
            <span />
            <span />
          </span>
          <span className="truncate">
            {names.length > 2
              ? "Several people are typing"
              : names.join(" and ") + (names.length === 1 ? " is typing" : " are typing")}
          </span>
        </>
      )}
    </div>
  );
}
