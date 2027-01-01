import { describe, expect, it } from "vitest";
import { imageType } from "./attachment-cache";

const base64 = (...bytes: (number | string)[]) =>
  btoa(bytes.map((byte) => (typeof byte === "string" ? byte : String.fromCharCode(byte))).join(""));

describe("the type an attachment is drawn as", () => {
  const png = base64(0x89, "PNG\r\n", 0x1a, "\n", 0, 0, 0, 13, "IHDR");

  it("tells an image kept without its type from its bytes", () => {
    const mime = "application/octet-stream";
    expect(imageType({ mime, data: png })).toBe("image/png");
    expect(imageType({ mime: "", data: png })).toBe("image/png");
    expect(imageType({ mime, data: base64(0xff, 0xd8, 0xff, 0xe0, 0, 16) })).toBe("image/jpeg");
    expect(imageType({ mime, data: base64("GIF89a", 1, 0, 1, 0) })).toBe("image/gif");
    for (const size of [0, 1, 0x7f, 0xff])
      expect(imageType({ mime, data: base64("RIFF", size, size, size, size, "WEBPVP8 ") })).toBe(
        "image/webp",
      );
  });

  it("leaves other files, and types it was given, alone", () => {
    expect(imageType({ mime: "image/webp", data: "" })).toBe("image/webp");
    expect(imageType({ mime: "text/plain", data: png })).toBeNull();
    expect(imageType({ mime: "image/svg+xml", data: btoa("<svg/>") })).toBeNull();
    for (const data of [base64("PK", 3, 4), base64("RIFF", 0, 0, 0, 0, "WAVEfmt "), ""])
      expect(imageType({ mime: "application/octet-stream", data })).toBeNull();
  });
});
