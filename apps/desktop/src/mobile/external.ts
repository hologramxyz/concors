import { embeddedPreviewUrl, hostAction, HostTimeoutError } from "./bridge";
import type { ProcessPreview } from "@concors/protocol";

/**
 * The phone's host decides whether a link may open (only secure addresses, only previews that are
 * still running) and callers drop its refusal, so a refused link used to do nothing at all. The
 * reason is announced here instead, for the shell to show.
 */
export const LINK_FAILED_EVENT = "concors-link-failed";

async function open(action: Parameters<typeof hostAction>[0]) {
  try {
    await hostAction(action);
  } catch (cause) {
    // No answer in time is the person still reading the host's own question, not a refusal.
    if (!(cause instanceof HostTimeoutError))
      window.dispatchEvent(
        new CustomEvent(LINK_FAILED_EVENT, {
          detail: cause instanceof Error && cause.message ? cause.message : "Could not open link",
        }),
      );
    throw cause;
  }
}

export async function openExternal(url: string) {
  await open({ kind: "open-url", url });
}
export async function openPreview(preview: ProcessPreview, url: string) {
  // The host builds the signed-in address; the page a link named is all it is told of `url`.
  const { pathname, search } = new URL(url);
  const page = pathname === new URL(embeddedPreviewUrl(preview)).pathname ? "" : pathname + search;
  await open({ kind: "open-preview", preview, ...(page && page !== "/" && { path: page }) });
}
