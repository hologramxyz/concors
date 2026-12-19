import { useFiles } from "@/files/context";
import { WindowControls } from "./controls";

/** The window's buttons at the band's end; with the files sidebar open they sit at its top instead. */
export function BandWindowControls({ filesShown }: { filesShown: boolean }) {
  const { sidebar } = useFiles();
  return filesShown && sidebar.open ? null : <WindowControls />;
}
