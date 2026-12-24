import type { MobileAction } from "@concors/client-core";
import { MAX_ATTACHMENT_READ_BYTES } from "@concors/protocol";

type Part = Extract<MobileAction, { kind: "attachment-part" }>;
// Leave room for the preview policy in addition to a base64 attachment.
const limit = 4 * Math.ceil(MAX_ATTACHMENT_READ_BYTES / 3) + 4096;

export function downloadName(name: string) {
  const leaf = name
    .replace(/[^a-zA-Z0-9._ -]/g, "_")
    .slice(-180)
    .trim();
  return !leaf || /^\.+$/.test(leaf) || leaf.startsWith(".") ? "attachment" + leaf : leaf;
}

/** Keep one bounded transfer per renderer. Only the final part can open a picker or a viewer. */
export function attachmentReceiver() {
  let current: (Pick<Part, "id" | "name" | "mode"> & { parts: string[]; length: number }) | null =
    null;
  return (part: Part) => {
    const { id, name, mode, data, offset } = part;
    if (offset === 0) current = { id, name, mode, parts: [], length: 0 };
    if (
      !current ||
      current.id !== id ||
      current.name !== name ||
      current.mode !== mode ||
      current.length !== offset
    )
      throw new Error("Attachment transfer interrupted. Try again.");
    if (offset + data.length > limit || (!part.last && data.length !== 512 * 1024)) {
      current = null;
      throw new Error("Invalid attachment size.");
    }
    current.parts.push(data);
    current.length += data.length;
    if (!part.last) return null;
    const result = current.parts.join("");
    current = null;
    return { name: downloadName(name), mode, data: result };
  };
}
