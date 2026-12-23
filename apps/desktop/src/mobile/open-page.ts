import { htmlArtifactPreview } from "@/files/html-artifact-preview";
import { transferAttachment } from "./transfer";
/** The phone has no browser to hand a page to from here yet. */
export const canOpenPages = false;
/** An attached page opens in the phone's own view, not a tab. */
export const pageTabs = false;
export async function openPage(_name: string, _page: Promise<string>): Promise<void> {
  throw new Error("Open this page from the desktop app.");
}

export async function openDemo(name: string, base64: Promise<string>) {
  await transferAttachment("demo", name, htmlArtifactPreview(await base64));
}
