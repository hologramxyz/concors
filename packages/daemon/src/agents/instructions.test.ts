import { expect, it } from "vitest";
import { agentInstructions } from "./instructions.ts";

it("tells agents how to detach a dev server with the tools their system has", () => {
  for (const platform of ["linux", "darwin"] as const) {
    const text = agentInstructions(platform);
    expect(text).toContain("setsid nohup pnpm dev --host 127.0.0.1 > /tmp/dev-5173.log");
    expect(text).not.toContain("Start-Process");
  }
  const windows = agentInstructions("win32");
  expect(windows).toContain(
    'Start-Process pnpm -ArgumentList "dev --host 127.0.0.1" -WindowStyle Hidden -RedirectStandardOutput "$env:TEMP\\dev-5173.log"',
  );
  expect(windows).toContain('$env:CONCORS_PREVIEW_NAME = "Landing site"');
  expect(windows).not.toMatch(/setsid|nohup|\/dev\/null|\/tmp\/dev/);
  // Everything but the command is the same advice.
  expect(windows).toContain("listening on 127.0.0.1");
  expect(windows).toContain("[the preview](http://localhost:5173/pricing)");
});

it("points agents at the chat's MCP servers for signing in, not their CLI's /mcp menu", () => {
  const text = agentInstructions("linux");
  expect(text).toContain("⋯ menu → MCP servers…");
  expect(text).toContain("cannot be used from the chat");
  // A server added mid-chat is loaded by reloading, not by moving to a new chat.
  expect(text).toContain("Reload servers");
});

it("tells agents on managed Linux machines how to make a preview restartable", () => {
  expect(agentInstructions("linux")).toContain('preview-start 5173 "Landing site" -- pnpm dev');
  expect(agentInstructions("darwin")).not.toContain("preview-start");
  expect(agentInstructions("win32")).not.toContain("preview-start");
});

it("makes a saved file the default for pages, and a dev server only for apps that need one", () => {
  const text = agentInstructions("linux");
  expect(text).toContain("[Open the pricing mockup](attachment:dist/pricing.html)");
  expect(text).toContain("Do not start a dev server for it.");
  expect(text).toContain("Only for an app that needs a running server");
  // The page comes before the server, so it is the first thing an agent reaches for.
  expect(text.indexOf("attachment:dist/pricing.html")).toBeLessThan(text.indexOf("setsid nohup"));
});
