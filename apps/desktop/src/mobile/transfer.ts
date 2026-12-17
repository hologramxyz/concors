import { hostAction } from "./bridge";

// The native bridge bounds every individual message. Send one part at a time
// so a large attachment cannot fill its queue or exceed the parser limit.
export async function transferAttachment(mode: "save" | "demo", name: string, data: string) {
  const id = crypto.randomUUID();
  const chunk = 512 * 1024;
  for (let offset = 0; offset < data.length || offset === 0; offset += chunk) {
    await hostAction({
      kind: "attachment-part",
      mode,
      name,
      id,
      offset,
      data: data.slice(offset, offset + chunk),
      last: offset + chunk >= data.length,
    });
  }
}
