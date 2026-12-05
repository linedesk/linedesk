---
title: Webhooks
description: Send signed JSON to your own server when a call starts, when the assistant needs a lookup during the call, and after the call.
topic: dev-api
order: 3
app: assistant/advanced/webhook
updated: 2026-12-05
---

Each assistant has one webhook: one address on your server, with a switch for each of three hooks. Use it to greet known callers by name, look up an order status during the call, or save every finished call in your own system.

| Hook | When | Linedesk sends | Your server answers |
| --- | --- | --- | --- |
| **When a call starts** (`call_start`) | as a call comes in | the caller's number and saved contact | caller details as JSON, within 1 s |
| **During the call** (`during_call`) | when Maya needs one of your lookups | the lookup's name and the values the caller gave | `{"answer": "…"}`, within 7 s |
| **After the call** (`call_end`) | about 20 s after the call ends | the whole call | any 2xx |

## Add a webhook

1. Open [Assistant › Advanced](app:assistant/advanced/webhook). Only owners and admins can manage webhooks.
2. Under **Webhooks**, click **Add webhook**.
3. Enter the **URL**: a public `https` address on port 443 or 8443.
4. Under **Send**, tick the hooks you want.
5. Click **Add**. Copy the **Signing secret**. It is shown only once.

The switch next to the address turns the whole webhook on or off. Each hook has its own switch below it.

## Verify the signature

Every request is a `POST` with a JSON body and these headers:

- `Linedesk-Hook`: `call_start`, `during_call`, `call_end`, or `webhook.test` for a test send.
- `Linedesk-Delivery`: the delivery id, the same on every retry.
- `Linedesk-Signature: t=<unix seconds>,v1=<hex>`: an HMAC-SHA256 with your signing secret over `<t>.<raw body>`.

Compare in constant time and refuse old timestamps:

```js
const [, t, v1] = /t=(\d+),v1=(\w+)/.exec(req.headers['linedesk-signature'])
const expected = crypto.createHmac('sha256', secret).update(`${t}.${rawBody}`).digest('hex')
const ok = crypto.timingSafeEqual(Buffer.from(v1), Buffer.from(expected)) && Date.now() / 1000 - t < 300
```

## When a call starts

```json
{
  "hook": "call_start",
  "call_id": "call_…",
  "assistant_name": "Maya",
  "from_number": "+15035550123",
  "to_number": "+15035550100",
  "started_at": "…",
  "caller": { "contact_id": "ct_…", "name": "Sam Taylor", "name_confirmed": true, "company": null, "email": null }
}
```

Answer with flat caller details, for example `{"name": "Sam", "plan": "Premium"}`, or `{}`. At most 20 fields; texts are cut to 200 characters. Maya knows them during the call, and the greeting can use them: `Hi {{name|there}}, thanks for calling Brightwater.`

`caller` is null without a saved contact. `name_confirmed` is false when the name only came from what a caller said. Caller ID can be faked: answer nothing a stranger must not hear.

## During the call

Under **Lookups**, click **Add lookup** and fill in:

- **Name**: lower case, digits and `_`, for example `order_status`.
- **Use when**: when Maya should ask, for example "The caller asks where their order is".
- **Fields**: what Maya asks the caller for. Each has a **Field name**, a **Type** (**Text**, **Number**, **Yes or no**) and **Required**.

```json
{
  "hook": "during_call",
  "lookup": "order_status",
  "values": { "order_number": "1234" },
  "call_id": "call_…",
  "from_number": "+15035550123",
  "test": false,
  "caller": null
}
```

Answer `{"answer": "Order 1234 shipped on Monday, arriving Thursday."}`: a sentence or two that Maya passes on in her own words (cut to 500 characters). With no answer in 7 s, Maya says she cannot check right now and offers to take a message.

> **Warning:** `values` is what the caller said. Anyone can call and say any order number. Validate it like form input, and check it against something only the real customer knows (an email or ZIP code) before you answer with private data.

## After the call

```json
{
  "hook": "call_end",
  "call_id": "call_…",
  "direction": "in",
  "from_number": "+15035550123",
  "duration_sec": 95,
  "outcome": "message",
  "urgency": "normal",
  "title": "Water heater leaking",
  "summary": "…",
  "next_steps": [{ "text": "Call Sam back", "kind": "message" }],
  "transcript_text": "Maya: …\nCaller: …",
  "call_url": "https://app.linedesk.ai/#call/call_…",
  "recording_url": "https://app.linedesk.ai/v1/calls/call_…/recording?expires=…&signature=…"
}
```

The full payload also has the caller, caller details, transcript lines, noted fields, bookings and the transfer. `recording_url` works without sign-in for 24 hours. After that, use `GET /v1/calls/<id>/recording` with a workspace API key.

## Retries and switching off

- After the call: a 2xx within 10 seconds counts as delivered. Otherwise Linedesk tries again after 1, 2, 4, 8, 16 and 32 minutes (7 attempts, about an hour). Redirects are not followed.
- Call start and during the call are never retried: the caller is waiting.
- After 5 failures in a row, the webhook is switched off and shows why. Turning it on again resets the count.

## Test it

- In the webhook's **⋯** menu, click **Test: when a call starts**, **Test: during the call** or **Test: after the call**. Linedesk sends a signed example request; the toast shows what your server answered.
- Each lookup has its own **Test**, with made-up values.
- **Log** in the same menu shows each request, its result, attempts and time.
- Test calls send nothing at call start and after the call. During the call they ask like real calls, with `"test": true`.

On a self-hosted server, the API can answer lookups with made-up data: set `TEST_LOOKUP=on`, then use `https://<your server>/v1/webhooks/test-lookup` as the URL. Never turn it on where the assistant answers real callers.

## Good to know

- One webhook per assistant, at most 10 per workspace.
- Private, loopback and cloud metadata addresses are refused. On a self-hosted server, `WEBHOOK_ALLOW_PRIVATE_URLS=true` allows `http` and private addresses for development.
- Zapier's triggers are separate from this webhook. See [Zapier, Make and n8n](../zapier-make-n8n.md).
- Full reference: [docs/webhooks.md](https://github.com/linedesk/linedesk/blob/main/docs/webhooks.md).

## Related

- [REST API](api.md)
- [Greeting and languages](../greeting-and-languages.md)
- [Outbound calls API](outbound-calls-api.md)
