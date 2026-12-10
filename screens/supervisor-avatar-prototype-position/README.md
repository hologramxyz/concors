# supervisor-avatar-prototype-position

The Supervisor's chat in the prototype (origin/prototype-bot-customize, e2204033, left) and the
port (feat/supervisor-customize, right), 1360x850, light and dark, test data only.

- `side-by-side-*`: the whole window, at the top of the chat and scrolled so text passes under
  the avatar; `side-by-side-avatar-crop-*`: the avatar, its name card and the fade, close up.
- `prototype-*` and `port-*`: the single shots.
- `port-waiting/`: the port with 3 items waiting, the "Needs you 3" label under the name card.
- `ship/`: ship/ux-dec-10, the same place with the default Supervisor mark.

Measured in both, light and dark: avatar 40x40 at (765, 14); name card 71x20 at (749, 63); fade
768x56 at (401, 8), `linear-gradient(in oklab, background 0%, transparent 100%)`; the chat's
timeline leaves 89.6px at its top. No difference in position, size or gradient.

Differences outside them, not changed: the prototype's header has its Chat and Kanban switch
(bots and Kanban are not on this branch); its chat column is 768px of text against this branch's
664px, with larger text and a "Worked for 0s" line under each reply; the character's pose is
whatever it was doing at the moment of capture.
