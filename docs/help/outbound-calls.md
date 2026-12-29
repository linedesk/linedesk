---
title: Outbound calls
description: Have your assistant phone a customer with a goal, follow the call live, steer it, and read the summary when it ends.
topic: calls
order: 6
app: outbound
updated: 2026-12-20
---

With outbound calls, Maya phones someone for you and works on a goal you give her, for example to confirm an appointment. She calls from your Linedesk number. Each call is filed with its transcript and summary, like any other call.

## Who sees it

**Outbound calls** shows in the sidebar for owners and admins, once outbound calls are turned on for the workspace. A server admin turns them on in [Server admin › Workspaces](app:admin/workspaces). On Linedesk Cloud, ask the Linedesk team.

## Start a call

1. Open [Outbound calls](app:outbound).
2. Click **New call** (N).
3. Under **Number to call**, enter the number with its country code. It must be in the same country as your business number.
4. Under **Goal**, write in full sentences what to find out, pass on or arrange, and when to end the call. For example: "Ask if Monday at 8 AM still works for the water heater install."
5. Check the **First sentence**: what Maya says when the person picks up. It starts as "Hello, this is Maya from Brightwater Plumbing & Heating."
6. Under **If not reached, try again**, choose **Don't try again**, one more try 10 minutes later, or three more tries (10 minutes, 1 hour and the next day at the same time).
7. If the workspace has more than one assistant, pick who calls under **Assistant**.
8. Click **Start call**.

The call opens on the right and shows **Ringing…**.

## Follow and steer the call

- The transcript grows while the call runs. Press L to listen in. See [Listen and take over](listen-and-take-over.md).
- To change course, type in **Instruction for Maya** at the bottom and press Enter. Only Maya hears it. The log under the transcript shows each instruction and whether it was sent.
- When the call ends, its summary shows under the goal. Click **Open in the inbox** to see the call there.

## If nobody answers

When nobody answers, the line is busy, the call fails or voicemail picks up, Maya tries again at the times you chose. On voicemail she leaves her message. A declined call ends the tries. No try rings between 9 PM and 8 AM in your business's time zone: it waits until 8 AM.

The call shows **Next try** with the time. Click **Cancel** to stop the tries still to come.

## Good to know

- Maya calls from the number she answers. Without one, she uses the workspace's first number. The workspace needs a number before it can call out.
- Calls to other countries are blocked, unless a server admin allows a country for the workspace.
- A workspace can start at most 5 outbound calls a minute and 200 a day.
- An AI agent or your own code can start the same calls through the MCP server or the API. See [Connect an AI agent](connect-ai-agent.md) and [Outbound calls API](developers/outbound-calls-api.md).

> **Warning:** Outbound calls reach people outside your business. Calling rules differ by country and state. Call only people who expect a call from you. See [Your responsibilities](developers/responsibilities.md).

## Related

- [Listen and take over](listen-and-take-over.md)
- [Call details](call-details.md)
- [More than one assistant](more-assistants.md)
