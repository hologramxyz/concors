# Tasks, bots and shared chats

## Find work

Tasks opens in List unless you previously chose Board. A task opens the coding session behind it. Reply there or open the same chat under Projects. The provider icon and state belong to that session. Hover over the project chat to see which bot started it. The task row shows its current assignee.

Choose **Bots** in the bottom right of the desktop app to search conversations or choose **New bot**. Open several chats side by side; when another does not fit, the oldest goes back to its icon in **Bots**, with what you typed. Each page remembers its open chats for the session. Use × to hide one and select it again in **Bots** to resume your draft. Bots you run yourself and managed bots share the dock. Only managed bots with direct messaging access can take assignments.

## Share a chat

Start a chat in a project. Choose **Only you** in its header and select a channel. You can also choose **Share a chat** in the channel composer and search for an existing chat by title or project. Confirm the audience before sharing. Channel members can read previous and future messages while your machine is connected. They cannot type into your session or approve operations on your machine.

The original session stays under Projects. Open the read-only view from the channel message or **Shared chats**. Replies to a channel message stay in its thread. You can save a shortcut, copy an answer or use **Fork from here** below an answer to take the conversation through that point. The fork icon in the header takes the full visible conversation. Both create a private, unsent draft using your own provider.

The panel shows the host and live session status. New shares with updated clients, machines and server also show tool calls in order. Expand a group to see the type, outcome and, when available, program, file count or exit code. Tool arguments, output, file paths and attachments are omitted from these summaries. Review the messages themselves for sensitive information before sharing. Older grants stay message-only. Stop sharing and share again to include tool activity.

Switching to Personal or another team keeps existing grants active. Choose the audience label to stop sharing. This ends live access and leaves existing forks intact.

## Share with a person or a bot

The chat's audience label lists channels, people and bots together. Pick one, choose **Can read** or **Can steer**, and add an optional message. A channel can only read. The chat goes to your private conversation with that person or bot, and a person also finds it under **Shared with you** in Projects. The same menu shows who has access, changes it, or stops it.

A chat a bot started for you is yours: its header shows **Started by** the bot beside the same audience label, and you share it with any channel, person or bot like a chat you started. A machine that has not been updated shares it only with the channel that asked for it.

**Can steer** lets a person send messages into your chat. Their message reaches the chat when your machine next reports, with their name on it, so your machine must stay connected.

Giving a bot **Can steer** hands it the chat: the message is its instructions, and it keeps the same chat, project and provider. Progress goes to your bot DM and the bot stays on your personal Tasks board. Existing channel shares of the chat still show new turns. Devin and Grok cannot be given a chat yet.

A channel thread can also start a fresh coding request. One message in the channel follows the work from start to result. You decide separately whether to share the conversation.

Each planning step can spend up to $0.25 in bot credits. Coding uses your own account. With automatic follow-ups, the bot receives the coding result and can request another pass or report completion. Your machine must stay connected. Approvals remain yours. Replying in the coding chat pauses further bot steps. Replying in the task’s channel thread does not: that reply goes to the bot. To continue, open the bot's status in the chat header and choose **Hand back**. To cancel, stop its access and interrupt any already-running work in the chat.

A request from a channel thread has a four-step maximum and a 30-minute limit. A bot given a chat has no time limit and stops at $5.00 of bot credits for that chat. Budget limits, missing results and failed checks may require your input. See [managed team pilot verification](managed-teams.md#pilot-verification) for setup and release checks.
