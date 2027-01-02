import type { TeamView } from "@concors/api-client";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";

import { ChannelSettingsDialog } from "./channel-settings";
import { TeamContext } from "./state";
import { ids, storyTeam, view } from "./story-fixtures";

const meta: Meta = { title: "Team/Channel settings" };
export default meta;
type Story = StoryObj;

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [bot] = view.bots;
const [design] = view.rooms.filter((r) => r.id === ids.design);
if (!bot || !design) throw new Error("The story fixtures lost their bot or design channel");
const room = (people: string[], bots: string[]): TeamView["rooms"][number] => ({
  ...design,
  name: "ux",
  people,
  bots,
});

function Members({
  data,
  tab = "members",
  externalChannels = false,
}: {
  data: TeamView;
  tab?: "members" | "add";
  externalChannels?: boolean;
}) {
  const base = storyTeam({ current: ids.design });
  const team = externalChannels
    ? {
        ...base,
        home: {
          ...base.home,
          data: base.home.data && { ...base.home.data, externalChannels },
        },
      }
    : base;
  return (
    <TeamContext.Provider value={{ ...team, data: { ...team.data, data } }}>
      <ChannelSettingsDialog
        teamId={uuid(100)}
        room={data.rooms[0] ?? room([], [])}
        view={data}
        initialTab={tab}
        notif="all"
        onNotif={fn()}
        onClose={fn()}
      />
    </TeamContext.Provider>
  );
}

const few: TeamView = {
  ...view,
  rooms: [room([ids.sam, ids.ana, ids.you], [ids.bot])],
};

const names = [
  "Noor Haddad",
  "Jonas Weber",
  "Mei Tanaka",
  "Tomás Rivera",
  "Priya Raman",
  "Elias Lindqvist",
  "Maximiliana Featherstonehaugh-Worthington of the Platform Reliability Group",
  "Kofi Mensah",
  "Lena Novak",
];
const more = names.map((name, i) => ({ id: uuid(200 + i), name, image: null }));
const moreBots = ["relay", "ledger"].map((name, i) => ({
  ...bot,
  id: uuid(300 + i),
  name,
  role: i ? "" : "Answers support questions from the docs and files a task when it cannot",
  model: i ? "anthropic/claude-sonnet-4-5" : bot.model,
}));
const many: TeamView = {
  ...view,
  members: [...view.members, ...more],
  bots: [...view.bots, ...moreBots],
  rooms: [
    room(
      [...view.members, ...more].map((m) => m.id),
      [bot.id, ...moreBots.map((b) => b.id)],
    ),
  ],
};

const dialog = () => within(document.body).findByRole("dialog");

/** A short list: grouped rows, no search. */
export const MembersFew: Story = {
  render: () => <Members data={few} />,
  play: async () => {
    const panel = within(await dialog());
    await expect(panel.getByRole("tab", { name: "Members 4" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(panel.queryByRole("searchbox")).toBeNull();
    // Nothing left to add is said in place, not behind a button.
    await expect(panel.queryByRole("button", { name: "Add people or bots" })).toBeNull();
    await waitFor(() => expect(panel.getByText("Everyone who can join is here")).toBeVisible());
    await expect(panel.getByRole("region", { name: "People 3" })).toBeVisible();
    await expect(panel.getByRole("region", { name: "Bots 1" })).toBeVisible();
    // You first, then by name.
    const people = within(panel.getByRole("region", { name: "People 3" })).getAllByRole("listitem");
    await expect(people.map((row) => row.textContent)).toEqual([
      "Riley ParkYouOwner",
      "Ana Lima",
      "Sam Okafor",
    ]);
  },
};

/** A long list scrolls under a search field that filters people and bots. */
export const MembersMany: Story = {
  render: () => <Members data={many} />,
  play: async () => {
    const panel = within(await dialog());
    const search = panel.getByRole("searchbox", { name: "Find members" });
    await userEvent.type(search, "le");
    await expect(panel.getByRole("region", { name: "People 2" })).toBeVisible();
    await expect(panel.getByRole("region", { name: "Bots 1" })).toHaveTextContent("@ledger");
    await userEvent.clear(search);
    await userEvent.type(search, "zzz");
    await expect(panel.getByText("No one matches “zzz”")).toBeVisible();
    await expect(panel.queryByRole("region")).toBeNull();
    await userEvent.clear(search);
    await expect(panel.getByRole("region", { name: "People 12" })).toBeVisible();
  },
};

const fresh: TeamView = {
  ...many,
  rooms: [room([ids.you], [])],
};

/** Adding happens in the same window: pick from who is not here yet, then add them together. */
export const Adding: Story = {
  render: () => <Members data={fresh} />,
  play: async () => {
    const panel = within(await dialog());
    await waitFor(() => expect(panel.getByRole("region", { name: "People 1" })).toBeVisible());
    await userEvent.click(panel.getByRole("button", { name: "Add people or bots" }));
    await expect(panel.getByRole("heading", { name: "Add people or bots" })).toBeVisible();
    const add = panel.getByRole("button", { name: "Add" });
    await expect(add).toBeDisabled();
    await userEvent.click(panel.getByRole("checkbox", { name: /Ana Lima/ }));
    await userEvent.type(
      panel.getByRole("searchbox", { name: "Find people or bots" }),
      "@scout{Enter}",
    );
    // Enter in the search adds no one, and a bot is found by its handle.
    // The pick stays in view beside the match, so "Add 2" counts no one out of sight.
    await expect(panel.getByRole("checkbox", { name: /Ana Lima/ })).toBeChecked();
    await userEvent.click(panel.getByRole("checkbox", { name: /@scout/ }));
    await expect(panel.getByRole("button", { name: "Add 2" })).toBeEnabled();
    // A look at About keeps the picks.
    await userEvent.click(panel.getByRole("tab", { name: "About" }));
    await userEvent.click(panel.getByRole("tab", { name: /Members/ }));
    await expect(panel.getByRole("button", { name: "Add 2" })).toBeEnabled();
    await userEvent.click(panel.getByRole("button", { name: "Cancel" }));
    await expect(panel.getByRole("region", { name: "People 1" })).toBeVisible();
    await expect(panel.queryByRole("checkbox")).toBeNull();
  },
};

/** The header's add button opens straight on the picker. */
export const AddingFromHeader: Story = {
  render: () => <Members data={fresh} tab="add" />,
  play: async () => {
    const panel = within(await dialog());
    await waitFor(() =>
      expect(panel.getByRole("heading", { name: "Add people or bots" })).toBeVisible(),
    );
    // Cancel holds: coming back from About does not reopen the picker.
    await userEvent.click(panel.getByRole("button", { name: "Cancel" }));
    await userEvent.click(panel.getByRole("tab", { name: "About" }));
    await userEvent.click(panel.getByRole("tab", { name: /Members/ }));
    await expect(panel.queryByRole("checkbox")).toBeNull();
  },
};

const mine = {
  ...bot,
  id: uuid(400),
  name: "grok",
  role: "",
  externalProvider: "grok-bot" as const,
};
const theirs = {
  ...bot,
  id: uuid(401),
  name: "devin",
  role: "",
  owner: ids.sam,
  externalProvider: "devin" as const,
};
const connected: TeamView = {
  ...view,
  bots: [bot, mine, theirs],
  rooms: [room([ids.you, ids.sam], [bot.id, mine.id, theirs.id])],
};

/** A connected bot names its provider, and only its owner can take it out of the channel. */
export const ConnectedBots: Story = {
  render: () => <Members data={connected} externalChannels />,
  play: async () => {
    const panel = within(await dialog());
    await waitFor(() => expect(panel.getByRole("region", { name: "Bots 3" })).toBeVisible());
    await expect(panel.getByText("Grok Bot")).toBeVisible();
    await expect(
      panel.getByRole("button", { name: "Remove @grok from this channel" }),
    ).toBeVisible();
    await expect(panel.getAllByRole("button", { name: /^Remove @/ })).toHaveLength(1);
  },
};

/** The owner is offered their connected bot; a teammate's is not on the list. */
export const AddingConnectedBot: Story = {
  render: () => (
    <Members
      data={{ ...connected, rooms: [room([ids.you, ids.sam], [bot.id])] }}
      tab="add"
      externalChannels
    />
  ),
  play: async () => {
    const panel = within(await dialog());
    await waitFor(() => expect(panel.getByRole("checkbox", { name: /@grok/ })).toBeVisible());
    await expect(panel.queryByRole("checkbox", { name: /@devin/ })).toBeNull();
  },
};
