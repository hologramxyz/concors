import { delimiter } from "node:path";
import { installTestCodexProfile } from "../../packages/daemon/src/terminal/testing/profile.ts";

export function useTestCodex(directory: string): () => void {
  const path = process.env["PATH"];
  process.env["PATH"] = installTestCodexProfile(directory) + delimiter + (path ?? "");
  return () => {
    if (path === undefined) delete process.env["PATH"];
    else process.env["PATH"] = path;
  };
}
