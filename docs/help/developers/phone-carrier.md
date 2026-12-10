---
title: Phone carrier
description: Connect Telnyx or Twilio to your server, so workspaces can buy or connect phone numbers and calls reach the assistant.
topic: dev-configure
order: 3
app: admin/providers/telephony
updated: 2026-12-05
---

The phone carrier gives each business its phone number and brings its calls to your server. Linedesk works with Telnyx (recommended) and Twilio. You connect one carrier account for the whole server; the workspaces then buy or connect their numbers in the app.

## Telnyx

1. Create an account at [telnyx.com](https://telnyx.com) and add a payment method. Numbers need a verified account.
2. In Mission Control, open **Keys & Credentials › API Keys** and click **Create API Key**. Copy the key: it is shown only once.
3. On the same page, copy the **Public Key**. Linedesk checks the signature of Telnyx's webhooks with it.
4. In Linedesk, open [Server admin › Providers › Phone carrier](app:admin/providers/telephony) and click **Connect** on **Telnyx**.
5. Paste the key into **API key** and the public key into **Webhook public key**. Click **Save**.

Cost: about $1 a month per US number, plus about $0.005 per call minute (list prices).

## Twilio

1. Create an account at [twilio.com](https://www.twilio.com) and upgrade it. A trial account cannot buy numbers for others.
2. In the Console, under **Account Info**, copy the **Account SID** and the **Auth token**.
3. In Linedesk, open [Server admin › Providers › Phone carrier](app:admin/providers/telephony) and click **Connect** on **Twilio**.
4. Paste both and click **Save**.

Cost: about $1.15 a month per US number, plus about $0.01 per call minute (list prices).

## Check that it works

**Save** stores the keys and tests them at once. When they work, the dialog closes and the carrier shows **Works**. If not, the dialog stays open with the error.

- **Test again** checks the keys again. It is free.
- **Try it** › **Find available numbers** lists three free numbers in an area code. Nothing is bought.

You do not create a SIP connection or trunk at the carrier yourself. When a workspace sets up its first number, Linedesk creates its own connection in your account (Telnyx: an FQDN connection; Twilio: an Elastic SIP trunk) that sends calls to `LIVEKIT_SIP_ENDPOINT`.

## Let calls in on the server

The install sets `LIVEKIT_SIP_ENDPOINT` to the server's IP and opens LiveKit's SIP bridge. Once, after the first start, set up LiveKit's SIP trunk with the numbers you have:

```sh
docker compose run --rm agent node src/setup-sip.ts +15035550142
```

From then on, the API keeps the trunk's numbers in step with the numbers in the app. Ports 5060 (tcp) and 10000-10100 (udp) must be open. See [Firewall](firewall.md).

LiveKit takes calls only from the carriers' published signaling addresses (`LIVEKIT_SIP_ALLOWED_ADDRESSES`, default `telnyx twilio`). After a change, run `setup-sip` again.

## Set up warm transfers

Run `setup-sip --outbound` to let LiveKit dial the person taking a transfer through your server's carrier account. Pass all your Linedesk numbers. Set `TELEPHONY_PROVIDER` and pass the carrier credentials to the command. For Twilio, export `TWILIO_ACCOUNT_SID` and `TWILIO_AUTH_TOKEN` in your shell first, then run:

```sh
docker compose run --rm -e TELEPHONY_PROVIDER=twilio -e TWILIO_ACCOUNT_SID -e TWILIO_AUTH_TOKEN \
  agent node src/setup-sip.ts --outbound +15035550142
```

For Telnyx, export `TELNYX_API_KEY` and use `-e TELEPHONY_PROVIDER=telnyx -e TELNYX_API_KEY` in the same command. If the command reports blocked Twilio destinations, enable the countries you need in **Twilio Console › Voice › Settings › Geo permissions**.

## Buy or connect numbers

Numbers belong to workspaces. In a workspace, an admin opens [Workspace settings › Phone numbers](app:workspace/phone) and clicks **Add number**, or picks a number already in the carrier account and clicks **Connect number**. See [Phone numbers](../phone-numbers.md).

- A business can also use its own carrier account under **Carrier** on that page. That carrier then bills its numbers and minutes.
- A business with its own phone system or SIP provider can send calls by SIP trunk instead. See [Your own phone system](../own-phone-system.md).
- Members who are not server admins may buy at most 20 numbers a day and 100 in 30 days on the server's carrier account (`NUMBER_PURCHASES_PER_DAY`, `NUMBER_PURCHASES_PER_30_DAYS`).

## Forwarding check number

When a business forwards its current number, **Check forwarding** calls that number from your carrier account. The optional **Forwarding check number** is a number in your account that no workspace uses. Empty: the first such number in the account. Each check costs a few cents.

## Good to know

- With both carriers connected, pick which one new numbers use with **Use for calls**. Without a pick, Telnyx comes first.
- Each workspace may call the countries of its own numbers, for warm transfers and the forwarding check. To allow more, see [International calls](international-calls.md).
- With Twilio, which countries the account may call is Twilio's setting (**Voice › Settings › Geo permissions**). Linedesk never changes it.
- Keys can also go into `.env` (`TELNYX_API_KEY`, `TELNYX_PUBLIC_KEY`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`). A value saved in the app wins.
- `TELEPHONY_PROVIDER=dev` is a stand-in carrier for development: no real calls, no cost.
- Deep reference: [self-hosting.md](https://github.com/linedesk/linedesk/blob/main/docs/self-hosting.md#ports) and [hosting.md](https://github.com/linedesk/linedesk/blob/main/docs/hosting.md#calls-to-other-countries).

## Related

- [Firewall](firewall.md)
- [Speech, AI model and voice](speech-ai-voice.md)
- [International calls](international-calls.md)
- [Encrypted calls](encrypted-calls.md)
