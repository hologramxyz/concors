import { useState, type ReactNode } from "react";
import { Bell, ChevronRight, ListTodo, Pencil, Search } from "lucide-react";
import type { TeamView } from "@concors/api-client";
import { api } from "@/auth/api";
import { describeAuthError } from "@/auth/auth-state";
import { CHECK_IN_PROMPT, CHECK_IN_TIMES, startersFor } from "./bot-starters";

type Bot = TeamView["bots"][number];

function Row({
  icon,
  title,
  detail,
  disabled,
  onClick,
}: {
  icon: ReactNode;
  title: string;
  detail: string;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <li>
      <button
        type="button"
        disabled={disabled}
        onClick={onClick}
        className="flex min-h-(--ds-size-touch) w-full items-center gap-ds-3 rounded-ds-md px-ds-2 py-ds-2 text-left outline-none hover:bg-fill-hover focus-visible:ring-1 focus-visible:ring-focus disabled:opacity-(--ds-opacity-40)"
      >
        <span
          aria-hidden="true"
          className="flex size-(--ds-size-control) shrink-0 items-center justify-center rounded-ds-md bg-fill-control text-fg-secondary [&_svg]:size-ds-icon-md"
        >
          {icon}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-ui font-medium text-fg-primary">{title}</span>
          <span className="block truncate text-xs text-fg-secondary">{detail}</span>
        </span>
        <ChevronRight aria-hidden="true" className="size-ds-icon-sm shrink-0 text-fg-tertiary" />
      </button>
    </li>
  );
}

/**
 * Under a new bot's opening messages, until the person writes: what it can be put to work on.
 * The two pieces of work are sent as the person's message; the check-in saves two weekday
 * automations in this DM; "Type your own" hands over to the composer.
 */
export function BotStartersCard({
  bot,
  teamId,
  roomId,
  disabled,
  onSend,
  onType,
}: {
  bot: Bot;
  teamId: string;
  roomId: string;
  disabled: boolean;
  onSend: (prompt: string) => void;
  onType: () => void;
}) {
  const [first, second] = startersFor(bot.role);
  const [scheduling, setScheduling] = useState<"idle" | "busy" | "done">("idle");
  const [error, setError] = useState("");
  const checkIn = async () => {
    setScheduling("busy");
    setError("");
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    try {
      for (const time of CHECK_IN_TIMES)
        await api.changeTeamAutomation(teamId, roomId, {
          kind: "save",
          name: "Check-in " + time,
          prompt: CHECK_IN_PROMPT,
          trigger: { kind: "weekly", days: [1, 2, 3, 4, 5], time, timezone },
        });
      setScheduling("done");
    } catch (cause) {
      setError(describeAuthError(cause));
      setScheduling("idle");
    }
  };
  return (
    <section
      aria-label={"Put " + bot.name + " to work"}
      data-bot-starters=""
      className="mt-ds-4 ml-ds-8 rounded-ds-lg bg-surface-raised p-ds-2"
    >
      <h3 className="px-ds-2 pt-ds-1 pb-ds-2 text-ui font-medium">Put {bot.name} to work</h3>
      <ul className="grid gap-ds-1">
        <Row
          icon={<Search />}
          title={first.title}
          detail={first.detail}
          disabled={disabled}
          onClick={() => onSend(first.prompt)}
        />
        <Row
          icon={<ListTodo />}
          title={second.title}
          detail={second.detail}
          disabled={disabled}
          onClick={() => onSend(second.prompt)}
        />
        <Row
          icon={<Bell />}
          title={scheduling === "done" ? "Checking in twice daily" : "Check in twice daily"}
          detail={
            scheduling === "done"
              ? "Weekdays at 9:00 and 17:00. Change it in Bot settings."
              : "Weekdays at 9:00 and 17:00 your time"
          }
          disabled={disabled || scheduling !== "idle"}
          onClick={() => void checkIn()}
        />
        <Row
          icon={<Pencil />}
          title="Type your own"
          detail="Write what you want in the message box"
          disabled={false}
          onClick={onType}
        />
      </ul>
      {error && (
        <p role="alert" className="px-ds-2 pt-ds-2 text-xs text-status-danger">
          {error}
        </p>
      )}
    </section>
  );
}
