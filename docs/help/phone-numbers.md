---
title: Getting a phone number
description: Get a number for your assistant, see which number types are on offer, and release or disconnect a number you no longer need.
topic: numbers
order: 1
app: workspace/phone
updated: 2026-12-05
---

## Get a number

1. Open [Assistant › Phone](app:assistant/phone) and click **Add a number**. You can also open [Workspace settings › Phone numbers](app:workspace/phone) and click **Add number**.
2. Pick a number. If more than one type is on offer for your country, you see a table with the type, what it costs **A month**, what it costs **A minute** on top, and when it is **Ready**. Pick a row.
3. For a local number, choose an **Area code**.
4. Click **Get a number**. The page shows what the number costs a month. Click **Buy number** to confirm. Nothing is bought before this step.
5. The number appears in your list. Next, the app asks whether your current number should forward calls to it. See [Forward your number](forward-your-number.md).

## Number types

Which types you see depends on your country and server: local, national, mobile, shared-cost or toll-free. Some are ready "Now". Others need a business check first and are ready in "1–3 days".

## Business check

Some countries need the carrier to check your business first. Pick the number type, then fill in the form once: legal business name, address, contact person, website and what the number is for. Most of it is filled in from your business details already. Where the carrier orders by area, pick the area from its list. While you type the street, addresses from Google Maps show below it (when your server has business lookup); pick one to fill in the rest, or just type the address yourself. Some countries also ask for a document or a signed letter. Your details go only to the carrier.

The check usually takes 1 to 3 business days. You get an email, and the number appears under **Phone numbers** by itself. Until then your other numbers keep working. Open requests show under **Local numbers on their way**, where you can cancel them.

If no local number is available, you can forward your business line to a number from another country. Those are international calls on your phone bill.

## Connect a number you already have

If a number is already in your carrier account, you can connect it instead: pick it and click **Connect number**. This works with the workspace's own carrier account (see **Carrier** below).

## Manage, disconnect or release a number

Use **Manage…** in the **⋯** menu of a number.

- **Assistant** sets which assistant answers the number.
- **How calls reach Maya** labels the number: you answer first and missed calls forward, every call forwards, customers call it directly, or the number was moved to Linedesk. This label does not reroute calls. See [Forward your number](forward-your-number.md).
- **Disconnect number** (a number you connected): Maya stops answering it. It stays in your carrier account. Turn off call forwarding on your business phone too.
- **Release number** (a number you bought): Maya stops answering it and the number goes back to the carrier. The monthly cost stops and you cannot get the number back. You type the number to confirm.

## Good to know

- Only owners and admins can add or release numbers. Members see the list.
- On a self-hosted server, a server admin first connects a carrier under [Server admin › Providers](app:admin/providers). Until then you see "No phone carrier on this server yet" and cannot buy numbers.
- Under **Carrier** on the **Phone numbers** page, an admin can use the workspace's own carrier account instead of the default one. Then that carrier bills the numbers and minutes. Numbers you already have stay as they are.
- The iOS and Android apps offer only a number your plan includes. Buy other numbers in the web app.

## Related

- [Forward your number](forward-your-number.md)
- [Your own phone system](own-phone-system.md)
- [Making a test call](test-call.md)
