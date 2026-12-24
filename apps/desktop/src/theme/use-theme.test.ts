import { expect, it } from "vitest";
import { nativeTheme, THEME_PREFERENCES } from "./use-theme";

it("forces the native window only for Light and Dark, and releases it for System", () => {
  expect(nativeTheme("light")).toBe("light");
  expect(nativeTheme("dark")).toBe("dark");
  // A forced window answers prefers-color-scheme with the forced value, so System must not force.
  expect(nativeTheme("system")).toBeNull();
  // Dark, then back to System: the last call hands the window back to macOS.
  expect((["system", "dark", "system"] as const).map(nativeTheme)).toEqual([null, "dark", null]);
  expect(THEME_PREFERENCES.map(nativeTheme)).toEqual([null, "dark", "light"]);
});
