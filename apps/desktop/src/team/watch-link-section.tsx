import { useEffect, useState } from "react";
import { RotateCcw } from "lucide-react";
import type { WatchLink } from "@concors/api-client";
import { api } from "@/auth/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  WATCH_LINKS_FAILED,
  watchLinkLoadAfter,
  watchLinkSectionShown,
  watchLinksUnavailable,
  type WatchLinkLoad,
} from "./watch-link-state";

/*
 * A chat's watch link, in its Share dialog (docs/watch-links.md): off until its owner or an Admin
 * turns it on; then a link anyone in the team can open to read the chat live, and nothing else.
 * Turning it off kills that link for good. The control plane keeps links; the machine enforces them.
 * A control plane without watch links yet answers 404: then the section is not shown at all, and
 * it is asked again each time the dialog opens, so the section comes back by itself.
 */

/** Whether the last answer, in this window, had watch links; null before any. */
let lastAvailable: boolean | null = null;

export function WatchLinkSection({
  machineId,
  organizationId,
  team,
  projectId,
  sessionId,
}: {
  machineId: string;
  organizationId: string;
  team: string;
  projectId: string;
  sessionId: string;
}) {
  const [load, setLoad] = useState<WatchLinkLoad>({ kind: "loading" });
  const link = load.kind === "ready" ? load.link : null;
  const setLink = (next: WatchLink | null) => setLoad({ kind: "ready", link: next });
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // Bumped by Try again, which asks for the link once more.
  const [attempt, setAttempt] = useState(0);
  const [trying, setTrying] = useState(false);
  useEffect(() => {
    let current = true;
    api
      .listWatchLinks(machineId, sessionId)
      .then((links) => {
        lastAvailable = true;
        if (current) setLoad({ kind: "ready", link: links[0] ?? null });
      })
      .catch((cause: unknown) => {
        if (watchLinksUnavailable(cause)) lastAvailable = false;
        // No watch links here (404), or not this person's to manage (403): the section stays
        // out. Anything else (offline, a server error) says so plainly, with Try again.
        if (current) setLoad(watchLinkLoadAfter(cause));
      })
      .finally(() => {
        if (current) setTrying(false);
      });
    return () => {
      current = false;
    };
  }, [machineId, sessionId, attempt]);
  const toggle = async (on: boolean) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    setCopied(false);
    try {
      if (on)
        setLink(await api.createWatchLink(machineId, { organizationId, projectId, sessionId }));
      else if (link) {
        await api.revokeWatchLink(machineId, link.id);
        setLink(null);
        setNotice("Link turned off. Anyone watching with it loses the chat within a minute.");
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not change the watch link");
    } finally {
      setBusy(false);
    }
  };
  const copy = async () => {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link.url);
      setCopied(true);
    } catch {
      setError("Could not copy. Select the link and copy it yourself.");
    }
  };
  if (!watchLinkSectionShown(load, lastAvailable)) return null;
  return (
    <section aria-label="Watch link" className="flex flex-col gap-2 border-t pt-3 text-sm">
      <label className="flex items-start gap-3">
        <span className="min-w-0 flex-1">
          <span className="block font-medium">Watch link</span>
          <span className="block text-muted-foreground">
            Anyone at {team} with the link can read this chat as it happens, in the Concors app.
            They cannot send messages, or see files, terminals or previews.
          </span>
        </span>
        <input
          type="checkbox"
          role="switch"
          aria-label="Watch link"
          checked={!!link}
          disabled={busy || load.kind !== "ready"}
          onChange={(event) => void toggle(event.target.checked)}
          className="mobile-setting-toggle mt-1 size-4 shrink-0 accent-primary"
        />
      </label>
      {link && (
        <div className="flex gap-2">
          <Input
            aria-label="Watch link address"
            readOnly
            value={link.url}
            onFocus={(event) => event.currentTarget.select()}
          />
          <Button type="button" variant="secondary" onClick={() => void copy()}>
            {copied ? "Copied" : "Copy link"}
          </Button>
        </div>
      )}
      {load.kind === "failed" && (
        <div role="status" className="flex flex-col items-start gap-2">
          <p className="text-muted-foreground">{WATCH_LINKS_FAILED}</p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={trying}
            onClick={() => {
              setTrying(true);
              setAttempt((count) => count + 1);
            }}
          >
            <RotateCcw data-icon="inline-start" aria-hidden="true" />
            {trying ? "Trying…" : "Try again"}
          </Button>
        </div>
      )}
      {notice && (
        <p role="status" className="text-muted-foreground">
          {notice}
        </p>
      )}
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
    </section>
  );
}
