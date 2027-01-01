# Personal work and the Teams pilot

## Personal work

Open **Tasks** to see your own coding sessions across connected machines. Each conversation gets one card automatically. When several machines are connected, the cards show where each session runs. The first visit opens **List**. On desktop you can switch to **Board** and keep that preference.

Use **Filter tasks** to search by project, repository, status, agent or machine. Combine filters to narrow the results. **Display options** switches between List and Board and lets you group, sort, show or hide task details, and restore dismissed tasks.

By default, tasks appear in three groups. **Needs you** shows pending questions, approvals, paused queues, stopped turns and unread results with explicit choices from the agent. **In progress** shows elapsed time, queued messages and background agents. Finished reports appear in **Completed**. The collapsed header counts unread replies. A dot marks each unread result until you open its chat. Expand **Earlier** to see older results. Looking at the board leaves unread replies alone and uses no bot credits.

When the agent proposes actions, each button sends the reply shown above it to that same chat. Choose **Dismiss** to close the task without sending a reply. You can also type your own follow-up.

On desktop, open a card or list row to review the current turn and reply directly to that same session. Choose **Open chat** for the original conversation. Use the arrows to step through requests in the order shown on the board or list, or choose the chat name to open the full conversation. For a single choice, press its letter and Enter to confirm. After an answer, the popup advances to the next request and closes when the queue is clear. On a phone, every card opens its chat.

A review can include a brief explanation and a suggested choice from the agent’s provider. Use **More actions** to inspect the command or file changes. For a suggested written answer, press Tab to fill it in, edit it if needed, then choose **Confirm**. Suggestions always wait for you to act. Older machines may show only the agent’s last message.

You can also answer a short question or allow a simple command once directly on a card.

Existing personal groups remain available under **Channels** on their original machine. Open an update or choose a conversation to reply to that agent. The channel stores its name and chat references on this device for the current account and machine. Agents keep separate histories. Removing a channel leaves the chats in place.

Tasks is private and works without a team. Joining a team doesn’t change the board. Manual tasks, personal bot boards and team boards are hidden. Existing records are preserved. Opening a card or grouping chats in a personal channel keeps the conversation private.

Choose **Personal** at the top of the sidebar and open **Artifacts**. You’ll see project previews and any previews you or an agent named, including those started outside projects. Links or notes saved by personal bots appear under **From your bots**. Choose a team in the same sidebar menu to see its shared links and notes without leaving Artifacts. Opening a note from a conversation takes you to its own view. You can switch back to your previews even if the team service is unavailable.

Use **… → Share with team** on a personal note or link and choose the team. **View** opens the new copy. Future edits or deletions affect only the copy you choose. Your original stays private. Sharing a link leaves the destination’s access rules unchanged.

Use **… → Edit** to change the title, text or HTTPS link, or **… → Delete** to remove it after confirmation. Everyone on a team can edit or delete its saved artifacts. Conversation cards follow edits and disappear when the artifact is deleted. Deleting a link leaves the linked page alone.

To share a running project preview, choose **Share with team** beside the preview and enter a deployed HTTPS link your teammates can open. Concors doesn’t publish the local server or grant access to your machine. Use **Stop** to shut down a running preview.

## Personal bots

On desktop, open the bots at the top right (or in the lower right, if **Settings → Appearance → Bot placement** puts them there) and choose **New bot**, or **Explore Concors → Add a bot** in the sidebar. On the phone, open **Bots → New bot** in the header.

Pick a template under **Create on Concors**. **Custom** also takes a name and instructions. If external connections are unavailable, the dialog opens directly to templates. Select **Change** to adjust where it runs and who has access. Choose **Continue** to customize the avatar, then **Create bot**. If **Connect your bots** is available, you can also connect Devin or Grok Bot. Those bots run on their own service. Rename the bot and adjust its model or instructions later. A private bot in a team workspace stays private. It cannot join team channels.

- **This computer**, or the name of another machine, is the first choice on a connected, updated machine. A saved runtime takes priority. Pick an installed agent such as Codex or Claude Code and a model. The bot has its own private chat and folder on that machine. You can start without any projects. It can find and read coding chats, start agents and send work across projects. You handle approvals. Keep the machine online. Sign in through the chat if prompted. Provider limits and charges apply. You can edit the role and responsibilities in **Bot settings**. Removing the bot takes it out of the directory and stops its access to coding chats.
- **Concors Cloud** uses bot credits and can reply while your machine is offline. Coding work still needs a connected machine. Managed bots require access to the Teams pilot.

On desktop, open **Bots** in the bottom right to search your bots, read a preview or start a new chat. A chat floats over the current page. Drag the top or left edge to resize it. Choose **Expand** to open the full chat and **Collapse** to return. The × hides a chat and keeps its draft in **Bots**. Each page remembers its own chats until you quit. In narrow panes, use **All bots** in the chat header to return to the list. Use **Channels → +** in Personal to mention managed bots together.

A coding chat a bot starts belongs to the project where it runs. Hover over its project row to see who started it. Its result card opens the original project session for the host. Shared sessions appear in the channel’s **Shared chats** tab. Older chats and servers may lack the bot or channel information. The original action card can still show the result.

For shared work, open a team workspace and choose **My team** under **Who is it for**. Team bots always use Concors Cloud, so the dialog switches to it for you. A personal agent bot cannot be converted into a team bot. See [personal bot tradeoffs and alternatives](personal-bot-tradeoffs.md) before choosing.

## Ask a bot from a task

Choose **Ask** on a session card in **Tasks**, or type in **Ask a bot about this** below a desktop review and press Enter. Pick a bot or type its handle and your request, such as `@editor Check this session and suggest the next step`. If two bots share a name, choose the one you want. Review which account will pay, select **Send to @editor**, then **Open bot chat** to follow the work. You can also stay in the original chat while the bot works.

The private request includes the project and session IDs. The bot can read the coding chat and send follow-ups on your connected machine. **Your agent** uses your provider account. **Concors Managed** uses your bot credits, including when you ask a bot from your selected team. Ordinary chat replies go directly to the coding agent.

## Teams pilot

Teams is available only to designated pilot admins. Sign in to Concors with the approved GitHub account. Connecting a repository or receiving an invitation cannot enable the pilot. The server setup guide in `concors-server/docs/managed-team-pilot.md` covers the GitHub sign-in list and manual credit grants.

For pilot admins, the sidebar has **Tasks**, **Pull requests** and **Artifacts**, then **Channels** and **Projects**. Use the account menu to invite people or manage the team. Check personal bot credits under **Settings → Account & team → Bot credits** on desktop or **Settings → Usage** on mobile. Open `/?view=teams` to get to Teams with your machine offline.

1. Create a team in **Settings → Team**, or with **Create a team** in the account menu. With the team’s workspace selected, go to **Settings → Team → Members**, enter a teammate’s verified Concors email and choose **Send invite**. They must already have a pilot account. They can review the invitation in their email, sign in with GitHub and choose **Join team**, or accept inside **Settings → Team**. The sender or owner can resend or revoke a pending invitation. Resending gives them a fresh link valid for 30 days.
2. Use **Bot chats → New bot** to set up an assistant or **+** beside **Channels** to create a team channel. Person-to-person direct messages are hidden. Existing conversations are retained. Choose private for a limited audience. Only the team owner can change visibility afterward. Human messages use no bot credits. If Maya and a bot share a name, type `@Maya` to reach the person or pick `@bot:maya` to ask the bot. Use the channel settings to choose which activity marks the room unread on this device.
3. In a bot DM, type your request or press **Ctrl+D** to dictate. The bot’s avatar animates until text starts appearing. Leave the conversation or reload the app and reopen it to catch up on the same reply. Use the buttons below a reply to copy the answer or give feedback. **Ask again** puts a previous prompt back in the composer for you to edit before sending. Each mentioned agent has up to 12 steps, 2 minutes and its credit reservation to answer. Use the links under a reply to open notes or pull requests.
4. For coding work, ask the bot in a DM or mention it in a channel or reply. The bot uses your connected machine and your accounts, even if someone else created the bot. Name the workspace when more than one could match. The bot can find open workspaces, look up sessions, start or follow up on coding work, and request a pull request review. With the machine disconnected, the bot can still use team tools. For a merge, choose **Confirm merge**, check the repository, pull request and commit, then choose a merge method. If the branch changes, the merge stops. If the bot specified a different commit, ask it to review the new one.
5. In a channel, each piece of coding work is one message. It shows the task’s name, its status, **Open** and what the bot is doing now, and it changes in place until the result. Open its thread to pause, resume, finish or stop it. A retry the machine has already taken ends as soon as its chat starts on it, and one that finishes first is still not counted as done. From an app that is not connected to the task’s machine, the turn already running finishes first, and the message says **Stopping** or **Pausing** until it has. A reply there goes to the bot without an @. To talk to someone else, name them. If the task is stuck, the message says why and offers the next step, such as **Sign in** or **Try again**. Only the person who asked can open the coding chat or use the controls.
6. Keep Concors open and connected while the bot works. You can switch screens. After 15 minutes a pending request waits for you to select **Run now**. If the app fails to claim a pending request, you can retry it manually. If an action finishes while the server is unreachable, the card shows **Waiting to sync**. Concors retries the status update when you reconnect or reopen the app with the same account. Claimed work is never replayed. Keep the window open until a read syncs. If you close it, Concors can still report completion, but the bot may need you to request the read again. The app shares workspace, tab and session names and IDs with managed inference on demand through the read-only `concors_control` tool. In a DM, only you see the action card and its **Result**. A bot can include information it reads in its reply to the room.
7. Open **Artifacts** in your team workspace for shared links and notes. Switch to **Personal** in the sidebar to open, copy, rename or stop your previews.
8. **Pull requests** is the app’s own page, grouped by project and machine.

Managed inference spends the prompting person’s prepaid balance. Each addressed agent reserves up to $0.25, then charges the provider-reported cost plus 10%, rounded up to a microdollar and capped at that reservation. Unused credit is returned. Local coding uses the subscription configured on the sender’s machine. New balances start at zero. Each bot needs $0.25 available, including for a follow-up. Ask the pilot operator for a grant. There is no self-service checkout.

## Bot settings

Choose your bot in **Bot chats**. On desktop select **Expand**, then **Bot settings**.

- **General** shows the character, model and job. Owners can customize the character, choose a model or select **Edit bot** to change the name, role and responsibilities.
- **Access** shows the bot’s channels that you can see. Owners can add the bot to a channel and manage private sharing. Anyone in a channel with the bot can mention it there.
- **Automations** is private to the owner. You can switch tabs while drafting an automation or copying a webhook token. Closing settings clears unsaved drafts and hides the token.

### Profile

For bots you own, you can also select the team’s workspace, open **Settings → Team** and choose **Edit** beside the bot’s name. Enter an optional **Role** such as “Release manager” and describe the work under **Responsibilities**. For example, “Check release blockers and list any that still need an owner.” People who can use the bot can read both fields. The bot receives them on each new request, including scheduled runs.

Renaming changes the handle for future @mentions. The bot keeps its conversations, character, sharing and schedules. Existing job descriptions appear under **Responsibilities**.

### Models and automations

When creating a bot or opening one you own, select its model to compare providers. The picker lists one reviewed model per provider. Type a model or provider name to filter the choices. The price columns estimate input and output costs per million tokens before the 10% usage fee. The selected model applies to the whole bot, including its scheduled runs. If a model is retired, the owner must use **Replace model** in the bot chat before messages and scheduled runs can use credits again.

Open **Settings → Automations → New automation**. Enter a name and the prompt you want repeated. Choose days and a time in your local time zone, a fixed interval, or an incoming webhook. Scheduled runs keep the time zone saved at creation, including daylight saving changes. You can pause a trigger, change it or delete it from the same panel.

Automations run on the server with the owner’s credits and post results to the owner’s private bot conversation. The app can be closed. Use them for work such as summarizing recent messages or preparing a briefing. They cannot open a workspace or control a machine. Each run needs at least $0.25 available. If a run is skipped, the panel shows why.

For a webhook, save the URL and the **Authorization** header value shown at creation. Configure your integration to POST to the URL with that header. Use a unique **Idempotency-Key** per event and reuse it for retries. A webhook runs the saved prompt at most once every 15 minutes. The server ignores the request body. Keep the token private. **Replace token** immediately invalidates the previous token.

## Existing board data

Managed bots and coding sessions with a board binding still have their existing `concors_kanban` access. A team bot can update shared data even in response to a private request. These records do not appear in **Tasks**. A personal coding session has no implicit access to a team board.

## Pilot verification

Use an isolated API instance and database migrated through `0056_session_outcome`. Start with all sharing and job flags off. Use two test accounts in the same channel and a private test project on each machine. Confirm that the viewer cannot open the host’s project or act on their approvals. Leave real credentials and customer data out of the test project.

1. **Compatibility.** With flags off, open a project, reply from Tasks and create a private bot. Cancel bot creation from a channel and check the draft stays intact. Confirm that an older server with no completion field shows a launch as Started until an outcome is known.
2. **Sharing.** Enable `CHAT_SHARES_ENABLED` on the isolated server. Share a coding chat. The channel gets previous and future conversation text. Check that a new share shows tool summaries without raw arguments or output and that a previous grant still shows messages only. Check that the viewer can read, save and fork at a specific reply, and that only the host can approve. A fork is an unsent draft on the viewer’s machine. Stop sharing and verify that live access ends while the private fork remains.
3. **Discovery.** Add `CHAT_DISCOVERY_ENABLED`. Check the channel’s **Shared chats** tab and start a chat from a thread. Review the context before sending. Check the audience of saved outputs.
4. **Bot work.** Add `BOT_JOBS_ENABLED`. Ask a channel bot for a goal with a clear completion condition. Check host billing, private approvals and progress in the thread. From Tasks and from a project chat, check that **Assign to bot** continues that session. Confirm a teammate cannot see the private request or approve its actions. A failed launch or coding turn must never show a green success. Stopping the request prevents new steps. Interrupt already-running work separately in the coding chat.
5. **Optional continuation.** Only after a successful manual run, enable `BOT_JOB_CONTINUATION_ENABLED` and select one follow-up. Check the stated spending limit before assigning. Check pause, hand back and stop. The planner may use private completion text as evidence. Each step reserves up to $0.25 of bot credits in addition to coding provider usage.

Disable the flags in reverse order and stop any grants or requests still in use. The relay is process-local, so use one server replica. Verify live providers separately before a wider rollout.

The browser suite uses matching app and server checkouts with dependencies installed, a disposable PostgreSQL database, two clients and two daemons. It uses scripted models and creates disposable identities, credits and workspaces. Both managed tests skip without the two environment variables.

```sh
CONCORS_TEAM_SERVER_DIR=/path/to/concors-server \
TEST_TEAM_DATABASE_URL=postgresql://localhost/concors_team_test \
pnpm exec playwright test e2e/managed-team.spec.ts e2e/managed-sharing.spec.ts
```
