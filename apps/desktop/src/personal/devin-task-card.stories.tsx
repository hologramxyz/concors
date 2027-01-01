import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";
import { storyTeam } from "@/team/story-fixtures";
import { TeamContext } from "@/team/state";
import { DevinTaskCard } from "./devin-task-card";
import { connectedTasks, devinTasks, grokTasks } from "./devin-tasks";

const meta: Meta = { title: "Personal/Connected bot tasks", parameters: { layout: "fullscreen" } };
export default meta;

const at = (minutes: number) => new Date(Date.parse("2026-12-20T10:00:00Z") - minutes * 60_000);
const now = at(0).getTime();
const bot = (id: string, name: string, externalProvider: "devin" | "grok-bot") =>
  ({ id, name, appearance: null, externalProvider }) as never;
const bots = [
  bot("devin", "engineer", "devin"),
  bot("grok", "writer", "grok-bot"),
  // Connected by its own prompt: no key, so its work is known by the messages sent to it.
  bot("prompt", "helper", "devin"),
];
const rows = connectedTasks(
  devinTasks(
    [
      {
        id: "devin-a",
        botId: "devin",
        title: "Fix the flaky sign-in test",
        url: "https://app.devin.ai/sessions/a",
        stage: "Working",
        updatedAt: at(4).toISOString(),
      },
      {
        id: "devin-b",
        botId: "devin",
        title: "Upgrade the payments SDK",
        url: "https://app.devin.ai/sessions/b",
        stage: "Needs you",
        updatedAt: at(26).toISOString(),
      },
    ],
    bots,
  ),
  grokTasks(
    [
      {
        id: "grok-a",
        botId: "grok",
        roomId: "room-writer",
        title: "Draft the launch post for the new Tasks list",
        stage: "Working",
        updatedAt: at(2).toISOString(),
      },
      {
        id: "prompt-a",
        botId: "prompt",
        provider: "devin",
        roomId: "room-helper",
        title: "@helper Add a retry to the export job",
        stage: "Working",
        updatedAt: at(1).toISOString(),
      },
      {
        id: "grok-b",
        botId: "grok",
        roomId: "room-writer",
        title: "Summarize this week's customer replies",
        stage: "Done",
        updatedAt: at(180).toISOString(),
      },
      {
        id: "grok-c",
        // The bot was removed since: the row keeps the service's name.
        botId: "gone",
        roomId: "room-gone",
        title: "A long request that runs past the width of its row so the title has to end early",
        stage: "Done",
        updatedAt: at(1500).toISOString(),
      },
    ],
    bots,
  ),
);
const shown = { Agent: true, Project: true, Machine: true, Age: true, Summary: true };

function Rows({ list }: { list: boolean }) {
  const [opened, setOpened] = useState("");
  return (
    <TeamContext.Provider
      value={
        {
          ...storyTeam(),
          goSolo: (section: string, room?: string) => setOpened(section + " " + room),
        } as never
      }
    >
      <main className="mx-auto grid w-full max-w-6xl gap-ds-4 p-ds-6">
        <h1 className="ds-page-title">Connected bot tasks</h1>
        <div
          className={
            list
              ? "@container grid gap-ds-3"
              : "grid items-start gap-ds-4 md:grid-cols-2 xl:grid-cols-4"
          }
        >
          {rows.map((task) => (
            <DevinTaskCard key={task.id} task={task} properties={shown} list={list} now={now} />
          ))}
        </div>
        <output className="text-ui text-fg-secondary">{opened && "Opened " + opened}</output>
      </main>
    </TeamContext.Provider>
  );
}

export const List: StoryObj = {
  render: () => <Rows list />,
  play: async ({ canvas, userEvent }) => {
    // Devin's rows leave Concors and say so. Grok's open the chat it answers in.
    await expect(
      canvas.getByRole("button", { name: /^Open in Devin engineer Fix the flaky sign-in test/ }),
    ).toBeVisible();
    await expect(canvas.getByText("Waiting for you in Devin")).toBeVisible();
    await expect(canvas.getAllByText("writer")).toHaveLength(2);
    await expect(canvas.getByText("Grok Bot")).toBeVisible();
    await userEvent.click(
      canvas.getByRole("button", {
        name: /^Open chat writer Draft the launch post for the new Tasks list/,
      }),
    );
    await expect(canvas.getByText("Opened room room-writer")).toBeVisible();
    // A Devin with no key has no session to leave for: its row opens its chat too.
    await userEvent.click(
      canvas.getByRole("button", { name: /^Open chat helper Add a retry to the export job/ }),
    );
    await expect(canvas.getByText("Opened room room-helper")).toBeVisible();
  },
};
export const Board: StoryObj = { render: () => <Rows list={false} /> };
