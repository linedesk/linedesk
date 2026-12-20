---
title: Set up with an AI agent
description: Let Claude Code, Claude, ChatGPT, Codex or another AI agent set up your business, assistant and number with you through a setup link.
topic: start
order: 3
updated: 2026-12-20
---

An AI agent can do the setup with you: your business, your assistant, when it picks up, urgent calls and a phone number. It asks one question at a time and suggests values you only confirm. It takes about 10 minutes. The agent asks before anything that costs money.

## Start your agent

1. A new workspace opens **Set up Linedesk with your AI agent**. Later, open [Assistant › General](app:assistant/general) or [Workspace settings › General](app:workspace/general) and click **With your AI agent**.
2. Under **Which agent**, pick yours: Claude Code, Claude, ChatGPT, Codex, GitHub Copilot, Gemini, Cursor or **Other**.
3. Click **Create a setup link**.
4. Follow the steps the page shows for your agent:
   - **Claude Code**: click **Open in Claude Code** to open the Claude desktop app with the prompt filled in. Or paste the prompt into an open session, or run the command shown in a terminal.
   - **Codex** and **Gemini**: run the command shown in a terminal.
   - **Cursor** and **GitHub Copilot**: click **Open in Cursor** or **Open in VS Code**, then send the prompt in Agent mode.
   - **Claude**: click **Open in Claude** and confirm the connector there. Then open a new chat, turn the connector on (**+ › Connectors**) and send the prompt.
   - **ChatGPT**: click **Open ChatGPT plugins**, click **+**, then **Add custom MCP server**. Fill in the form as the example shows (**Server URL** from the page, **No authentication**) and click **Create as a plugin**. Click **Install**, open a new chat, type @, pick **Linedesk setup** and paste the prompt.
   - **Other**: click **Copy prompt** and paste it into your agent. The prompt has the setup server in it, so the agent connects by itself.
5. Answer the agent's questions in the chat.

The page shows the progress while the agent works.

## What you do yourself

- On a server that bills its workspaces, start your free trial with your card on the setup page. The agent never asks for card details.
- Dial the forwarding code on your business phone, if you keep your number.
- Make the test call: click **Call Maya now** on the setup page.
- Connect a calendar, later, in [Assistant › Booking & calendar](app:assistant/booking).

## End the agent's access

The setup link works for 4 hours. At the end, the agent ends its own access. To end it earlier, click **End access**. A new link ends the one before.

## Good to know

- Only the workspace owner sees the setup page when the workspace is new. Owners and admins can open it later from the settings. The link acts with your role, in this workspace only.
- Creating a link needs a confirmed email address and a sign-in from the last 10 minutes.
- Before you give the agent your link, read the prompt: click **Show prompt**.
- With the agent's help, you can also change settings later. It reads the current settings first and changes only what you ask.

> **Note:** A server admin's setup link also sets up the server itself: phone carrier, speech, AI model, voice, email and sign-in. Claude and ChatGPT on the web can only reach a server with a public https address. See [Install](developers/install.md).

## Related

- [Sign up and set up](sign-up-and-setup.md)
- [Go-live checklist](go-live-checklist.md)
- [Connect an AI agent](connect-ai-agent.md)
- [Set up with an AI agent (partners)](partners/setup-with-ai-agent.md)
