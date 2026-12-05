---
title: In-call SMS
description: Let your assistant text callers a booking link, a reminder or directions during the call, after asking them first.
topic: calls
order: 5
app: assistant/texts
updated: 2026-12-05
---

With In-call SMS, Maya can text a caller one of the texts you prepared, for example your online booking link or directions to your shop. She asks the caller first and sends it only after a clear yes.

## When you see it

**Assistant › In-call SMS** shows only after a server admin turned In-call SMS on for your workspace. Texts go only to callers with a US or Canadian number, and only from a number registered for SMS.

## Add a text

1. Open [Assistant › In-call SMS](app:assistant/texts).
2. Click **Add text**.
3. Enter a **Name**. Maya says it to the caller, for example "Online booking".
4. Under **What is texted**, choose one:
   - **Fixed text**: always the same words. Use `{business}` for your business name, `{caller_name}` for the caller's name, and any other `{word}` Maya fills in during the call, like `{date}`. Maya fills in at most 5 such parts.
   - **Written by the assistant**: Maya writes the text from your **Instruction**, for example "Directions to our shop and where to park. Include https://maps.example.com/shop". Put every link she may send in the instruction. She cannot send other links.
5. Check the **Preview**. Every text starts with your business name and ends with "Reply STOP to opt out, HELP for help."
6. Click **Save** (⌘↵).

Click a text to change it. A deleted text can be brought back with Undo.

## What the caller hears

When a text fits the call, Maya asks if she may text it. She says the text is from your business, that message and data rates may apply, and that the caller can reply STOP or HELP. She texts only the number the caller is calling from.

Afterwards, the call shows each text that was sent: its name, the exact words and whether it went out.

## Good to know

- Up to 10 texts per assistant. A fixed text or an instruction has at most 300 characters.
- Links must be full https addresses, like https://example.com/book. Link shorteners such as bit.ly are refused: carriers block them.
- Maya sends at most 2 texts per call.
- Callers who replied STOP get no more texts. Maya tells them she cannot text them.
- Texts go out on incoming calls only, from the number the caller called.

> **Note:** On a self-hosted server, a server admin sets up the text sender under [Server admin › Providers](app:admin/providers/messaging) and turns In-call SMS on per workspace. In the US, each sending number must be in an approved 10DLC campaign of its business before carriers deliver its texts.

## Related

- [Booking and calendar](booking.md)
- [Call details](call-details.md)
- [Rules and AI disclosure](rules-and-ai-disclosure.md)
