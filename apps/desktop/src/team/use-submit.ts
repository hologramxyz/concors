import { useState, type FormEvent } from "react";

/** A form that shows its own errors and stays put while it works. */
export function useSubmit(run: (form: FormData) => Promise<void>) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const onSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy) return;
    const form = e.currentTarget;
    setBusy(true);
    setError("");
    try {
      await run(new FormData(form, (e.nativeEvent as SubmitEvent).submitter));
      form.reset();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Request failed");
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, onSubmit: (e: FormEvent<HTMLFormElement>) => void onSubmit(e) };
}
