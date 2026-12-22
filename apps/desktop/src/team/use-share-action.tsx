import { useState } from "react";
import { describeAuthError } from "@/auth/auth-state";

export function useShareAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const run = async (action: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (reason) {
      setError(describeAuthError(reason));
    } finally {
      setBusy(false);
    }
  };
  return {
    busy,
    run,
    error: error && (
      <p role="alert" className="text-xs wrap-anywhere text-status-danger">
        {error}
      </p>
    ),
  };
}
