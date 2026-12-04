import { parentPort } from "node:worker_threads";
import { diffLines } from "diff";

export interface CountRequest {
  id: number;
  prior: string;
  current: string;
}
export interface CountReply {
  id: number;
  counts: { added: number; removed: number } | null;
}

parentPort?.on("message", ({ id, prior, current }: CountRequest) => {
  const changes = diffLines(prior, current, { timeout: 100 });
  const counts = changes ? { added: 0, removed: 0 } : null;
  if (changes && counts)
    for (const change of changes) {
      if (change.added) counts.added += change.count;
      if (change.removed) counts.removed += change.count;
    }
  parentPort?.postMessage({ id, counts } satisfies CountReply);
});
