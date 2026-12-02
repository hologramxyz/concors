import { describe, expect, it } from "vitest";

import { sharePreview } from "./share-preview";

describe("share preview", () => {
  it("shows a Watcher of a chat that chat only, and keeps the terminal, secrets and login back", () => {
    const preview = sharePreview(
      { kind: "session", workspace: "Concors site", chat: "Pricing page fix", messages: 34 },
      "watch",
    );
    expect(preview.shared).toEqual([
      "This chat, Pricing page fix (34 messages)",
      "Its live progress and the files it changed",
      "Previews running in this chat's folder",
    ]);
    expect(preview.notShared).toEqual([
      "Other chats in Concors site",
      "Sending messages and approving actions",
      "The terminal",
      ".env and other secrets",
      "Other workspaces on this machine, and their previews",
      "Your AI login: they use their own",
    ]);
  });

  it("gives a workspace Admin the terminal and secrets, never another workspace or your login", () => {
    const preview = sharePreview({ kind: "workspace", workspace: "Ava" }, "admin");
    expect(preview.shared).toEqual([
      "Every chat in Ava, except ones marked Only me",
      "Every file in Ava, secrets too",
      "The terminal",
      "Previews running in Ava",
    ]);
    expect(preview.notShared).toEqual([
      "Other workspaces on this machine, and their previews",
      "Your AI login: they use their own",
    ]);
  });

  it("lets Steer send but not open the terminal or secrets", () => {
    const preview = sharePreview({ kind: "workspace", workspace: "Ava" }, "steer");
    expect(preview.notShared).not.toContain("Sending messages and approving actions");
    expect(preview.notShared).toContain("The terminal");
    expect(preview.notShared).toContain(".env and other secrets");
  });
});
