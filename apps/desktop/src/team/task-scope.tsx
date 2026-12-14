import { UserRound, Users } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { useTeam } from "./state";

/** Switching boards changes which work is visible. Board/List only changes its layout. */
export function TaskScope() {
  const { team, go, place } = useTeam();
  if (!team) return null;
  if (place.solo)
    return (
      <Button variant="ghost" size="sm" aria-label="Personal tasks" onClick={() => go("personal")}>
        <UserRound />
        Personal
      </Button>
    );
  return (
    <div role="group" aria-label="Task visibility" className="mr-1 flex rounded-lg bg-muted p-0.5">
      {(["personal", "tasks"] as const).map((key) => {
        const mine = key === "personal";
        const selected = place.section === key;
        const label = mine ? "Personal tasks" : "Team board";
        return (
          <Button
            type="button"
            key={key}
            size="sm"
            variant="ghost"
            aria-label={label}
            title={mine ? "Only you" : team.name}
            aria-pressed={selected}
            className={cn("h-7 px-2", selected ? "bg-card shadow-xs" : "text-muted-foreground")}
            onClick={() => go(key)}
          >
            {mine ? <UserRound /> : <Users />}
            <span className="hidden sm:inline">{mine ? "Personal" : "Team board"}</span>
          </Button>
        );
      })}
    </div>
  );
}
