import { expect, it } from "vitest";
import { getSupportedExtensions } from "@getpaseo/highlight";
import { languageLabel } from "./language-label";

it("spells a language the usual way, whichever name the agent used", () => {
  expect(["typescript", "ts", "TS", "tsx", "json", "bash", "py", "c++"].map(languageLabel)).toEqual(
    ["TypeScript", "TypeScript", "TypeScript", "TSX", "JSON", "Bash", "Python", "C++"],
  );
});

it("knows every language the app colours", () => {
  // A name missing from the list would come back as it went in.
  expect(getSupportedExtensions().filter((name) => languageLabel(name) === name)).toEqual([]);
});

it("leaves a language it does not know as written", () => {
  expect(languageLabel("brainfuck")).toBe("brainfuck");
  expect(languageLabel("constructor")).toBe("constructor");
});
