import { createElement, useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AvatarPlace } from "./avatar-place";

/**
 * One avatar that outlives the rows it sits in. A reply is drawn by one row while it is written
 * (StreamingReply) and by another once it is stored (the message list), and a bot's 3D character
 * that mounts again is blank until its material has loaded, a visible blink at the end of every
 * reply. So the conversation renders the avatar itself, through a portal into a node it keeps,
 * and each row only lends it a place: the node moves from the streaming row to the stored one in
 * the same commit, with the same character, canvas and pose.
 *
 * `keep(key, avatar)` is called during the conversation's render for every avatar to keep and
 * returns the place to put in the row; `portals()`, rendered after every `keep`, draws them. A
 * key not kept in a render lets its avatar go.
 */
export function useAvatarKeeper() {
  const [holders] = useState(() => new Map<string, HTMLSpanElement>());
  const kept = new Map<string, ReactNode>();
  const holder = (key: string) => {
    let node = holders.get(key);
    if (!node) {
      node = document.createElement("span");
      node.className = "inline-flex";
      holders.set(key, node);
    }
    return node;
  };
  // A node no row asked for this time has let its avatar go: forget it.
  useEffect(() => {
    for (const key of [...holders.keys()]) if (!kept.has(key)) holders.delete(key);
  });
  return {
    keep(key: string, avatar: ReactNode) {
      kept.set(key, avatar);
      return createElement(AvatarPlace, { key, holder: holder(key) });
    },
    portals() {
      return [...kept].map(([key, avatar]) => createPortal(avatar, holder(key), key));
    },
  };
}
