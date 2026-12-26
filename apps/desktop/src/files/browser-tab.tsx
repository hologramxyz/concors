import { useLayoutEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Globe, RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { useTabVisible } from "@/workspace/tab-visibility";
import {
  browserBounds,
  browserSession,
  type BrowserAction,
  type BrowserCommand,
  type BrowserStatus,
} from "./browser-session";

const failed = (error: unknown) =>
  typeof error === "string" ? error : "Could not open the browser.";

/** A new tab starts blank. Only submitting this form can create a native browser. */
export function BrowserTab({ command }: { command: BrowserCommand }) {
  const active = useTabVisible();
  const address = useRef<HTMLInputElement>(null);
  const surface = useRef<HTMLDivElement>(null);
  const [send] = useState(() => browserSession(crypto.randomUUID(), command));
  const [draft, setDraft] = useState<string | null>(null);
  const [status, setStatus] = useState<BrowserStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const started = !!status;
  const run = (action: BrowserAction) => {
    setError(null);
    void send(action).then(
      (next) => {
        setStatus(next);
        setDraft(null);
      },
      (cause: unknown) => setError(failed(cause)),
    );
  };

  useLayoutEffect(() => {
    if (!active || started) return;
    // The menu's focus trap releases the field after the selection commits.
    const frame = requestAnimationFrame(() => address.current?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(frame);
  }, [active, started]);

  useLayoutEffect(() => {
    const element = surface.current;
    if (!started || !active || !element) return;
    let disposed = false;
    let previous = "";
    let frame = 0;
    const place = () => {
      const bounds = browserBounds(element);
      const key = JSON.stringify(bounds);
      if (key === previous) return;
      previous = key;
      void send({ kind: "place", bounds }).catch((cause: unknown) => {
        if (!disposed) setError(failed(cause));
      });
    };
    const schedule = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        place();
      });
    };
    const resizes = new ResizeObserver(schedule);
    resizes.observe(element);
    const overlays = new MutationObserver(schedule);
    overlays.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["data-state", "hidden", "aria-hidden", "role"],
    });
    document.addEventListener("visibilitychange", place);
    window.addEventListener("resize", schedule);
    place();

    // Read the committed address and native history, including in-page navigations.
    // Never ask a site's JavaScript what origin it represents.
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      if (!document.hidden) {
        try {
          const next = await send({ kind: "status" });
          if (!disposed) setStatus(next);
        } catch (cause) {
          if (!disposed) setError(failed(cause));
        }
      }
      if (!disposed) timer = setTimeout(poll, 500);
    };
    void poll();
    return () => {
      disposed = true;
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      resizes.disconnect();
      overlays.disconnect();
      document.removeEventListener("visibilitychange", place);
      window.removeEventListener("resize", schedule);
      void send({ kind: "place", bounds: null }).catch(() => undefined);
    };
  }, [active, started, send]);

  useLayoutEffect(
    () => () => {
      void send({ kind: "close" }).catch(() => undefined);
    },
    [send],
  );

  const message = error ?? status?.error;
  return (
    <section aria-label="Browser" className="flex h-full min-h-0 min-w-0 flex-col border-t">
      <form
        className="flex shrink-0 items-center gap-1 border-b px-3 py-2"
        onSubmit={(event) => {
          event.preventDefault();
          const url = (draft ?? status?.url)?.trim();
          if (url) run({ kind: "navigate", url });
        }}
      >
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Back"
          disabled={!status?.canGoBack}
          onClick={() => run({ kind: "back" })}
        >
          <ArrowLeft />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Forward"
          disabled={!status?.canGoForward}
          onClick={() => run({ kind: "forward" })}
        >
          <ArrowRight />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Reload"
          disabled={!status?.url}
          onClick={() => run({ kind: "reload" })}
        >
          <RotateCw className={status?.loading ? "animate-spin" : undefined} />
        </Button>
        <Input
          aria-label="Browser address"
          className="min-w-0 flex-1"
          placeholder="https://example.com or http://localhost:5173"
          autoComplete="off"
          spellCheck={false}
          ref={address}
          dir="ltr"
          value={draft ?? status?.url ?? ""}
          onChange={(event) => setDraft(event.target.value)}
          onFocus={(event) => event.currentTarget.select()}
          onKeyDown={(event) => {
            if (event.key === "Escape") setDraft(null);
          }}
        />
        <Button type="submit" disabled={!(draft ?? status?.url)?.trim()}>
          Go
        </Button>
      </form>
      {status?.url && (
        <div className="truncate border-b px-3 py-1 text-xs text-muted-foreground" dir="ltr">
          {new URL(status.url).origin}
        </div>
      )}
      {message && (
        <p role="alert" className="border-b px-3 py-2 text-sm text-destructive">
          {message}
        </p>
      )}
      {started ? (
        <div ref={surface} className="min-h-0 flex-1" />
      ) : (
        <EmptyState
          icon={<Globe />}
          title="Browser"
          description="Enter an HTTPS address or a preview on this Mac."
        />
      )}
    </section>
  );
}
