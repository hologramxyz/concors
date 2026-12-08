import { useContext, type ReactNode } from "react";
import type { TaskStage, TeamView } from "@concors/api-client";
import { cn } from "cn";
import { CompactLayoutContext } from "@/components/compact-layout";
import { BotAvatar, PersonAvatar } from "./avatars";

/** A task's stage as Linear draws it: a dashed ring, a ring, a ring filling up, a check. */
export function StageIcon({ stage, className }: { stage: TaskStage; className?: string }) {
  const color = {
    backlog: "var(--muted-foreground)",
    todo: "var(--muted-foreground)",
    working: "#e0a92d",
    review: "#4cb782",
    done: "#7c83f2",
  }[stage];
  return (
    <svg aria-hidden="true" viewBox="0 0 14 14" className={cn("size-3.5 shrink-0", className)}>
      {stage === "done" ? (
        <>
          <circle cx="7" cy="7" r="6.25" fill={color} />
          <path
            d="m4.4 7.2 1.8 1.8 3.4-3.6"
            stroke="var(--background)"
            strokeWidth="1.5"
            fill="none"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </>
      ) : (
        <>
          <circle
            cx="7"
            cy="7"
            r="5.5"
            fill="none"
            stroke={color}
            strokeWidth="1.5"
            strokeDasharray={stage === "backlog" ? "2.2 2" : undefined}
          />
          {stage === "working" && <path d="M7 3.5a3.5 3.5 0 0 1 0 7z" fill={color} />}
          {stage === "review" && <path d="M7 3.5a3.5 3.5 0 1 1-3.5 3.5H7z" fill={color} />}
        </>
      )}
    </svg>
  );
}

/** The bar across the top of every team page, as the Supervisor's title bar. */
export function TeamHeader({
  icon,
  title,
  detail,
  phone = "shown",
  children,
}: {
  icon?: ReactNode;
  title: ReactNode;
  detail?: ReactNode;
  /** A conversation on the phone gives its header's room to the messages. */
  phone?: "shown" | "hidden";
  children?: ReactNode;
}) {
  // The phone's own header already names the page; here only the page's controls remain.
  const compact = useContext(CompactLayoutContext);
  if (compact && (!children || phone === "hidden")) return <h2 className="sr-only">{title}</h2>;
  return (
    <header className="flex min-h-11 shrink-0 items-center gap-2 border-b px-3 py-1.5 sm:px-4">
      {!compact && icon}
      <h2 className={compact ? "sr-only" : "min-w-0 truncate text-ui font-medium"}>{title}</h2>
      {detail && !compact && (
        <span className="min-w-0 truncate text-ui text-muted-foreground">{detail}</span>
      )}
      <span className="flex-1" />
      {children}
    </header>
  );
}

export function AuthorAvatar({
  author,
  size = 20,
}: {
  author: { kind: "bot" | "person"; id: string; name: string } | null;
  size?: number;
}) {
  if (!author) return <PersonAvatar id="?" name="?" size={size} />;
  return author.kind === "bot" ? (
    <BotAvatar name={author.name} size={size} />
  ) : (
    <PersonAvatar id={author.id} name={author.name} size={size} />
  );
}

/** Message text, with the people and bots it mentions picked out. */
export function MentionText({ text, view }: { text: string; view: TeamView }) {
  const names = new Set([
    ...view.bots.map((b) => b.name.toLowerCase()),
    ...view.members.map((m) => m.name.toLowerCase().split(/\s+/)[0] ?? ""),
  ]);
  const parts = text.split(/(@[\w-]+)/g);
  return (
    <>
      {parts.map((part, i) =>
        part.startsWith("@") && names.has(part.slice(1).toLowerCase()) ? (
          <span
            key={i}
            className="rounded bg-[color-mix(in_srgb,var(--link)_14%,transparent)] px-0.5 text-[var(--link)]"
          >
            {part}
          </span>
        ) : (
          part
        ),
      )}
    </>
  );
}
