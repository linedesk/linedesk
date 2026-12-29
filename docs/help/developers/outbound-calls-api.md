---
title: Outbound calls API
description: Have the assistant phone someone from your Linedesk number with call.dial, watch the call, steer it and try again when nobody answers.
topic: dev-api
order: 4
updated: 2026-12-20
---

`call.dial` makes the assistant phone a person now, from the workspace's Linedesk number, with a goal you give it. For example, confirm tomorrow's appointments from your own system or an AI agent.

## Who may dial

- A workspace API key with **Admin** access, or a personal key of an owner or admin. Members and member keys cannot dial.
- Over MCP the tool is `call_dial`. It is marked destructive, so the agent asks before it calls.
- Outbound calls must be on for the workspace. They are off for every new workspace. A server admin turns them on in [Server admin › Workspaces](app:admin/workspaces) with **Outbound calls**. On an existing Linedesk Cloud workspace, ask the Linedesk team.
- The workspace needs a phone number to call from.

## Start a call

```sh
curl -X POST "$LINEDESK_URL/v1/actions/call.dial" \
  -H "Authorization: Bearer $LINEDESK_KEY" \
  -H "content-type: application/json" \
  -H "idempotency-key: $(uuidgen)" \
  -d '{
    "to": "+15035550188",
    "goal": "Confirm the water heater repair tomorrow at 9 am. If the time does not work, offer to have the office call back.",
    "first_sentence": "Hello, this is Maya from Brightwater Plumbing & Heating, I am calling about your appointment tomorrow.",
    "retry": ["10m", "1h"]
  }'
```

| Field | Required | What it is |
| --- | --- | --- |
| `to` | yes | The number in E.164, with its country code. |
| `goal` | yes | What to find out, pass on or arrange, and when to end the call. 10 to 4000 characters. |
| `first_sentence` | yes | What the assistant says when the person picks up. |
| `language` | no | A language code such as `en` or `es`. Default: the assistant's main language. |
| `assistantId` | no | Which assistant calls. Default: the one that answers the workspace's first number. |
| `retry` | no | When nobody is reached, try again after these delays (see below). |

The answer:

```json
{ "ok": true, "rows": {}, "data": { "room": "outbound-…", "to": "+15035550188", "from": "+15035550100", "assistantId": "…" } }
```

The person sees the business number. The assistant speaks only after they pick up: first the first sentence, then the conversation towards the goal.

## Follow the call

- The call shows up in the inbox and in `calls_list` (direction `out`) once it rings.
- `calls_get` answers `live: true` while the call runs. Its transcript grows as the call goes on; pass `since_ms` (the last line's `at_ms`) to get only newer lines.
- After the call, it has a transcript and summary like every call, and the **After the call** webhook is sent with `"direction": "out"`.

## Steer a running call

`call.guide` gives the assistant a new instruction during the call. It follows it at once and over the goal where they differ. The transcript shows it as an instruction line.

```sh
curl -X POST "$LINEDESK_URL/v1/actions/call.guide" \
  -H "Authorization: Bearer $LINEDESK_KEY" \
  -H "content-type: application/json" \
  -d '{"callId":"call_…","instruction":"Offer Thursday at 2 pm instead; Monday is taken."}'
```

It needs the same rights as `call.dial` and works only on a call that has not ended. After a take-over or a transfer, the assistant is out of the conversation and ignores it.

## Try again when not reached

`retry` holds up to 5 delays, each a number and `m`, `h` or `d`, from 5 minutes to 7 days: `["10m", "1h", "1d"]`.

- Not reached means no answer, busy, failed to connect, or voicemail. The assistant leaves its message on voicemail, and the next try still rings.
- `m` and `h` count from the end of the last try. `1d` rings a day later at the time of day of the first call.
- No try rings between 21:00 and 08:00 in the workspace's time zone. It moves to 08:00.
- Each try is checked like a new `call.dial`; the tries stop when the person answers.
- `calls_get` shows `retry` (next try, tries left). `call.cancelRetry` with any `callId` of the tries stops the ones still to come.

## Limits

- 5 calls a minute and 200 a day per workspace. Beyond that: "Too many outbound calls at once: try again in a minute."
- Calls go only to numbers in the same country as the calling number. A server admin can allow more countries for a workspace.
- No emergency, premium or service numbers.
- The workspace's spending cap, billing and limit on calls at once apply as for any call.

## Errors

The answer is 409 with a sentence that says why, for example:

- "Outbound calls are not turned on for this workspace yet."
- "Calls can only go to numbers in the same country as the number they come from."

On a self-hosted server without LiveKit, the answer is "Outbound calls are not set up on this server (LiveKit is missing)."

> **Warning:** Outbound calls reach people outside your business and cost money. Laws on automated calls differ by country and state. You decide whom to call and are responsible for it.

## Good to know

- People in the workspace can also start outbound calls in the app. See [Outbound calls](../outbound-calls.md).
- Full reference: [docs/api.md, Outbound calls](https://github.com/linedesk/linedesk/blob/main/docs/api.md#outbound-calls-calldial).

## Related

- [REST API](api.md)
- [MCP server](mcp.md)
- [Webhooks](webhooks.md)
- [Your responsibilities](responsibilities.md)
