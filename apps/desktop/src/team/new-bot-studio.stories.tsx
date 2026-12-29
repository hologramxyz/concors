import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, waitFor, within } from "storybook/test";
import { NewBotDialog } from "./avatars";

const meta: Meta = { title: "Team/New bot studio", parameters: { layout: "fullscreen" } };
export default meta;

const appearance = fn();
const submit = fn();

function Example({ external }: { external?: string }) {
  return (
    <NewBotDialog
      title="New bot"
      description="Choose an avatar and a template."
      taken={["Reviewer"]}
      external={external}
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

export const Ready: StoryObj = {
  render: () => <Example />,
  play: async ({ userEvent }) => {
    const dialog = within(
      await screen.findByRole("dialog", { name: "New bot" }, { timeout: 8000 }),
    );
    const create = dialog.getByRole("button", { name: "Create bot" });
    await expect(create).toBeDisabled();
    await expect(dialog.queryByRole("textbox")).toBeNull();
    // The first avatar is already chosen: a template is all that is left.
    await userEvent.click(dialog.getByRole("button", { name: "Reviewer" }));
    await expect(create).toBeEnabled();
    await userEvent.click(dialog.getByRole("button", { name: "Dome" }));
    await expect(appearance).toHaveBeenLastCalledWith(expect.objectContaining({ body: "dome" }));
    await userEvent.click(create);
    await expect(submit).toHaveBeenLastCalledWith({ name: "reviewer-2", template: "Reviewer" });
  },
};

export const Custom: StoryObj = {
  render: () => <Example />,
  play: async ({ userEvent }) => {
    const dialog = within(
      await screen.findByRole("dialog", { name: "New bot" }, { timeout: 8000 }),
    );
    const custom = dialog.getByRole("button", { name: "Custom" });
    await userEvent.click(custom);
    await expect(custom).toHaveAccessibleDescription(/add instructions now or later/i);
    const name = dialog.getByRole("textbox", { name: "Bot name" });
    await userEvent.clear(name);
    await userEvent.type(name, "triage");
    await expect(dialog.getByRole("textbox", { name: /Instructions/ })).not.toBeRequired();
    await userEvent.click(dialog.getByRole("button", { name: "Create bot" }));
    await expect(submit).toHaveBeenLastCalledWith({
      name: "triage",
      template: "Custom",
      instructions: "",
    });
  },
};

export const External: StoryObj = {
  render: () => <Example external="devin" />,
  play: async ({ userEvent }) => {
    const dialog = within(
      await screen.findByRole("dialog", { name: "New bot" }, { timeout: 8000 }),
    );
    const connect = dialog.getByRole("button", { name: "Connect bot" });
    await userEvent.click(dialog.getByRole("button", { name: "Use this avatar" }));
    // A connected bot has no template to pick, so an avatar is all it needs.
    await expect(dialog.queryByRole("group", { name: "Templates" })).toBeNull();
    await expect(connect).toBeEnabled();
    await userEvent.click(dialog.getByRole("radio", { name: "Face" }));
    await userEvent.click(dialog.getByRole("button", { name: "Goofy" }));
    await userEvent.click(dialog.getByRole("button", { name: "Violet" }));
    await userEvent.click(dialog.getByRole("radio", { name: "Material" }));
    await userEvent.click(dialog.getByRole("button", { name: "Glass" }));
    await userEvent.click(dialog.getByRole("radio", { name: "Shape" }));
    await userEvent.click(dialog.getByRole("button", { name: "Bear" }));
    await expect(appearance).toHaveBeenLastCalledWith(
      expect.objectContaining({
        body: "bear",
        face: "face-goofy",
        palette: "violet",
        material: "glass",
      }),
    );
    // It is named after its provider.
    await userEvent.click(connect);
    await expect(submit).toHaveBeenLastCalledWith({ name: "devin", template: "" });
  },
};

/**
 * On first open the first avatar tile and its colour are chosen and highlighted, as the preview
 * shows them; no template is, so Create bot waits for one. The segmented control's three segments
 * are equal, its thumb inset the same on every side, its labels centred in their segments.
 */
export const FirstOpen: StoryObj = {
  render: () => <Example />,
  play: async ({ userEvent }) => {
    const node = await screen.findByRole("dialog", { name: "New bot" }, { timeout: 8000 });
    const dialog = within(node);
    await expect(dialog.getByRole("button", { name: "Create bot" })).toBeDisabled();
    await expect(dialog.getByLabelText("Avatar selected")).toBeInTheDocument();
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
    for (const name of ["Reviewer", "Custom"])
      await expect(dialog.getByRole("button", { name })).not.toHaveAttribute(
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
