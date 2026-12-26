import { useState, type FormEvent } from "react";

/**
 * A form that shows its own errors and stays put while it works. It clears once the work is
 * done, unless `run` returns false: the form then has a further step to show.
 */
export function useSubmit(run: (form: FormData) => Promise<unknown>) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const onSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy) return;
    const form = e.currentTarget;
    setBusy(true);
    setError("");
    try {
      const done = await run(new FormData(form, (e.nativeEvent as SubmitEvent).submitter));
      if (done !== false) form.reset();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Request failed");
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, onSubmit: (e: FormEvent<HTMLFormElement>) => void onSubmit(e) };
}
