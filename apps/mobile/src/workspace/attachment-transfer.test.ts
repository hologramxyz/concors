import { describe, expect, it } from "vitest";
import { parseMobileRendererMessage } from "@concors/client-core";
import { attachmentReceiver, downloadName } from "./attachment-transfer";

const part = {
  kind: "attachment-part" as const,
  id: "2fb81913-c372-4767-8f48-4ec606d830de",
  mode: "save" as const,
  name: "prototype.zip",
  data: "A".repeat(512 * 1024),
  offset: 0,
  last: false,
};

describe("mobile attachments", () => {
  it("reassembles a large download in order, once, with bounded bridge messages", () => {
    const receive = attachmentReceiver();
    const raw = (data: string) =>
      JSON.stringify({
        type: "action",
        scope: "phone",
        requestId: part.id,
        action: { ...part, data },
      });
    expect(parseMobileRendererMessage(raw(part.data))).toBeTruthy();
    expect(parseMobileRendererMessage(raw(part.data + "X"))).toBeNull();
    expect(receive(part)).toBeNull();
    const end = { ...part, offset: part.data.length, data: "AA==", last: true };
    expect(() => receive({ ...end, mode: "demo" })).toThrow("interrupted");
    expect(receive(end)).toEqual({ mode: "save", name: part.name, data: part.data + "AA==" });
    expect(() => receive(end)).toThrow("interrupted");
  });

  it("keeps the demo viewer separate from saving a file and strips path components", () => {
    const data = '<iframe sandbox="allow-scripts"></iframe>';
    expect(
      attachmentReceiver()({ ...part, mode: "demo", name: "demo.html", data, last: true }),
    ).toEqual({ mode: "demo", name: "demo.html", data });
    expect(downloadName("../../escape")).not.toMatch(/[\\/]/);
    expect(downloadName("..")).not.toBe("..");
    expect(downloadName("my slide.pdf")).toBe("my slide.pdf");
  });
});
