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

function Example({ compact = false, empty = false }) {
  const state = storyTeam();
  const view = state.data.data;
  const sample = view?.bots[0];
  if (!view || !sample || !state.home.data) throw new Error("Missing bot fixture");
  const bots = empty
    ? []
    : ["Scout", "Writer", "Editor", "Reviewer", "Indexer"].map((name) => ({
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

export const Directory: StoryObj = {
  render: () => <Example />,
  play: async ({ canvas, userEvent }) => {
    const launcher = canvas.getByRole("button", { name: "Open bot chats" });
    await expect(launcher).not.toHaveAccessibleDescription("Unread");
    const shortcuts = canvas.getAllByRole("button", { name: /^Open chat with/ });
    await expect(shortcuts).toHaveLength(3);
    await expect(shortcuts[0]).toHaveAccessibleName("Open chat with Editor");
    await expect(shortcuts[0]).toHaveAccessibleDescription("Unread");
    await userEvent.click(launcher);
    await expect(canvas.getAllByRole("button", { name: /^Open chat with/ })).toHaveLength(3);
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

export const FirstBot: StoryObj = {
  render: () => <Example empty />,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Open bot chats" }));
    await waitFor(() => expect(canvas.getByText("No bots yet")).toBeVisible());
    await userEvent.click(canvas.getByRole("button", { name: "New bot" }));
    await waitFor(() => expect(screen.getByRole("dialog", { name: "New bot" })).toBeVisible(), {
      timeout: 5000,
    });
    await expect(createPrivate).not.toHaveBeenCalled();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull(), { timeout: 5000 });
    await waitFor(() =>
      expect(canvas.getByRole("button", { name: "Open bot chats" })).toBeVisible(),
    );
  },
};

export const Compact: StoryObj = {
  render: () => <Example compact />,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Open bot chats" }));
    const directory = within(await screen.findByRole("dialog", { name: "Bots" }));
    await userEvent.click(directory.getByRole("button", { name: "Scout" }));
    await expect(openBot).toHaveBeenCalledWith("room", "dm-Scout");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull(), { timeout: 5000 });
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
    await waitFor(() => expect(screen.getByRole("dialog", { name: "New bot" })).toBeVisible(), {
      timeout: 5000,
    });
    await expect(createPrivate).not.toHaveBeenCalled();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull(), { timeout: 5000 });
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
    await expect(
      canvas.getByRole("button", { name: "Open chat with scout (Personal)" }),
    ).toBeVisible();
    await expect(
      canvas.getByRole("button", { name: "Open chat with scout (Northwind)" }),
    ).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Open bot chats" }));
    await waitFor(() =>
      expect(canvas.getByRole("button", { name: "scout Personal" })).toBeVisible(),
    );
    await expect(canvas.getByRole("button", { name: "scout Northwind" })).toBeVisible();
  },
};
