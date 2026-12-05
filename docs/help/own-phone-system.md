---
title: Your own phone system
description: Send calls from your own phone system or SIP provider to your assistant over a SIP trunk, test the connection, and set how calls are put through to your team.
topic: numbers
order: 3
app: workspace/phone/system
updated: 2026-12-05
---

If your business already runs a phone system or a SIP provider, it can send calls straight to Maya over a SIP trunk. Your number stays where it is, with your provider. Your phone system decides which calls it sends.

If your phone system cannot use a SIP trunk, use [call forwarding](forward-your-number.md) instead.

## Connect your phone system

1. Open [Workspace settings › Phone numbers](app:workspace/phone).
2. In the card below the list, find **Own phone system** and click **Connect** (or **Details** when a number is already connected).
3. Enter **Your number**: the number callers dial, in international format, for example +1 503 555 0142. Click **Connect number**.
4. Under **Your phone system**, pick your system or SIP provider. Each one has its own steps. Not in the list? Pick **Other phone system**.
5. Follow the steps in your phone system. Under **Connection details** you get the address to send calls to (**Send calls for … to**), the **User name** and the **Password**. The password is shown only once: copy it and save it in your phone system. To make a new one later, click **New password**, then **Replace the password**. The old one stops working at once.
6. Some systems, mostly SIP providers, cannot sign in with a user name and password. Click **Use trusted IP addresses** and enter the **Trusted IP addresses**: the addresses your provider sends calls from, one per line. Calls from other addresses are refused.

Guides are available for 3CX, FreePBX, Asterisk, STARFACE, Swyx, Alcatel-Lucent OXO, innovaphone, Yeastar, Twilio, Telnyx, Zadarma, easybell and peoplefone. Microsoft Teams sends calls only through a certified SBC, and a FRITZ!Box cannot send calls over a SIP trunk. For those, the guide points you to another way, such as call forwarding.

## Test the connection

1. Under **Test the connection**, click **Test connection**.
2. Call your number from any phone. The page waits up to 2 minutes for the call.
3. The page says **The call arrived. The connection works.** If no call arrives, check the address, the user name and the password.

Once calls arrive, the page shows the time of the last call.

## Put calls through to your team

Maya can put a caller through to a person by calling that person through your phone system. This is set up separately from the trunk that brings calls in.

1. Open **Additional settings**. Under **Putting calls through**, click **Set up**.
2. Enter the **Host of your phone system** (its public host name or address, with a port if it needs one), the **Transport**, and a **User name** and **Password** that may place calls in your phone system.
3. Save. Then click **Test**, enter the phone to ring (for example your mobile) and click **Ring it**. Pick up to confirm. The test is a normal call on your own lines.

Until this is set up, Maya takes a message instead. Which people she calls, and when, is set under [Assistant › Transfers](app:assistant/transfers). See [Transfers](transfers.md).

## Good to know

- On a self-hosted server, whoever runs the server has to set it up for SIP trunks first. Until then, the page says the server cannot take calls from your own phone system yet.
- A change can take a few minutes to reach the call service. Until then, calls use the old numbers and password.

## Related

- [Transfers](transfers.md)
- [Forward your number](forward-your-number.md)
- [Getting a phone number](phone-numbers.md)
