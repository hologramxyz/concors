import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BotAvatar } from "./bot-avatar";
import { BOT_SHAPES } from "./bot-shapes";

const html = (props: Parameters<typeof BotAvatar>[0]) =>
  renderToStaticMarkup(createElement(BotAvatar, props));
const eyesOf = (html: string) => /<g[^>]*data-bot-eyes[^>]*>/.exec(html)?.[0] ?? null;

describe("bot avatars", () => {
  it("draws every shape solid, with two eyes in the page's background colour", () => {
    for (const shape of ["supervisor", ...BOT_SHAPES] as const) {
      const markup = html({ shape });
      expect(markup).toContain(`data-bot-mark="${shape}"`);
      expect(markup).toMatch(/<path[^>]*fill="currentColor"/);
      expect(eyesOf(markup)).toContain('fill="var(--background)"');
      expect(markup.match(/<rect /g)).toHaveLength(2);
    }
  });

  it("drops the eyes on a small mark", () => {
    expect(eyesOf(html({ shape: "square", eyes: false }))).toBeNull();
  });

  it("stays still unless it is a large avatar, and glances only while working", () => {
    const glances = (html: string) => eyesOf(html)?.includes("data-glance") ?? false;
    expect(glances(html({ shape: "square", working: true }))).toBe(false);
    expect(glances(html({ shape: "square", animate: true }))).toBe(false);
    expect(glances(html({ shape: "square", animate: true, working: true }))).toBe(true);
  });
});
