import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import {
  ApiError,
  type Me,
  type NativeSignInChoice,
  type SignInProviders,
} from "@concors/api-client";
import { useQueryClient } from "@tanstack/react-query";
import { AppState } from "react-native";
import { api } from "./runtime";
import { deviceStorage, tokenStore, machineCredentials } from "../platform/storage";
import { disablePush } from "../platform/notifications";
import { config } from "../config";
import { useDirectProfile } from "./profile-sheet";
import { nativeSignInPlatform } from "./sign-in-platform";
import { SignInError, signInWithAuthSession, type SignInOutcome } from "./sign-in";
import { useSignInProviders } from "./use-sign-in-providers";
import { savedAccount } from "./saved-account";

const lastAccount = savedAccount(config.apiUrl, deviceStorage);
const UNVERIFIED_RECHECK_MS = 5_000;

/** Any bearer works against the simulated API; it only has to exist for the session to restore. */
const DEMO_SESSION_TOKEN = "demo-session-token";

interface AuthState {
  me: Me | null;
  loading: boolean;
  error: string | null;
}
interface AuthContextValue extends AuthState {
  initializing: boolean;
  profile: ReturnType<typeof useDirectProfile>["profile"];
  openProfile(): void;
  direct: boolean;
  connectDirect(): void;
  /** `false` where the in-app browser sheet cannot run: the web preview. */
  signInSupported: boolean;
  /** `true` once this build and the API both support sign-in. */
  signInAvailable: boolean;
  signInProviders: SignInProviders | undefined;
  signInChecking: boolean;
  signInCheckError: string | null;
  retrySignInCheck(): Promise<void>;
  /**
   * Signs in, or creates an account, with the chosen method on the API's sign-in page in an in-app
   * browser sheet.
   */
  signIn(choice: NativeSignInChoice): Promise<void>;
  /** Opens the simulated account of a demo build. */
  exploreDemo(): Promise<void>;
  signOut(): Promise<void>;
  refresh(): Promise<void>;
  switchOrganization(organizationId: string): Promise<void>;
}
const AuthContext = createContext<AuthContextValue | null>(null);
export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error("Missing AuthProvider");
  return value;
}
export function AuthProvider({ children }: { children: ReactNode }) {
  const profile = useDirectProfile();
  const query = useQueryClient();
  const generation = useRef(0);
  const changingSession = useRef(false);
  const restored = useRef(false);
  const verified = useRef(false);
  const recheck = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [direct, setDirect] = useState(false);
  const [initializing, setInitializing] = useState(true);
  const [state, setState] = useState<AuthState>({ me: null, loading: true, error: null });
  const [platform] = useState(() =>
    config.demo || config.developmentDaemon ? null : nativeSignInPlatform(),
  );
  const providers = useSignInProviders(!!platform);
  const refresh = async () => {
    // A private-daemon test session is not a cloud login. Do not hydrate or send account tokens.
    if (config.developmentDaemon) {
      setState({ me: null, loading: false, error: null });
      return;
    }
    if (changingSession.current) return;
    const attempt = ++generation.current;
    try {
      await tokenStore.hydrate();
      await tokenStore.flush();
      if (!tokenStore.get()) {
        if (attempt === generation.current) setState({ me: null, loading: false, error: null });
        return;
      }
      // A launch opens on the account the API confirmed last time while it is asked again, so the
      // project and its machine connection do not wait a round trip for the same answer.
      if (!restored.current) {
        restored.current = true;
        const saved = await lastAccount.read();
        if (saved && attempt === generation.current) {
          setState((current) =>
            current.me ? current : { me: saved, loading: false, error: null },
          );
          setInitializing(false);
        }
      }
      const me = await api.getMe();
      if (attempt === generation.current) {
        verified.current = true;
        setState({ me, loading: false, error: null });
      }
    } catch (error) {
      if (attempt !== generation.current) return;
      if (error instanceof ApiError && error.status === 401) {
        tokenStore.set(null);
        await tokenStore.flush().catch(() => undefined);
        query.clear();
        setState({ me: null, loading: false, error: "Your session expired. Sign in again." });
      } else {
        setState((current) => ({
          ...current,
          loading: false,
          error: "Could not verify your session. Check your connection and retry.",
        }));
        // A saved account shown unverified is asked about again until the API answers, so an
        // expired session still returns to sign-in once the network is back.
        if (!verified.current) {
          clearTimeout(recheck.current);
          recheck.current = setTimeout(() => void refresh(), UNVERIFIED_RECHECK_MS);
        }
      }
    }
  };
  useEffect(() => {
    // Bootstrap reads SecureStore/network asynchronously; it does not derive render state.
    void machineCredentials
      .clear()
      .then(refresh)
      .catch(() => {
        setState({
          me: null,
          loading: false,
          error: "Could not clear saved machine access. Retry sign-out.",
        });
      })
      .finally(() => setInitializing(false));
    const subscription = AppState.addEventListener("change", (next) => {
      if (next === "active") void refresh();
    });
    // Invalidate pending authentication responses when the provider is removed.
    return () => {
      // eslint-disable-next-line react-hooks/exhaustive-deps
      generation.current++;
      clearTimeout(recheck.current);
      subscription.remove();
    };
    // refresh intentionally reads the current store, not a render's auth state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    // Signed out, expired or switched: the saved account follows what the API last said.
    if (!state.loading && !config.developmentDaemon && !config.demo)
      void lastAccount.write(state.me);
  }, [state.me, state.loading]);
  /** Runs one way of obtaining a session token, then loads the account it belongs to. */
  const startSession = async (
    authenticate: () => Promise<SignInOutcome>,
    failure: (error: unknown) => string,
  ) => {
    if (changingSession.current) return;
    changingSession.current = true;
    const attempt = ++generation.current;
    setState({ me: null, loading: true, error: null });
    try {
      await tokenStore.hydrate();
      if ((await authenticate()) === "cancelled") {
        if (attempt === generation.current) setState({ me: null, loading: false, error: null });
        return;
      }
      await tokenStore.flush();
      const me = await api.getMe();
      if (attempt === generation.current) {
        query.clear();
        setState({ me, loading: false, error: null });
      }
    } catch (error) {
      if (attempt !== generation.current) return;
      setState({ me: null, loading: false, error: failure(error) });
    } finally {
      changingSession.current = false;
    }
  };
  const signIn = async (choice: NativeSignInChoice) => {
    if (!platform) throw new Error("Sign-in is not available in this build.");
    await startSession(
      () => signInWithAuthSession(api, platform, choice),
      (error) =>
        error instanceof SignInError
          ? error.message
          : "Could not sign in. Check your connection and try again.",
    );
  };
  const exploreDemo = async () => {
    if (!config.demo) throw new Error("This is not a demo build.");
    await startSession(
      async () => {
        tokenStore.set(DEMO_SESSION_TOKEN);
        return "signed-in";
      },
      () => "Could not open the demo. Try again.",
    );
  };
  const signOut = async () => {
    if (config.developmentDaemon) {
      generation.current++;
      setDirect(false);
      query.clear();
      setState({ me: null, loading: false, error: null });
      return;
    }
    if (changingSession.current) return;
    changingSession.current = true;
    generation.current++;
    // UI unmounts daemon subscriptions immediately. Cleanup retains the credential until revoked.
    setState({ me: null, loading: true, error: null });
    query.clear();
    let error: string | null = null;
    try {
      await disablePush(api);
    } catch {
      error =
        "Signed out locally, but notification cleanup needs a connection. Disable Concors notifications in device settings if necessary.";
    }
    try {
      await api.signOut();
    } catch {
      error = "Signed out on this device. Server revocation will require a connection.";
    }
    try {
      await machineCredentials.clear();
      await tokenStore.flush();
    } catch {
      error = "Could not remove the saved session. Retry sign-out before closing the app.";
    }
    setState({ me: null, loading: false, error });
    changingSession.current = false;
  };
  const switchOrganization = async (organizationId: string) => {
    if (direct || !state.me) throw new Error("Sign in to switch organizations");
    if (changingSession.current) throw new Error("Another account change is still in progress");
    if (organizationId === state.me.session.activeOrganizationId) return;
    changingSession.current = true;
    const attempt = ++generation.current;
    try {
      await api.setActiveOrganization(organizationId);
      if (attempt !== generation.current) return;
      // Only change local scope after the server accepts the switch. Updating it directly
      // avoids a failed follow-up /me leaving old UI attached to a new server organization.
      // MachineProvider and WorkspaceHost remount on this scope, disposing old transports.
      setState((current) =>
        current.me
          ? {
              ...current,
              me: {
                ...current.me,
                session: { ...current.me.session, activeOrganizationId: organizationId },
              },
              error: null,
            }
          : current,
      );
    } finally {
      changingSession.current = false;
    }
  };
  return (
    <AuthContext
      value={{
        ...state,
        initializing,
        profile: profile.profile,
        openProfile: profile.openProfile,
        direct,
        connectDirect: () => {
          if (!config.developmentDaemon) throw new Error("No private daemon is configured.");
          query.clear();
          setState({ me: null, loading: false, error: null });
          setDirect(true);
        },
        signInSupported: !!platform,
        signInAvailable: providers.available,
        signInProviders: providers.providers,
        signInChecking: providers.checking,
        signInCheckError: providers.error,
        retrySignInCheck: providers.retry,
        signIn,
        exploreDemo,
        signOut,
        refresh: async () => {
          await Promise.all([refresh(), providers.retry()]);
        },
        switchOrganization,
      }}
    >
      {children}
      {profile.sheet}
    </AuthContext>
  );
}
