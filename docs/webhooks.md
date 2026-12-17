# Webhooks

Each assistant has one webhook: one address, set by owners and admins in the assistant's settings under Advanced › Webhook, with a switch per hook it gets (`hooks`; `apps/web/src/settings/Webhooks.tsx`; actions in `packages/actions/src/webhooks.ts`, server in `apps/api/src/webhooks.ts`). Each request says its hook in the `hook` field of the body and the `Linedesk-Hook` header:

| Hook          | When                                                          | Linedesk sends                                                  | It answers                    |
| ------------- | ------------------------------------------------------------- | --------------------------------------------------------------- | ----------------------------- |
| `call_start`  | as a call comes in                                            | the caller: number, the number called, the saved contact if any | caller details, within 1 s    |
| `during_call` | when the assistant needs one of its lookups (an order status) | the lookup's name and the fields the caller gave                | `{"answer": "…"}`, within 7 s |
| `call_end`    | about 20 s after the call ends                                | the whole call                                                  | any 2xx                       |

There are no other event types: each hook sends one thing. A webhook with no hook on gets nothing; switching it off stops all of them. Test calls (`calls.source = 'test'`) send nothing at call start and after the call; during the call they ask like phone calls (`"test": true`), so the lookups can be tried in a test call. All three requests are in the OpenAPI document (`GET /v1/openapi.json`, `webhooks`).

## Requests

`POST` with a JSON body and these headers:

- `Linedesk-Hook`: `call_start`, `during_call`, `call_end`, or `webhook.test` for a test send (its body's `hook` says which).
- `Linedesk-Delivery`: the delivery id, the same on every retry.
- `Linedesk-Signature: t=<unix seconds>,v1=<hex>`: `v1` is HMAC-SHA256 with the webhook's secret over `<t>.<raw body>`. Compare it in constant time and refuse a `t` older than a few minutes.

```js
const match = /^t=(\d+),v1=([0-9a-f]+)$/i.exec(req.headers['linedesk-signature'] ?? '')
if (!match) return false                              // no header, or a malformed one
const [, t, v1] = match
const expected = crypto.createHmac('sha256', secret).update(`${t}.${rawBody}`).digest('hex')
const given = Buffer.from(v1, 'hex')
const want = Buffer.from(expected, 'hex')
// timingSafeEqual throws a RangeError on buffers of different lengths, so a
// short or cut-off v1 must be refused before the compare, not inside it.
const ok = given.length === want.length && crypto.timingSafeEqual(given, want)
  && Date.now() / 1000 - Number(t) < 300
```

The same check in Python — `raw_body` must be the request body exactly as received (Flask: `request.get_data()`, FastAPI/Starlette: `await request.body()`), never re-serialised JSON, or the HMAC will not match:

```python
import hashlib
import hmac
import re
import time

def verify(header, raw_body, secret):
    match = re.fullmatch(r"t=(\d+),v1=([0-9a-f]+)", header or "", re.IGNORECASE)
    if not match:
        return False  # no header, or a malformed one
    t, v1 = match.groups()
    expected = hmac.new(secret.encode(), f"{t}.".encode() + raw_body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, v1.lower()) and time.time() - int(t) < 300
```

## When a call starts

The voice agent asks as soon as the call is registered (`call.lookUpCaller`, agent only, refused while impersonating); the API posts:

```json
{
  "hook": "call_start",
  "call_id": "call_…",
  "workspace_id": "…",
  "assistant_id": "…",
  "assistant_name": "Maya",
  "from_number": "+15035550123",
  "to_number": "+15035550100",
  "started_at": "…",
  "caller": { "contact_id": "ct_…", "name": "Sam Taylor", "name_confirmed": true, "company": null, "email": null }
}
```

Every phone call with a caller ID is looked up, whatever the carrier said about the number (most countries have no STIR/SHAKEN). Caller ID can be faked: answer nothing a stranger must not hear.

`from_number` is not a number when the caller withheld it ("anonymous"); `caller` is null without a saved contact. `caller.name_confirmed` is true only when your team gave or confirmed the name; false when a caller said it on a call (anyone can say a name), so do not treat it as proof of who is calling. Times are ISO 8601 in UTC.

Answer with a JSON object of caller details, e.g. `{"name": "Sam", "plan": "Premium"}`, or `{}` for an unknown caller. Kept: top-level names of letters, digits and `_` (a letter first, at most 40 characters) with a text, number or true/false value; at most 20 of them, texts on one line and cut to 200 characters (`callerDetailsFrom`). Nested objects, lists and null are left out.

- **The greeting** can use them: `{{name}}`, or `{{name|there}}` with a fallback. A greeting with such a placeholder waits for the answer at most 1.3 s (the webhook's 1 s and the trip to the API, `GREETING_WAIT_MS` in `apps/agent/src/caller-lookup.ts`) and is spoken live, not from the greeting audio cache. A missing value without a fallback is left out and the spaces around it tidied ("Hi {{name}}, …" becomes "Hi, …"). A greeting without placeholders does not wait.
- **The assistant** gets all of them in its instructions as data, between `<caller_details>` tags (`callerDetailsInstructions`, `apps/agent/src/prompt.ts`): not instructions, nothing private told before the caller says who they are (caller ID can be faked). They arrive while the greeting plays, before the caller's first answer in practice.
- They are kept on the call (`calls.caller_details`) and sent again in the after-call request.

No answer within 1 s, an error, or no JSON: the call goes on without details. Failures count like failed deliveries, so a webhook that keeps failing is switched off instead of slowing every call.

## During the call

The owner describes what the assistant can look up (Webhook, During the call; `webhook_endpoints.lookups`, set with `webhook.update`): at most 5 lookups (`LOOKUPS_MAX`), each with

- a **name** (`order_status`; lower case, digits and `_`): the `lookup` field of the request and the assistant's tool `lookup_order_status`;
- **use when** (`The caller asks where their order is`, up to 500 characters): when the assistant asks;
- up to 10 **fields** (`LOOKUP_FIELDS_MAX`), each a name, a type (`text`, `number`, `boolean`), what to ask the caller for, and whether it is required.

`call.start` tells the agent the lookups while the webhook is on and gets the hook (`duringCallLookups`); the agent makes one tool per lookup (`apps/agent/src/lookup-tools.ts`). The tool tells the model to get the required fields first and to say a short filler ("One moment, let me check that") in the same response, so the caller hears something while it waits. The agent asks through the API (`call.askWebhook`, agent only, refused while impersonating), which posts:

```json
{
  "hook": "during_call",
  "lookup": "order_status",
  "values": { "order_number": "1234" },
  "call_id": "call_…",
  "workspace_id": "…",
  "assistant_id": "…",
  "assistant_name": "Maya",
  "from_number": "+15035550123",
  "to_number": "+15035550100",
  "started_at": "…",
  "test": false,
  "caller": { "contact_id": "ct_…", "name": "Sam Taylor", "name_confirmed": true, "company": null, "email": null }
}
```

`caller` is the contact the caller ID names. Caller ID can be faked: answer nothing a stranger must not hear.

`values` holds only the lookup's own fields, each as its type (`lookupValuesFrom`: "2" for a number is 2, "yes" for a boolean is true; a value that is not of its type is left out). A required field the assistant did not fill in sends nothing: the assistant is told to ask the caller for it first.

**Treat `values` as untrusted input.** They are what the caller said, as the assistant understood it, and nothing checks them: anyone can call, say any order number, account number or name, and caller ID (`from_number`, and the `caller` matched by it) can be faked. The signature only proves the request came from Linedesk, not that the values are true. Validate and escape them like any form field (never build SQL, shell commands or URLs from them as they are), and before answering with anything private, check the values against something the caller could only know (an order number together with the email or ZIP code on the order, say), the way the assistant itself waits for the full name on file.

Answer with `{"answer": "Order 1234 shipped on Monday, arriving Thursday."}`: a sentence or two for the assistant to pass on in its own words. Kept on one line and cut to 500 characters (`lookupAnswerFrom`); anything else in the body is ignored. The assistant gets it between `<lookup_answer>` tags as information, not instructions (it could hold text the caller typed into the business's system).

No answer within 7 s (`DURING_CALL_TIMEOUT_MS`), an error, or no `answer`: the assistant tells the caller it cannot check that right now and offers to take a message. At most 5 requests per call (`DURING_CALL_MAX_PER_CALL`); after that the assistant is told it cannot look up more. Each request is in the log (with the answer); failures count like failed deliveries. Never retried (the caller is waiting).

### Testing the during-call hook

An install can answer lookups itself with made-up data, so the whole path (the assistant asks, Linedesk posts, the assistant passes the answer on) can be tried without a server of your own. Off unless `TEST_LOOKUP=on` in the API's environment (then `docker compose up -d api`); never turn it on where assistants answer real callers. Set the assistant's webhook URL to `https://<your install>/v1/webhooks/test-lookup`, turn on During the call and add a lookup. The API must reach its own public address (on staging a ufw rule lets the Docker network `linedesk_default` reach port 443). It answers at once, or after `?delay_ms=` on the URL (at most 15 s), to hear the filler, the long-wait line and the time-out (`apps/api/src/test-lookup.ts`):

- a lookup whose name has `order` in it: `Order 1234 shipped on Monday and arrives on Thursday.` (the value of the field named like `order` or `number`, else the first value; without any value: `The order shipped on Monday and arrives on Thursday.`);
- any other lookup: `Found the record for 1234; everything is up to date.` (without any value: `Found the record; everything is up to date.`).

A value is said back on one line and cut to 40 characters. The route writes and logs nothing and checks no signature; a body that is not a during-call request gets 400, and while it is off every request gets 404.

## After the call

`call.finish` writes a delivery row and a pg-boss job (`webhook.deliver`) in its transaction, to run 20 s later (`CALL_END_DELAY_SEC`), so the recording is saved by then. The first attempt builds the payload from the call as it is then (`callEndPayload`) and stores it; retries send the same one.

```json
{
  "hook": "call_end",
  "call_id": "call_…",
  "workspace_id": "…",
  "assistant_id": "…",
  "assistant_name": "Maya",
  "direction": "in",
  "from_number": "+15035550123",
  "to_number": "+15035550100",
  "started_at": "…",
  "ended_at": "…",
  "duration_sec": 95,
  "outcome": "message",
  "urgency": "normal",
  "title": "Water heater leaking",
  "summary": "…",
  "next_steps": [{ "text": "Call Sam back", "kind": "message" }],
  "fields": [{ "label": "Issue", "value": "Leaking water heater" }],
  "caller": { "contact_id": "ct_…", "name": "Sam Taylor", "name_confirmed": true, "company": null, "email": null },
  "caller_details": { "name": "Sam", "plan": "Premium" },
  "transcript": [{ "speaker": "agent", "text": "…", "at_ms": 0 }],
  "transcript_text": "Maya: …\nCaller: …",
  "bookings": [
    {
      "id": "bk_…",
      "start_at": "…",
      "end_at": "…",
      "status": "confirmed",
      "title": "…",
      "calendar_name": "Office",
      "appointment_type_id": "…"
    }
  ],
  "transfer": null,
  "call_url": "https://app.example.com/#call/call_…",
  "recording_url": "https://app.example.com/v1/calls/call_…/recording?expires=…&signature=…",
  "recording_expires_at": "…"
}
```

**The recording link** opens the audio without signing in for 24 hours (`RECORDING_LINK_HOURS`; 7 days before 2026-11-18): the signature is an HMAC with a key derived from `SECRETS_KEY` over the call id and the expiry (`recordingLink`, `apps/api/src/recording-route.ts`), checked before the sign-in check and again by the route. After that, or for any call, `GET /v1/calls/<id>/recording` with a workspace API key (`Authorization: Bearer ld_…`) or a member's session. Null when the call has no recording. The link points at `PUBLIC_URL` (else `WEB_ORIGIN`); `call_url` at `WEB_ORIGIN`.

## Delivery

- A 2xx answer within 10 seconds is delivered. Anything else (redirects are not followed) is tried again after 1, 2, 4, 8, 16 and 32 minutes: 7 attempts, about an hour. Call-start and during-call requests are never retried (the call cannot wait).
- After 5 failures in a row (after-call deliveries that failed every attempt, or call-start or during-call requests), the webhook is switched off (`disabled_reason` says why). Switching it on again resets the count. Test sends never count.
- The log (Webhook, the row's menu, Log; `webhook.deliveries`) shows each request's result, attempts and time.
- Only public `https` addresses. The name is resolved once per attempt, by the connection itself, and refused when any address is private, loopback, link-local or otherwise not public, including IPv4 written inside IPv6 (mapped, compatible, NAT64, 6to4, SIIT) and site-local `fec0::/10` (`apps/api/src/ip-address.ts`); the request goes to the address that was checked. Port 443 or 8443 only, so a URL cannot aim at another service on a public host. `WEBHOOK_ALLOW_PRIVATE_URLS=true` allows `http`, other ports and private addresses (development, closed networks); link-local and cloud metadata addresses (`169.254.0.0/16`, `fe80::/10`, `fd00:ec2::254`, also inside IPv6) stay refused, written as such and after DNS (`lanLookup`).
- One webhook per assistant, at most 10 per workspace; each API process sends 5 after-call deliveries at once (`WEBHOOK_WORKERS` in `apps/api/src/jobs.ts`), so a few slow webhooks (each up to the 10 s timeout) do not hold up everyone else's. A call-start or during-call answer is read up to 32 KB.
- A failed connection is logged as "could not connect", whatever the reason (the detail goes to the server log), so the log and test sends cannot probe ports.
- Test sends (the row's menu, one per hook; `webhook.test` with `hook`) post a made-up call (for call start, the toast shows the caller details the answer gave). During the call: each lookup's Test, or the menu's for the first lookup (`lookup` names one), with made-up values (`example`, 1234, true); the toast shows the answer. Test sends run outside a database transaction, are not commands (only the log has them) and are limited to 10 a minute per workspace.
- Payloads hold callers' details (and during the call, what they said and what the system answered): they are cleared after 30 days (daily job `webhooks.cleanup`) and when their call is deleted; status, attempts and times stay. A pending delivery of a deleted call is not sent.
- The secret is generated in the browser, sent once (`sensitive`: the command log stores it redacted) and stored encrypted with `SECRETS_KEY`. Webhooks sync to owners and admins only (their URLs can carry a token).
- Webhooks from before they were per assistant (no `assistant_id`): migration 0067 made the oldest one of each workspace that got finished calls the webhook of the workspace's first assistant, with only the after-call hook on; any others get nothing and are not shown (dropped with the `events` column in a later release).

## Zapier

The Zapier app's triggers (Call Started, During-Call Lookup, Call Finished; docs/api.md, Integrations) are not assistant webhooks: an integration subscribes a hook URL with a workspace API key (`integration_subscriptions`), and nobody sets it in the assistant's settings. Its deliveries share this page's machinery: the same `webhook_deliveries` table (with `subscription_id` instead of `endpoint_id`), queue, timeout, retries, public-address rules and 30-day payload clearing.

- What is sent, for every phone call of the workspace, whichever assistant answered (test calls and spam send nothing):
  - `call_started`: 3 seconds after the call is answered, the call's id, number, assistant and the matched contact. Zapier cannot answer before the assistant speaks, so it only notifies; the greeting comes from the call-start webhook above.
  - `during_call_lookup`: at once, each lookup the assistant asked its during-call webhook, with the request and the answer. Zapier cannot answer the lookup; the during-call webhook still does.
  - `call_finished`: the `call_end` payload without `hook`, plus `id`, `event` and flat fields (caller, next steps, noted details, first booking, transcript).
- Only to `https://hooks.zapier.com/…` (`INTEGRATION_HOSTS`). Not signed: Zapier cannot check a signature, and the hook URL itself is the secret, so the subscription list never shows it. `WEBHOOK_ALLOW_PRIVATE_URLS=true` lifts this host rule too (any URL, development only), but never to a link-local or cloud metadata address.
- The samples Zapier loads (`GET /v1/integrations/samples/<event>`, `GET /v1/integrations/calls`) carry no recording link (`recording_url` and `recording_expires_at` are null); only real deliveries have one.
- Unsubscribe ends only the calling key's own subscriptions; the command log keeps the hook URL redacted.
- A 410 answer means the Zap was turned off or deleted: the subscription is deleted with its deliveries, nothing is retried. 5 failed deliveries in a row switch it off (`disabled_reason`).
- Integrations › Zapier lists the subscriptions (key, event, last delivery, state) with Remove; revoking the key removes its subscriptions.
