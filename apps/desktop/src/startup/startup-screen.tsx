import { useEffect, useState } from "react";
import { BrandMark } from "@/components/brand-mark";
import { Button } from "@/components/ui/button";

/**
 * The splash kept up through sign-in, machine restoration and the first snapshot. After a while,
 * or at once when this computer's runtime has failed to start, it says so and offers a way on:
 * Retry, Teams, Connection settings for someone signed in, or Sign in for a guest, whose
 * connection settings would only ask them to sign in.
 */
export function StartupScreen({
  embedded = false,
  error,
  onOpenSettings,
  onOpenTeams,
  onSignIn,
}: {
  embedded?: boolean;
  /** Why this computer's runtime could not start; it keeps retrying in the background. */
  error?: string | null;
  onOpenSettings?: () => void;
  onOpenTeams?: () => void;
  onSignIn?: () => void;
}) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setSlow(true), 12_000);
    return () => window.clearTimeout(timer);
  }, []);
  const stuck = slow || !!error;
  return (
    <div
      className={embedded ? "concors-startup concors-startup--embedded" : "concors-startup"}
      data-startup-screen
      role="status"
      aria-label="Opening Concors"
      aria-busy={!stuck}
    >
      <div className="concors-startup-brand" aria-hidden="true">
        <BrandMark className="concors-startup-mark" />
        <div className="concors-startup-shimmer" />
      </div>
      {stuck && (
        <div className="absolute inset-x-4 top-[calc(50%+90px)] flex flex-col items-center gap-3 text-center">
          <p className="max-w-md text-sm text-muted-foreground">
            {error ?? "This is taking longer than expected."}
          </p>
          <div className="flex flex-wrap justify-center gap-2">
            <Button variant="outline" onClick={() => window.location.reload()}>
              Retry
            </Button>
            {onOpenTeams && (
              <Button variant="ghost" onClick={onOpenTeams}>
                Open Teams
              </Button>
            )}
            {onOpenSettings && (
              <Button variant="ghost" onClick={onOpenSettings}>
                Connection settings
              </Button>
            )}
            {onSignIn && (
              <Button variant="ghost" onClick={onSignIn}>
                Sign in
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
