import { describe, expect, it } from "vitest";
import { ownPathsText, remarkOwnPaths } from "./own-paths";

const own = "/Users/me/.concors-bots/profiles/abc/supervisor-123";

describe("a bot's own folder's paths", () => {
  it("are written from inside the folder, in absolute and ~ forms, a stop kept outside", () => {
    expect(
      ownPathsText(
        `Wrote ${own}/PLAIN8.md and ~/.concors-bots/profiles/abc/supervisor-123/notes/a.md.`,
        [own, "~/.concors-bots/profiles/abc/supervisor-123"],
      ),
    ).toBe("Wrote PLAIN8.md and notes/a.md.");
    // Anywhere else stays as written.
    expect(ownPathsText("/Users/me/work/app/README.md", [own])).toBe(
      "/Users/me/work/app/README.md",
    );
  });

  it("show their whole path on hover in a reply", () => {
    const tree = {
      type: "root",
      children: [
        {
          type: "paragraph",
          children: [
            { type: "text", value: `Saved ${own}/PLAIN8.md.` },
            { type: "inlineCode", value: `${own}/STOP8.md` },
          ],
        },
      ],
    };
    remarkOwnPaths({ folders: [own] })(tree);
    const paragraph = tree.children[0]!.children as {
      type: string;
      value?: string;
      data?: { hProperties?: Record<string, unknown>; hChildren?: { value: string }[] };
    }[];
    expect(paragraph.map((n) => n.value ?? n.data?.hChildren?.[0]?.value)).toEqual([
      "Saved ",
      "PLAIN8.md",
      ".",
      "STOP8.md",
    ]);
    expect(paragraph[1]?.data?.hProperties?.["title"]).toBe(`${own}/PLAIN8.md`);
    expect(paragraph[3]?.data?.hProperties?.["title"]).toBe(`${own}/STOP8.md`);
  });
});
