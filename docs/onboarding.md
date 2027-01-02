# First-run setup

The desktop app shows the same chat prompt on first run and when returning to an empty workspace.
Only first run shows **Skip setup**. Sending a message creates a project and starts its first chat.
Shift+Enter adds a line.
The **New project** menu also offers **Open folder** and **Clone repository**. Choosing a project
from the menu carries the message into the chat as an editable draft. Canceling the picker keeps
the draft on the welcome screen.

Sign-in is optional when available. Machines, adding a bot and the iPhone app are under
**Explore Concors**; agent sign-in is in Settings.

The prompt can be skipped, never by Escape or a click outside, since those are meant for the
windows that open on top of it. **Set up Concors** in the account menu, or in Search as a command,
opens it again.

Where it stands is kept in `localStorage` (`concors.setup.v1`), per device and never reported:
open, or done (finished or skipped). It is kept while open because signing in replaces the app with
the sign-in screen. Whether it opens is decided once per launch, so someone who already has
workspaces is never stopped by it.

Older builds also had a five-step guided setup (machine, agents, project, phone, first agent) saved
under the same key. A device left part-way through it, or with a skipped step to resume, reads as
skipped.

The code is in `apps/desktop/src/setup/`: `store.ts` (what is saved, and whether the prompt opens),
`setup.tsx` (the first-run window), `project-start.tsx` and `welcome-composer.tsx` (the prompt).
`e2e/setup.spec.ts` walks it in the browser; every other spec starts with setup already skipped
(`e2e/support/setup.ts`).
