import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, within } from "storybook/test";
import type { Access } from "./bot-sharing";
import { WhoHasAccess } from "./who-has-access";

const names = [
  "Pier",
  "Simone",
  "Dekid Wu",
  "Ana Ferreira",
  "Marcus Oyelaran-Whitfield",
  "Yuki",
  "Tomas",
];
const members = names.map((name) => ({ id: name, name, image: null }));

function Section({ access: first, peers = members }: { access: Access; peers?: typeof members }) {
  const [access, setAccess] = useState(first);
  return (
    <div className="w-[380px] max-w-full">
      <WhoHasAccess
        channels={access.who === "me" ? "own" : "team"}
        choose={{ team: "Holo", access, peers, everyone: true, onChange: setAccess }}
        note={access.who === "me" ? undefined : "Each person uses their own credits."}
      />
    </div>
  );
}

const meta: Meta<typeof Section> = { title: "Team/Who has access", component: Section };
export default meta;
type Story = StoryObj<typeof Section>;

export const Everyone: Story = { args: { access: { who: "everyone", people: [] } } };
export const OnlyMe: Story = { args: { access: { who: "me", people: [] } } };
export const SmallTeam: Story = {
  args: { access: { who: "people", people: ["Pier"] }, peers: members.slice(0, 3) },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement);
    await expect(page.getByText("1 of 3 teammates")).toBeVisible();
    await expect(page.queryByRole("textbox", { name: "Search teammates" })).toBeNull();
  },
};
export const NoTeammates: Story = {
  args: { access: { who: "people", people: [] }, peers: [] },
};

/** The people picked come first, and the list can be searched. */
export const SpecificPeople: Story = {
  args: { access: { who: "people", people: ["Ana Ferreira", "Tomas"] } },
  play: async ({ canvasElement, userEvent }) => {
    const page = within(canvasElement);
    await expect(page.getByText("2 of 7 teammates")).toBeVisible();
    await expect(page.getAllByRole("checkbox")[0]).toBeChecked();
    const search = page.getByRole("textbox", { name: "Search teammates" });
    await userEvent.type(search, "an");
    await expect(page.getAllByRole("checkbox")).toHaveLength(2);
    await userEvent.clear(search);
    await userEvent.type(search, "zoe");
    await expect(page.getByText("No teammate matches “zoe”")).toBeVisible();
    await userEvent.clear(search);
    await userEvent.click(page.getByRole("checkbox", { name: "Pier" }));
    await expect(page.getByText("3 of 7 teammates")).toBeVisible();
  },
};
