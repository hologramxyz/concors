import { expect, it } from "vitest";
import { placeMachines } from "./machine-rows";

it("preserves offline slots when reordering connected machines and adding a new one", () => {
  const saved = ["a", "offline", "b"];
  expect(placeMachines(saved, ["b", "a"])).toEqual(["b", "offline", "a"]);
  expect(placeMachines(saved, ["new", "b", "a"])).toEqual(["new", "offline", "b", "a"]);
  expect(placeMachines([], ["b", "a"])).toEqual(["b", "a"]);
});
