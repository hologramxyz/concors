import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { Cloud, Monitor } from "lucide-react";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { expect, fn, screen, waitFor, within } from "storybook/test";
import { runners } from "./bot-runners";
import { NewBotDialog } from "./avatars";

const meta: Meta = { title: "Team/New bot studio", parameters: { layout: "fullscreen" } };
export default meta;

const appearance = fn();
const submit = fn();

function Example({ external }: { external?: string }) {
  return (
    <NewBotDialog
      title="Add a bot"
      description="Choose a template and customize the avatar."
      taken={["Reviewer"]}
      external={external}
      providers={
        external
          ? [
              {
                ...runners.devin,
                value: "devin",
                summary: runners.devin.description,
                selected: true,
              },
            ]
          : undefined
      }
      setup={null}
      error=""
      busy={false}
      canCreate
      onAppearance={appearance}
      onSubmit={(event) => {
        event.preventDefault();
        submit(Object.fromEntries(new FormData(event.currentTarget)));
      }}
      onClose={fn()}
    />
  );
}

/** "Who is it for" above the line that says where the bot runs and who pays. */
function Audience({ agent = true }: { agent?: boolean }) {
  const [team, setTeam] = useState(false);
  const Icon = team ? Cloud : Monitor;
  return (
    <NewBotDialog
      title="Add a bot"
      description="Choose a template and customize the avatar."
      taken={[]}
      setup={null}
      error=""
      busy={false}
      canCreate={team || agent}
      onAppearance={appearance}
      onSubmit={(event) => event.preventDefault()}
      onClose={fn()}
      audience={
        <SegmentedControl
          aria-label="Who is it for"
          className="grid min-h-(--ds-size-control-lg) w-full"
          value={team ? "team" : "me"}
          onValueChange={(value) => setTeam(value === "team")}
          options={[
            { value: "me" as const, label: "Only me" },
            { value: "team" as const, label: "My team" },
          ]}
        />
      }
      runtimeAction={!team && !agent ? "Fix" : "Change"}
      runtimeNote={
        team ? "A team bot runs on Concors Cloud so it works when your computer is off." : undefined
      }
      runtimeSummary={
        <>
          <Icon aria-hidden className="mt-0.5 size-ds-icon-md shrink-0" />
          <span
            className={team || agent ? "min-w-0 text-fg-primary" : "min-w-0 text-status-danger"}
          >
            {team
              ? "Runs on Concors Cloud"
              : agent
                ? "Runs on this computer with Claude Code"
                : "No agent installed on this computer"}
            <small className="block text-xs text-fg-secondary">
              {team
                ? "Each teammate uses their own bot credits"
                : agent
                  ? "Uses your subscription or API key. No Concors credits"
                  : "Install Claude Code, Codex or OpenCode, or run on Concors Cloud"}
            </small>
          </span>
        </>
      }
    />
  );
}

export const WhoIsItFor: StoryObj = {
  render: () => <Audience />,
  play: async ({ userEvent }) => {
    const dialog = within(
      await screen.findByRole("dialog", { name: "Add a bot" }, { timeout: 8000 }),
    );
    const line = dialog.getByRole("button", { name: /(Change|Fix)$/ });
    await expect(dialog.getByRole("radio", { name: "Only me" })).toBeChecked();
    await expect(line).toHaveTextContent("Runs on this computer with Claude Code");
    await expect(line).toHaveTextContent("Change");
    await userEvent.click(dialog.getByRole("radio", { name: "My team" }));
    await expect(line).toHaveTextContent("Runs on Concors Cloud");
    await expect(dialog.getByText(/A team bot runs on Concors Cloud/)).toBeVisible();
    // Everything on the first screen is on screen: nothing scrolls out under Create bot.
    const create = dialog.getByRole("button", { name: "Create bot" });
    const templates = dialog.getByRole("group", { name: "Templates" });
    await expect(create).toBeEnabled();
    await expect(templates.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      dialog.getByRole("heading", { name: "Who is it for" }).getBoundingClientRect().top,
    );
  },
};

export const NoAgent: StoryObj = {
  render: () => <Audience agent={false} />,
  play: async () => {
    const dialog = within(
      await screen.findByRole("dialog", { name: "Add a bot" }, { timeout: 8000 }),
    );
    const line = dialog.getByRole("button", { name: /(Change|Fix)$/ });
    await expect(line).toHaveTextContent("No agent installed on this computer");
    await expect(line).toHaveTextContent("Fix");
    await expect(dialog.getByRole("button", { name: "Create bot" })).toBeDisabled();
  },
};

export const Ready: StoryObj = {
  render: () => <Example />,
  play: async ({ userEvent }) => {
    const dialog = within(
      await screen.findByRole("dialog", { name: "Add a bot" }, { timeout: 8000 }),
    );
    await expect(dialog.getByRole("button", { name: "Create bot" })).toBeEnabled();
    await expect(dialog.queryByRole("textbox")).toBeNull();
    await expect(
      within(dialog.getByRole("group", { name: "Templates" })).getAllByRole("button"),
    ).toHaveLength(6);
    await userEvent.click(dialog.getByRole("button", { name: "Reviewer" }));
    await waitFor(() => expect(dialog.getByText("Review the billing change.")).toBeVisible());
    await expect(dialog.getByText(/The test assumes every month/)).toBeVisible();
    await expect(dialog.queryByText("Sample conversation")).toBeNull();
    const edit = () => userEvent.click(dialog.getByRole("button", { name: "Edit avatar" }));
    await edit();
    await userEvent.click(dialog.getByRole("button", { name: "Dome" }));
    await expect(appearance).toHaveBeenLastCalledWith(
      expect.objectContaining({ body: "supervisor" }),
    );
    await userEvent.click(dialog.getByRole("radio", { name: "Face" }));
    await userEvent.click(dialog.getByRole("button", { name: "Goofy" }));
    await userEvent.click(dialog.getByRole("button", { name: "Violet" }));
    await userEvent.click(dialog.getByRole("radio", { name: "Material" }));
    await userEvent.click(dialog.getByRole("button", { name: "Glass" }));
    await userEvent.click(dialog.getByRole("radio", { name: "Shape" }));
    await userEvent.click(dialog.getByRole("button", { name: "Bear" }));
    await userEvent.click(dialog.getByRole("button", { name: "Use avatar" }));
    await expect(appearance).toHaveBeenLastCalledWith(
      expect.objectContaining({
        body: "bear",
        face: "face-goofy",
        palette: "violet",
        material: "glass",
      }),
    );
    await expect(dialog.getByRole("button", { name: "Reviewer" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await edit();
    await userEvent.click(dialog.getByRole("button", { name: "Dome" }));
    await userEvent.click(dialog.getByRole("button", { name: "Back to bot setup" }));
    await edit();
    await expect(dialog.getByRole("button", { name: "Bear" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await userEvent.click(dialog.getByRole("button", { name: "Back to bot setup" }));
    await userEvent.click(dialog.getByRole("button", { name: "Create bot" }));
    await expect(submit).toHaveBeenLastCalledWith({ name: "reviewer-2", template: "Reviewer" });
  },
};

export const Custom: StoryObj = {
  render: () => <Example />,
  play: async ({ userEvent }) => {
    const dialog = within(
      await screen.findByRole("dialog", { name: "Add a bot" }, { timeout: 8000 }),
    );
    await userEvent.click(dialog.getByRole("button", { name: "Custom" }));
    const name = () => dialog.getByRole("textbox", { name: "Name" });
    await expect(name()).toHaveValue("bot");
    // The pencil beside the name puts the caret in it.
    const pencil = name().parentElement?.querySelector("button");
    if (!pencil) throw new Error("The name's pencil");
    await userEvent.click(pencil);
    await expect(name()).toHaveFocus();
    submit.mockClear();
    // A name in use is refused beside the field.
    await userEvent.clear(name());
    await userEvent.type(name(), "reviewer");
    await userEvent.click(dialog.getByRole("button", { name: "Create bot" }));
    await expect(await dialog.findByText("A bot already has this name.")).toBeVisible();
    await expect(submit).not.toHaveBeenCalled();
    await userEvent.clear(name());
    await userEvent.type(name(), "standup");
    await userEvent.type(dialog.getByRole("textbox", { name: "Instructions" }), "Keep it short.");
    // What was typed survives the avatar page and a look at another template.
    await userEvent.click(dialog.getByRole("button", { name: "Edit avatar" }));
    await userEvent.click(dialog.getByRole("button", { name: "Back to bot setup" }));
    await userEvent.click(dialog.getByRole("button", { name: "Writer" }));
    await expect(dialog.queryByRole("textbox")).toBeNull();
    await userEvent.click(dialog.getByRole("button", { name: "Custom" }));
    await userEvent.click(dialog.getByRole("button", { name: "Create bot" }));
    await expect(submit).toHaveBeenLastCalledWith({
      name: "standup",
      instructions: "Keep it short.",
      template: "Custom",
    });
  },
};

export const External: StoryObj = {
  render: () => <Example external="devin" />,
  play: async ({ userEvent }) => {
    const dialog = within(
      await screen.findByRole("dialog", { name: "Add a bot" }, { timeout: 8000 }),
    );
    await expect(dialog.queryByRole("group", { name: "Templates" })).toBeNull();
    const devin = dialog.getByRole("button", { name: /^Devin$/ });
    await expect(devin).not.toHaveAttribute("aria-pressed");
    await expect(dialog.queryByRole("button", { name: "Edit avatar" })).toBeNull();
    await userEvent.click(devin);
    await waitFor(() =>
      expect(dialog.getByRole("heading", { name: "Connect Devin" })).toBeVisible(),
    );
    await expect(dialog.queryByRole("radiogroup", { name: "Customize avatar" })).toBeNull();
    await userEvent.click(dialog.getByRole("button", { name: "Connect bot" }));
    await expect(submit).toHaveBeenLastCalledWith({ name: "devin", template: "" });
  },
};

export const FirstOpen: StoryObj = {
  render: () => <Example />,
  play: async ({ userEvent }) => {
    const node = await screen.findByRole("dialog", { name: "Add a bot" }, { timeout: 8000 });
    const dialog = within(node);
    await expect(dialog.getByRole("button", { name: "Engineer" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await userEvent.click(dialog.getByRole("button", { name: "Custom" }));
    await userEvent.click(dialog.getByRole("button", { name: "Edit avatar" }));
    await expect(appearance).toHaveBeenLastCalledWith(
      expect.objectContaining({ body: "supervisor", palette: "blue" }),
    );
    const shapes = within(dialog.getByRole("group", { name: "Shape choices" }));
    const pressed = shapes.getAllByRole("button").filter((b) => b.ariaPressed === "true");
    await expect(pressed).toHaveLength(1);
    await expect(shapes.getAllByRole("button")[0]).toHaveAttribute("aria-pressed", "true");
    const colours = within(dialog.getByRole("group", { name: "Color" })).getAllByRole("button");
    await expect(colours.filter((b) => b.ariaPressed === "true")).toHaveLength(1);
    await expect(dialog.getByRole("button", { name: "Blue" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    const track = node.querySelector<HTMLElement>("[data-slot='segmented-control']");
    const thumb = track?.querySelector<HTMLElement>("[data-slot='segmented-control-thumb']");
    if (!track || !thumb) throw new Error("The segmented control");
    const box = track.getBoundingClientRect();
    const segments = [...track.querySelectorAll("button")].map((b) => b.getBoundingClientRect());
    const widths = segments.map((r) => r.width);
    await expect(Math.max(...widths) - Math.min(...widths)).toBeLessThan(0.5);
    const inset = (r: DOMRect) =>
      [r.left - box.left, r.top - box.top, box.bottom - r.bottom] as const;
    const [left, top, bottom] = inset(thumb.getBoundingClientRect());
    await expect(Math.abs(top - left)).toBeLessThan(0.5);
    await expect(Math.abs(bottom - left)).toBeLessThan(0.5);
    // At the last segment the thumb's right inset matches its left one.
    await userEvent.click(dialog.getByRole("radio", { name: "Material" }));
    // The material tiles re-centre the dialog. Check the track and thumb on the same frame.
    await waitFor(
      () => {
        const gap = track.getBoundingClientRect().right - thumb.getBoundingClientRect().right;
        expect(Math.abs(gap - left)).toBeLessThan(0.5);
      },
      { timeout: 4000 },
    );
    const moved = track.getBoundingClientRect();
    // Each label sits in the middle of its segment.
    for (const button of track.querySelectorAll("button")) {
      const r = button.getBoundingClientRect();
      await expect(Math.abs(r.top - moved.top - (moved.bottom - r.bottom))).toBeLessThan(0.5);
    }
  },
};
