import { useContext, type ComponentProps, type ReactNode } from "react";
import { LinkMenu } from "@/agents/link-menu";
import { watchKey } from "@/direct-messages/chat-panel-state";
import { WatchLinkOpenerContext } from "./open-watch-link";

/**
 * A watch link in a message or a chat's text. In the app it opens the chat in place instead of the
 * browser (there is no web page behind it yet); where the app cannot (the phone), it is an
 * ordinary link. Its right-click menu keeps Copy link, since sending the link on is the point.
 */
export function WatchLinkAnchor({
  id,
  href,
  children,
  ...props
}: Omit<ComponentProps<"a">, "href" | "children" | "onClick"> & {
  id: string;
  href: string;
  children: ReactNode;
}) {
  const open = useContext(WatchLinkOpenerContext);
  const anchor = (
    <a
      {...props}
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      // Where focus goes back when the chat it opened beside the conversation closes.
      data-chat-key={watchKey(id)}
      onClick={(event) => {
        if (!open) return;
        event.preventDefault();
        open(id);
      }}
    >
      {children}
    </a>
  );
  if (!open) return anchor;
  return (
    <LinkMenu open={() => open(id)} openLabel="Open watch link" copy={href} copyLabel="Copy link">
      {anchor}
    </LinkMenu>
  );
}
