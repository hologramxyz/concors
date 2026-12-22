import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, waitFor, within } from "storybook/test";
import type { DaemonConnection } from "@concors/daemon-client";
import { PERSONAL_BOTS_CAPABILITY } from "@concors/protocol";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { CompactLayoutContext } from "@/components/compact-layout";
import { BotDock } from "./bot-dock";
import { TeamContext } from "./state";
import { ids, storyTeam } from "./story-fixtures";

const meta: Meta = { title: "Team/Bot dock", parameters: { layout: "fullscreen" } };
export default meta;

const openBot = fn();
const createPrivate = fn();

const names = ["Scout", "Writer", "Editor", "Reviewer", "Indexer"];

function Example({ compact = false, empty = false, bots: only = names }) {
  const state = storyTeam();
  const view = state.data.data;
  const sample = view?.bots[0];
  if (!view || !sample || !state.home.data) throw new Error("Missing bot fixture");
  const bots = empty
    ? []
    : only.map((name) => ({
        ...sample,
        id: name,
        name,
        canDm: name !== "Indexer",
      }));
  const rooms = bots.map(({ id, name }) => ({
    id: "dm-" + id,
    kind: "dm" as const,
    topic: "",
    description: "",
    visibility: "private" as const,
    name,
    people: [ids.you],
    bots: [id],
    lastAt: name === "Editor" ? "2026-12-20T15:35:00.000Z" : null,
  }));
  return (
    <TeamContext.Provider
      value={{
        ...state,
        go: openBot,
        goSolo: createPrivate,
        home: { ...state.home, data: { ...state.home.data, personalSpaceId: null } },
        data: { ...state.data, data: { ...view, bots, rooms } },
      }}
    >
      <CompactLayoutContext.Provider value={compact}>
        <div className="relative flex h-dvh justify-end bg-canvas p-ds-2">
          <BotDock machine="local" workspace={null} canEdit onStartChat={fn()} />
        </div>
      </CompactLayoutContext.Provider>
    </TeamContext.Provider>
  );
}

// Every face and the count stay inside the launcher's circle; the faces also once grown by the
// hover's 5%, which scales them about the circle's centre.
async function expectInside(launcher: HTMLElement) {
  const circle = launcher.getBoundingClientRect();
  const radius = circle.width / 2;
  const centre = { x: circle.left + radius, y: circle.top + radius };
  const marks = launcher.querySelectorAll("[data-bot-avatar], [data-bot-count] > span");
  for (const mark of marks) {
    const box = mark.getBoundingClientRect();
    // A face is round and a count is a pill: measure from the centre of each end's circle.
    const end = box.height / 2;
    const reach = Math.max(
      ...[box.left + end, box.right - end].map((x) =>
        Math.hypot(x - centre.x, box.top + end - centre.y),
      ),
    );
    const grown = mark.matches("[data-bot-avatar]") ? 1.05 : 1;
    await expect((reach + end) * grown).toBeLessThanOrEqual(radius + 0.5);
  }
}

export const Directory: StoryObj = {
  render: () => <Example />,
  play: async ({ canvas, userEvent }) => {
    // One launcher made of two faces, the unread one in front, and a count of the other bots.
    const launcher = canvas.getByRole("button", { name: "Open bot chats" });
    await expect(launcher).toHaveAccessibleDescription("Editor has unread messages");
    await expect(canvas.queryByRole("button", { name: /^Open chat with/ })).toBeNull();
    const faces = launcher.querySelectorAll("[data-bot-character]");
    // Drawn back to front, so the front face comes last in the document.
    await expect(
      [...faces].map((face) => face.getAttribute("data-bot-character")).reverse(),
    ).toEqual(["Editor", "Scout"]);
    await expect(launcher.querySelector("[data-bot-count]")?.getAttribute("data-bot-count")).toBe(
      "+2",
    );
    await expectInside(launcher);
    await userEvent.click(launcher);
    await waitFor(() => expect(canvas.getByText("Bots", { exact: true })).toBeVisible());
    await expect(canvas.queryByText("Indexer")).toBeNull();
    const search = canvas.getByRole("searchbox", { name: "Search bots" });
    await userEvent.type(search, "edit");
    await expect(canvas.getByRole("button", { name: "Editor" })).toHaveAccessibleDescription(
      "Unread",
    );
    await expect(canvas.queryByText("Writer")).toBeNull();
    await userEvent.clear(search);
  },
};

export const TwoBots: StoryObj = {
  render: () => <Example bots={["Scout", "Writer"]} />,
  play: async ({ canvas }) => {
    // Two bots are both faces, with no count.
    const launcher = canvas.getByRole("button", { name: "Open bot chats" });
    await expect(launcher.querySelectorAll("[data-bot-character]")).toHaveLength(2);
    await expect(launcher.querySelector("[data-bot-count]")).toBeNull();
    await expectInside(launcher);
  },
};

export const ManyBots: StoryObj = {
  render: () => (
    <Example bots={Array.from({ length: 14 }, (_, index) => "Bot " + String(index + 1))} />
  ),
  play: async ({ canvas }) => {
    // A two-digit count still fits inside the circle.
    const launcher = canvas.getByRole("button", { name: "Open bot chats" });
    await expect(launcher.querySelector("[data-bot-count]")?.getAttribute("data-bot-count")).toBe(
      "+12",
    );
    await expectInside(launcher);
  },
};

export const FirstBot: StoryObj = {
  render: () => <Example empty />,
  play: async ({ canvas, userEvent }) => {
    // No faces to show yet, so the launcher keeps the generic bot icon.
    const launcher = canvas.getByRole("button", { name: "Open bot chats" });
    await expect(launcher.querySelector("[data-bot-avatar]")).toBeNull();
    await expect(launcher.querySelector("svg")).not.toBeNull();
    await userEvent.click(launcher);
    await waitFor(() => expect(canvas.getByText("No bots yet")).toBeVisible());
    await userEvent.click(canvas.getByRole("button", { name: "New bot" }));
    await expect(createPrivate).toHaveBeenCalledWith("bot");
    await waitFor(() =>
      expect(canvas.getByRole("button", { name: "Open bot chats" })).toBeVisible(),
    );
  },
};

export const Compact: StoryObj = {
  render: () => <Example compact />,
  play: async ({ canvas, userEvent }) => {
    const launcher = canvas.getByRole("button", { name: "Open bot chats" });
    await expect(launcher.querySelectorAll("[data-bot-character]")).toHaveLength(2);
    await expect(launcher.querySelector("[data-bot-count]")?.getAttribute("data-bot-count")).toBe(
      "+2",
    );
    await expectInside(launcher);
    await userEvent.click(launcher);
    const directory = within(await screen.findByRole("dialog", { name: "Bots" }));
    await userEvent.click(directory.getByRole("button", { name: "Scout" }));
    await expect(openBot).toHaveBeenCalledWith("room", "dm-Scout");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  },
};

export const LocalOnly: StoryObj = {
  render: () => {
    const state = storyTeam();
    const connection = {
      state: { status: "ready", daemon: { capabilities: [PERSONAL_BOTS_CAPABILITY] } },
    } as unknown as DaemonConnection;
    return (
      <TeamContext.Provider
        value={{
          ...state,
          user: null,
          team: undefined,
          activeTeam: undefined,
          personal: { ...state.personal, available: true },
          goSolo: createPrivate,
        }}
      >
        <TerminalConnectionContext.Provider value={connection}>
          <div className="relative h-dvh bg-canvas">
            <BotDock machine="local" workspace={null} canEdit onStartChat={fn()} />
          </div>
        </TerminalConnectionContext.Provider>
      </TeamContext.Provider>
    );
  },
  play: async ({ canvas, userEvent }) => {
    createPrivate.mockClear();
    await userEvent.click(canvas.getByRole("button", { name: "Open bot chats" }));
    await userEvent.click(canvas.getByRole("button", { name: "New bot" }));
    await expect(createPrivate).toHaveBeenCalledWith("bot");
  },
};

export const SameName: StoryObj = {
  render: () => {
    const state = storyTeam();
    return (
      <TeamContext.Provider
        value={{
          ...state,
          solo: { id: "private", owner: ids.you, name: "Personal" },
          soloData: state.data,
        }}
      >
        <div className="relative h-dvh bg-canvas">
          <BotDock machine="local" workspace={null} canEdit onStartChat={fn()} />
        </div>
      </TeamContext.Provider>
    );
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Open bot chats" }));
    await waitFor(() =>
      expect(canvas.getByRole("button", { name: "scout Personal" })).toBeVisible(),
    );
    await expect(canvas.getByRole("button", { name: "scout Northwind" })).toBeVisible();
  },
};
