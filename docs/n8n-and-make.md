# Send each finished call to n8n or Make

After every call, Linedesk can send the whole call (caller, summary, next steps, transcript, bookings) to an address you choose. This is the after-call webhook ([webhooks.md](webhooks.md#after-the-call)). n8n and Make can receive it and pass it on: to a Google Sheet, a CRM, Slack, email, and so on.

This guide sets up one simple flow: **each finished call becomes a new row in a Google Sheet.**

Checked with n8n 3.5.6 (self-hosted). The Make steps follow Make's own help pages ([Webhooks](https://help.make.com/webhooks), [Custom webhook](https://apps.make.com/gateway)).

## 1. What Linedesk sends

About 20 seconds after a call ends, Linedesk sends a `POST` request with a JSON body. The fields you will use most:

| Field          | Example                                               |
| -------------- | ----------------------------------------------------- |
| `hook`         | `call_end`                                            |
| `from_number`  | `+15035550123`                                        |
| `started_at`   | `2026-12-10T09:30:00.000Z`                            |
| `duration_sec` | `95`                                                  |
| `title`        | `Water heater leaking`                                |
| `summary`      | a few sentences about the call                        |
| `urgency`      | `normal` or `urgent`                                  |
| `caller.name`  | `Sam Taylor` (`caller` is null for an unknown caller) |
| `call_url`     | a link to the call in Linedesk                        |

The full list is in [webhooks.md](webhooks.md#after-the-call).

Each request also has a `Linedesk-Signature` header. It proves the request came from your Linedesk and was not changed on the way. Check it, so that nobody else can add fake calls to your sheet.

Test calls (from **Start test call**) and simulated calls send nothing after the call. To try your flow, use the webhook's test send (step 4).

## 2. n8n

### Receive the call

1. Create a new workflow and add a **Webhook** node.
2. Set **HTTP Method** to `POST`.
3. Set **Path** to something you will recognise, for example `linedesk-call`.
4. Under **Options**, add **Raw Body** and turn it on. The signature check needs the body exactly as it was sent.
5. Copy the **Production URL**. It looks like `https://n8n.example.com/webhook/linedesk-call`.

### Check the signature

Add a **Code** node after the Webhook node (**Mode**: Run Once for All Items, **Language**: JavaScript) and paste:

```js
const crypto = require('crypto')

// The signing secret Linedesk showed you when you added the webhook
const secret = 'whsec_...'

const item = $input.first()
const header = item.json.headers['linedesk-signature'] || ''
const match = /t=(\d+),v1=([0-9a-f]+)/.exec(header)
if (!match) throw new Error('No Linedesk signature')
const [, t, v1] = match

// Check the body exactly as it arrived, not the parsed JSON
const rawBody = (await this.helpers.getBinaryDataBuffer(0, 'data')).toString('utf8')
const expected = crypto.createHmac('sha256', secret).update(`${t}.${rawBody}`).digest('hex')

const a = Buffer.from(v1)
const b = Buffer.from(expected)
if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) throw new Error('Wrong signature')
if (Date.now() / 1000 - Number(t) > 300) throw new Error('Signature too old')

// From here on, the next nodes get the call as normal fields
return [{ json: JSON.parse(rawBody) }]
```

If the check fails, the node stops the workflow with an error, and nothing is added to the sheet.

Two things to know:

- **Self-hosted n8n** blocks `require('crypto')` unless you allow it. Start n8n with `NODE_FUNCTION_ALLOW_BUILTIN=crypto`. n8n Cloud allows it already.
- Better than pasting the secret into the code: put it in an n8n variable or credential, so it does not show up in the workflow or in exports.

### Add a row to Google Sheets

1. Make a Google Sheet with these column headers in the first row: `Date`, `Caller`, `Number`, `Title`, `Summary`, `Urgency`, `Link`.
2. Add a **Google Sheets** node after the Code node and pick **Append row in sheet**.
3. Connect your Google account, then pick the document and the sheet.
4. Map the columns:

   | Column  | Value                                         |
   | ------- | --------------------------------------------- |
   | Date    | `{{ $json.started_at }}`                      |
   | Caller  | `{{ $json.caller ? $json.caller.name : '' }}` |
   | Number  | `{{ $json.from_number }}`                     |
   | Title   | `{{ $json.title }}`                           |
   | Summary | `{{ $json.summary }}`                         |
   | Urgency | `{{ $json.urgency }}`                         |
   | Link    | `{{ $json.call_url }}`                        |

5. Save and **publish** the workflow. The Production URL only works while the workflow is published (active).

## 3. Make

### Receive the call

1. Create a new scenario. Add the **Webhooks** app and pick **Custom webhook**.
2. Click **Add** next to **Webhook**, give it a name (for example `Linedesk calls`) and click **Save**.
3. Copy the address. It looks like `https://hook.make.com/` and a long random code.
4. Leave the scenario waiting for data and do the test send in step 4. Make reads the fields from that first request, so you can map them in the next module.

### Add a row to Google Sheets

1. Add a **Google Sheets** module after the webhook and pick **Add a Row**.
2. Connect your Google account, then pick the sheet (with the same column headers as above).
3. Map the columns to the webhook's fields: `started_at`, `caller` › `name`, `from_number`, `title`, `summary`, `urgency`, `call_url`.
4. Turn the scenario on.

### The signature in Make

Make turns the JSON into fields before your modules see it. The signature is over the exact text Linedesk sent, so checking it in Make is not simple, and this guide does not show it. Instead:

- **Keep the webhook address secret.** The random code in it works like a password: anyone who has the address can send to it. Share it only in Linedesk's settings.
- **Allow only your server's address.** If you host Linedesk yourself, put your server's public IP address in the custom webhook's **IP restrictions**. Then Make refuses requests from anywhere else.
- **If you need the full check,** use n8n (above), or check the signature on your own server first ([webhooks.md](webhooks.md#requests) has an example in Node).

## 4. Connect Linedesk and send a test

1. In Linedesk, open **Settings**, pick the assistant, then **Advanced**.
2. Under **Webhooks**, click **Add webhook**.
3. Paste the n8n or Make address into **URL**.
4. Under **Send**, keep **After the call** checked. Uncheck **When a call starts**: it must answer within 1 second with caller details, which this flow does not do.
5. Click **Add**. Linedesk shows the **signing secret** once. Copy it now and paste it into the n8n Code node.
6. Open the webhook's **⋯** menu and click **Test: after the call**. Linedesk sends a made-up call for Brightwater Plumbing & Heating.
7. A new row should appear in your sheet. In n8n, **Executions** shows the run; in Make, the scenario's history does.

After that, every real phone call adds a row about 20 seconds after it ends.

## 5. If nothing arrives

- **The address must be public `https`** (port 443 or 8443). Linedesk refuses `http` and private addresses such as `localhost`. For a local test only, set `WEBHOOK_ALLOW_PRIVATE_URLS=true` in Linedesk's `.env` and restart the API. Never set it on a server that answers real calls.
- **Is the workflow or scenario on?** n8n's Production URL and Make's webhook only work while it is published or turned on.
- **Look at Linedesk's log:** the webhook's **⋯** menu › **Log** shows each request with its result.
- **Wrong signature in n8n:** check that **Raw Body** is on and that the secret is the one from step 4. If you lost the secret, delete the webhook and add it again to get a new one.
- **Linedesk turns a webhook off after 5 failures in a row.** Fix the problem, then switch the webhook on again ([webhooks.md](webhooks.md#delivery)).
