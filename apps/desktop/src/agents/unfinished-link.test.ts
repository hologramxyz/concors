import { describe, expect, it } from "vitest";
import { withoutUnfinishedLink } from "./unfinished-link";

describe("withoutUnfinishedLink", () => {
  it("shows only the label at every point before the link is whole", () => {
    const link = '[the guide](https://example.com/a_(b) "Read it")';
    const before = "See ";
    for (let end = 1; end < link.length; end++) {
      const shown = withoutUnfinishedLink(before + link.slice(0, end));
      expect(shown).toBe(before + "the guide".slice(0, end - 1));
    }
    expect(withoutUnfinishedLink(before + link)).toBe(before + link);
  });

  it("keeps what came before, finished links included", () => {
    expect(withoutUnfinishedLink("[a](b) and [c](d")).toBe("[a](b) and c");
    expect(withoutUnfinishedLink("- [a](b)\n- [**c** `d`](e")).toBe("- [a](b)\n- **c** `d`");
  });

  it.each([
    "Use `[label](url",
    "```md\n[label](url",
    "- ```md\n  [label](url",
    "~~~\n```\n[label](url",
    "list[0",
    "list[0]",
    "- [ ",
    "- [x]",
    "- [ ] Ship it",
    "A note[^1",
    "Escaped \\[label",
    "[label] and more",
    "[label](not an address",
    "An open [ bracket\n\nand the next paragraph",
    `An open [bracket ${"word ".repeat(30)}`,
    "Nothing here",
    "",
  ])("leaves %j as it is", (text) => {
    expect(withoutUnfinishedLink(text)).toBe(text);
  });

  it("reads on after a fence has closed", () => {
    expect(withoutUnfinishedLink("```\n[a](b\n```\nSee [c](d")).toBe("```\n[a](b\n```\nSee c");
  });

  it("holds an image back until it is whole", () => {
    expect(withoutUnfinishedLink("Look: ![a chart](chart.p")).toBe("Look: ");
    expect(withoutUnfinishedLink("Look: ![a chart](chart.png)")).toBe(
      "Look: ![a chart](chart.png)",
    );
    expect(withoutUnfinishedLink("[![a chart](chart.png)](https://exa")).toBe(
      "![a chart](chart.png)",
    );
  });
});
