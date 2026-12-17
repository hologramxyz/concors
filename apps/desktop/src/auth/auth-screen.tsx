import { StartupScreen } from "@/startup/startup-screen";
import { BrandMark } from "@/components/brand-mark";
import type { NativeSignInChoice } from "@concors/api-client";
import { Mail, RefreshCw } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

import { describeAuthError, type AuthState } from "./auth-state.ts";
import { AppleIcon, GitHubIcon, GoogleIcon } from "./provider-icons.tsx";
import { SignInError } from "./sign-in.ts";

interface AuthScreenProps {
  /** Anything but `signed-in`; the app itself renders once the session is valid. */
  readonly state: Exclude<AuthState, { status: "signed-in" }>;
  readonly onSignIn: (choice: NativeSignInChoice, signal: AbortSignal) => Promise<void>;
  /** Why sign-in cannot be offered here, shown in place of the buttons. */
  readonly signInUnavailable: string | null;
  readonly appleAvailable?: boolean;
  readonly onRetry: () => void;
  /** Set for a guest, who chose to come here and can go back to what they were doing. */
  readonly onBack?: () => void;
}

const WAITING: Record<NativeSignInChoice["method"], string> = {
  apple: "Continue with Apple in your browser.",
  github: "Continue with GitHub in your browser.",
  google: "Continue with Google in your browser.",
  email: "Enter the code we emailed you in your browser.",
};

/** Loose on purpose: the API validates properly, this only catches a half-typed address. */
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Where someone signs in, when they choose to or when a saved session cannot be checked. They
 * choose how to continue: GitHub, Google or an emailed code. There is no separate sign-up; a
 * returning person reaches their account and anyone new gets one. The system browser opens straight
 * on that method, on the API's own page. While a saved session is being checked it shows a quiet
 * splash instead.
 */
export function AuthScreen({
  state,
  onSignIn,
  signInUnavailable,
  appleAvailable = false,
  onRetry,
  onBack,
}: AuthScreenProps) {
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [waiting, setWaiting] = useState<NativeSignInChoice["method"] | null>(null);
  const attempt = useRef<AbortController | null>(null);

  // Leaving this screen (for example, signing in succeeded) must release the loopback port.
  useEffect(() => () => attempt.current?.abort(), []);

  if (state.status === "restoring") return <StartupScreen />;

  const signIn = (choice: NativeSignInChoice) => {
    const controller = new AbortController();
    attempt.current = controller;
    setWaiting(choice.method);
    setError(null);
    onSignIn(choice, controller.signal)
      .catch((cause: unknown) => {
        // Cancelling is a choice, not a failure worth an error message.
        if (controller.signal.aborted || (cause instanceof SignInError && cause.cancelled)) return;
        setError(describeAuthError(cause));
      })
      .finally(() => {
        if (attempt.current === controller) attempt.current = null;
        setWaiting(null);
      });
  };

  const submitEmail = (event: FormEvent) => {
    event.preventDefault();
    const address = email.trim();
    if (!EMAIL_PATTERN.test(address)) {
      setError("Enter a valid email address.");
      return;
    }
    signIn({ method: "email", email: address });
  };

  const moves = onBack && (
    <p className="text-center text-xs text-balance text-fg-secondary">
      If your account is new to this computer, your projects move to it and running terminals and
      agents restart.
    </p>
  );
  const provider = (method: "apple" | "github" | "google", name: string, icon: ReactNode) => (
    <Button variant="secondary" size="xl" className="w-full" onClick={() => signIn({ method })}>
      {icon}
      Continue with {name}
    </Button>
  );

  return (
    // Sits on the window itself, like the sidebar: frosted where macOS blurs what is behind it. The
    // equal padding keeps it truly centred and clear of the title bar when it has to scroll.
    <main className="app-frame flex h-dvh scroll-py-13 items-start justify-center overflow-y-auto bg-sidebar px-ds-6 py-13">
      {/* One column of 320, which everything in it fills: 24 between groups, 8 within one. */}
      <div data-sign-in className="my-auto grid w-full max-w-[320px] grid-cols-1 gap-ds-6">
        <div className="grid gap-ds-2 text-center">
          <BrandMark className="mx-auto block size-15 text-primary" />
          <h1 className="ds-page-title">Sign in to Concors</h1>
          {/* Someone whose saved session could not be checked already has an account. */}
          {state.status !== "unavailable" && (
            <p className="text-ui text-fg-secondary">New here? This creates your account.</p>
          )}
        </div>

        {state.status === "unavailable" && (
          <div
            role="alert"
            className="flex items-start justify-between gap-ds-3 rounded-ds-sm bg-fill-control p-ds-3 text-xs"
          >
            <span>
              <span className="font-medium">Your saved session could not be checked.</span>
              <span className="mt-0.5 block text-fg-secondary">{state.message}</span>
            </span>
            <Button variant="outline" onClick={onRetry}>
              <RefreshCw data-icon="inline-start" aria-hidden="true" />
              Retry
            </Button>
          </div>
        )}

        {signInUnavailable !== null ? (
          <>
            <p role="status" className="text-center text-ui text-fg-secondary">
              {signInUnavailable}
            </p>
            {moves}
          </>
        ) : waiting ? (
          <>
            <div
              role="status"
              className="flex items-center justify-between gap-ds-3 rounded-ds-sm bg-fill-control p-ds-3 text-ui"
            >
              <span>{WAITING[waiting]}</span>
              <Button variant="outline" onClick={() => attempt.current?.abort()}>
                Cancel
              </Button>
            </div>
            {moves}
          </>
        ) : (
          <>
            <div className="grid gap-ds-2">
              {appleAvailable &&
                provider("apple", "Apple", <AppleIcon className="size-ds-icon-md" />)}
              {provider("github", "GitHub", <GitHubIcon className="size-ds-icon-md" />)}
              {provider("google", "Google", <GoogleIcon className="size-ds-icon-md" />)}
            </div>

            <div className="flex items-center gap-ds-3 text-xs text-fg-secondary">
              <span className="h-px flex-1 bg-border-default" />
              or
              <span className="h-px flex-1 bg-border-default" />
            </div>

            <form className="grid gap-ds-2" onSubmit={submitEmail} noValidate>
              <Input
                type="email"
                autoComplete="email"
                placeholder="you@example.com"
                aria-label="Email address"
                size="xl"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
              <Button type="submit" size="xl" className="w-full">
                <Mail aria-hidden="true" />
                Continue with email
              </Button>
              {moves}
            </form>
          </>
        )}

        {error && (
          <div role="alert" className="text-center text-ui text-status-danger">
            {error}
          </div>
        )}

        {onBack && (
          <Button variant="ghost" size="xl" className="w-full" onClick={onBack}>
            Not now
          </Button>
        )}
      </div>
    </main>
  );
}
