import { Worker } from "node:worker_threads";
import type { CountReply, CountRequest } from "./line-count-worker.ts";

type Resolve = (counts: CountReply["counts"]) => void;
let worker: Worker | undefined;
let nextId = 0;
const pending = new Map<number, Resolve>();

/** A single worker serves all checkouts. Only already-read text crosses this boundary. */
function startWorker() {
  const instance = new Worker(
    new URL(
      import.meta.url.endsWith(".ts") ? "./line-count-worker.ts" : "./line-count-worker.js",
      import.meta.url,
    ),
    { execArgv: [] },
  );
  const stopped = () => {
    if (worker !== instance) return;
    worker = undefined;
    for (const resolve of pending.values()) resolve(null);
    pending.clear();
  };
  instance.on("error", stopped);
  instance.on("exit", stopped);
  instance.on("message", ({ id, counts }: CountReply) => {
    const resolve = pending.get(id);
    pending.delete(id);
    if (!pending.size) instance.unref();
    resolve?.(counts);
  });
  instance.unref();
  return instance;
}

export function diffLineCounts(prior: string, current: string): Promise<CountReply["counts"]> {
  return new Promise((resolve) => {
    try {
      const instance = (worker ??= startWorker());
      const id = ++nextId;
      instance.postMessage({ id, prior, current } satisfies CountRequest);
      pending.set(id, resolve);
      instance.ref();
    } catch {
      resolve(null);
    }
  });
}
