---
title: AI keys
description: Run your clients' calls on your own speech, language model and voice accounts, so calls that run fully on them have no usage fee.
topic: partner-brand
order: 4
app: partner/keys
updated: 2026-12-05
---

By default, your clients' calls run on the service's speech, language model and voice, and are billed at their call quality level. Your own AI keys are optional. With them, a call that ran fully on your keys has no usage fee.

Only the partner's owner can change the keys. Your team sees the provider, the last four characters of each key and the test result, never a key.

## Connect your keys

1. Open [Partner settings › AI keys](app:partner/keys).
2. Under **AI for calls**, click **Use your own keys**.
3. Next to a stage, click **Connect**. The stages are **Speech to text**, **Language model**, **Voice** and **Realtime model**.
4. Pick the **Provider** and paste its API key.
5. If asked, confirm it is you with your passkey or a code from your authenticator app.
6. Click **Save and test**.

The page shows **Key saved and working.** when the provider accepts the key.

Calls can run on your keys when **Speech to text**, **Language model** and **Voice** all work, or when **Realtime model** works.

## Switch a client to your keys

Keys alone change nothing. Switch on each client that should use them.

1. Open [Partner settings › Client workspaces](app:partner/clients).
2. On the client's row, open the **⋯** menu and click **Settings…**.
3. Turn on **Use your AI keys**.
4. Click **Save**.

The client's row shows an **Own keys** badge.

## When a call has no usage fee

A call of a switched-on client has no usage fee only when all of these are true:

- Your partner account is approved.
- The call came in on the client's own Twilio or Telnyx account, not the service's carrier.
- Every stage of the call ran on a key of yours that works.
- The assistant's voice is from your voice provider, and it is not a cloned voice.

Anything else is billed at the call's level, as usual. If your keys cannot cover a call, it runs on the service's keys and is billed.

## Keys that fail

Each key is tested when you save it, and again every day. Click **Test** to check a key again; nothing is charged.

When a provider refuses a key, the page shows **The provider refused the key.** Calls run on the service's keys and are billed until it works. The owner gets an email, at most once a day.

## Costs

- The service charges nothing for using your own keys.
- Your providers bill you for what the calls use on your accounts.
- The base fee and the client workspace seats on your partner bill stay the same. See [Billing](partner-bill.md).

> **Note:** For a switched-on client, your providers process that call's audio and text under your own accounts and terms. You are responsible for them.

## Good to know

- **AI keys** shows only for a partner account with a partner bill.
- Keys are stored encrypted. Nobody sees a key again after you save it, not even you: only its last four characters.
- **Test** works up to 10 times in 10 minutes.
- Removing a key moves switched-on clients back to the service's keys, billed.
- A server admin can turn off your AI keys, with a reason. Calls then run on the service's keys and are billed, and you cannot change the keys until they are turned on again.
- A client that leaves your partner has **Use your AI keys** turned off.
- Calls on your own keys get no after-call transcript from the service and no backup voice.

## Related

- [Usage limits and call quality](usage-limits.md)
- [Billing](partner-bill.md)
- [Phone numbers](../phone-numbers.md)
- [Voice](../voice.md)
