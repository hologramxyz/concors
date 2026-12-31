import { hostAction, HostTimeoutError } from "./bridge";
import { PREVIEW_PATH_MAX } from "@concors/client-core";
import type { ProcessPreview } from "@concors/protocol";

/**
 * The phone's host decides whether a link may open (only secure addresses, only previews that are
 * still running) and callers drop its refusal, so a refused link used to do nothing at all. The
 * reason is announced here instead, for the shell to show.
 */
export const LINK_FAILED_EVENT = "concors-link-failed";

async function open(action: Parameters<typeof hostAction>[0]) {
  try {
    // The host drops a message it cannot read without answering, which would look like a timeout.
    if (action.kind === "open-preview" && (action.path?.length ?? 0) > PREVIEW_PATH_MAX)
      throw new Error("This link is too long to open");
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
  const path = pathname + search;
  await open({ kind: "open-preview", preview, ...(path !== "/" && { path }) });
}
