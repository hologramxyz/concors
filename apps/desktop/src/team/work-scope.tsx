import { Bot, UserRound, Users } from "lucide-react";
import { PageMenu, type PageOption } from "@/components/page-menu";
import { useTeam } from "./state";

/** A team selection also changes the active team for the sidebar and its conversations. */
export function WorkScope({ page }: { page: "tasks" | "artifacts" }) {
  const { home, user, team, place, soloData, go, goSolo, switchTeam } = useTeam();
  const tasks = page === "tasks";
  const bots = tasks && place.section === "tasks" && place.solo;
  const shared = place.section === page && !place.solo && team;
  const value = bots ? "bots" : shared ? shared.id : "personal";
  const options: PageOption[] = [
    {
      value: "personal",
      label: "Personal",
      icon: <UserRound />,
      description: tasks ? "Your agent chats" : "Your previews and bot notes",
    },
  ];
  if (tasks && (bots || soloData.data?.tasks.length))
    options.push({
      value: "bots",
      label: "Bot tasks",
      icon: <Bot />,
      description: "Tasks with your personal bots",
    });
  if (user)
    for (const membership of home.data?.teams ?? [])
      options.push({
        value: membership.id,
        label: membership.name,
        icon: <Users />,
        description: tasks ? "Team board" : "Team artifacts",
      });
  return (
    <PageMenu
      label={tasks ? "Task board" : "Artifacts"}
      value={value}
      options={options}
      onChange={(next) => {
        if (next === value) return;
        if (next === "personal") return tasks ? go("personal") : goSolo("artifacts");
        if (next === "bots") return goSolo("tasks");
        switchTeam(next, page);
      }}
    />
  );
}
