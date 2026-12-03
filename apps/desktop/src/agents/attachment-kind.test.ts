import { describe, expect, it } from "vitest";
import { attachmentKind } from "./attachment-kind";
import { BRING_MIME } from "@/channels/start-chat";

describe("attachment kind", () => {
  it("reads what a channel's Bring along chip was from its Markdown variant", () => {
    expect(attachmentKind(BRING_MIME.thread)).toBe("thread");
    expect(attachmentKind(BRING_MIME.link)).toBe("link");
    expect(attachmentKind(BRING_MIME.chat)).toBe("chat");
    expect(attachmentKind(BRING_MIME.file)).toBe("changed-file");
    expect(attachmentKind("Text/Markdown;Variant=concors-link")).toBe("link");
  });

  it("treats everything else as a plain file", () => {
    expect(attachmentKind("text/markdown")).toBe("file");
    expect(attachmentKind("text/markdown; variant=GFM")).toBe("file");
    expect(attachmentKind("application/pdf")).toBe("file");
    expect(attachmentKind("text/plain; variant=concors-thread")).toBe("file");
  });
});
