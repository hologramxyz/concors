# Bots, chats, channels and artifacts

Proposed product decisions for the local integration branch, December 20, 2026.

## One example

In #launch, Maya selects **Start a chat from this thread**, checks the messages to include and picks the website project. She can also ask the channel’s release bot to start it. Either path creates one project chat. Its card in #launch opens a side panel where teammates can follow the work. When the chat produces a release checklist, Maya selects **Share artifact**. The checklist now appears in the channel and in team Artifacts, linked to the same saved item.

## What belongs where

| Item     | What it owns                                                           | How it connects                                                                                                              |
| -------- | ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Bot      | A reusable identity, instructions and provider connection              | Can be asked directly or mentioned where it has access. Its sidebar shows shortcuts to chats it started.                     |
| Chat     | One work session, with one history, a project and a responsible person | Opens from the project, its originating thread or its bot. Each view points to the same session.                             |
| Channel  | A conversation, its members and the context selected for shared work   | A human or eligible bot can start a chat from a thread. Show status, a link and the result in that thread.                   |
| Artifact | A saved output such as a note, link or preview                         | A channel card references the saved item. Opening the item respects its audience and the underlying resource’s access rules. |

## Access and spending

- Keep direct messages and personal projects private by default. Review which thread messages, files and links will go to the agent before starting.
- Offer **Private**, **Can watch** and **Can steer** when attaching a chat to a channel. Watchers read the shared conversation. Steerers can send follow-ups. Keep tool approvals, billing and machine access with the responsible person. Recheck membership on each action.
- For bot-started chats, give the bot owner steering by default within their authorized scope. Show the initiating bot and who supplies the machine and provider account. Require explicit consent before giving someone access to a private session.
- Keep bring-your-own Devin and Grok Bot connections personal for the first pilot. A channel mention must never silently spend another member’s account. Team use needs an explicit shared connection and spending policy.
- Sharing an artifact from Personal creates a team copy. Sharing the output does not grant access to the source chat, provider account or local machine.

## What can be tested now

The local branches combine the personal provider picker, floating chat launcher, managed bot reply cards, read-only side panel and session outcome reports. Devin uses one capped session per bot. Grok Bot returns a webhook receipt and keeps results in Grok. The provider tests simulate delivery.

The next feature is **Start a chat from this thread** with context selection, shared access and an explicit artifact handoff. The older `feat/multiplayer` branch has a starting point for the dialog. The current side panel is requester-only. Live team viewing and steering still require client and server work.
