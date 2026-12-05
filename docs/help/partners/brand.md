---
title: Brand
description: Show your product name, logo and color to your clients instead of Linedesk's, in the app, on the sign-in page and in emails.
topic: partner-brand
order: 1
app: partner/brand
updated: 2026-12-05
---

Where your brand shows is listed below. Only the partner's owner can change the brand. Your team sees it read-only.

## Set up your brand

1. Open [Partner settings › Brand](app:partner/brand).
2. Enter the **Product name**: the name your clients see, at most 40 characters.
3. Under **Logo**, click **Upload…** and pick an image. Square works best. The app turns it into a PNG of at most 512 × 512 pixels.
4. Enter a **Primary color**, for example `#1a5fb4`. Buttons and other main actions use it. Text on it turns light or dark by itself.
5. Enter a **Support email**. Replies to your clients' emails go there, and **Email support** in the app writes to it.
6. Enter your **Terms link** and **Privacy link**. Both must start with `https://`.
7. Check the previews: **Sign-in page** and **Call email**.
8. Click **Send for review** (or **Save** when only the color changed).

## Review

Every change of the name, logo, support email or links is checked before your clients see it.

1. An automatic check looks at the change first, usually within a minute. The page shows **Checking your change: …**.
2. If the check approves it, the change goes live at once.
3. If the check has a concern, a server admin reviews it. The page shows **Waiting for a server admin to review: …**.

Until then, your clients and their emails keep the approved brand. Before your first brand is approved, they see the service's name. The color is not reviewed.

The check refuses names and logos that copy another company, bank, authority or well-known product, and anything that looks like phishing or is offensive.

## When your brand shows

- **In the app**: as soon as the brand is approved.
- **In emails**: once a server admin approved your partner account, and your first invoice is paid. Until then, client emails carry the service's brand.

The note at the top of the page says which step is missing, for example **Your clients see your brand in the browser tab now. Emails carry it once your first invoice is paid.**

## What your brand changes

- The product name, logo and color in the app and the browser tab.
- The sign-in page on your own address. See [Domain](domain.md).
- Emails: your name and color in the layout, and your name on the From line. The address stays the service's until you set up [Email sender](email-sender.md).
- No "Powered by" line, and no "Learn more" links to the Linedesk help center.

Your team sees your draft in client workspaces before it is approved. Everyone else sees the approved version.

## Good to know

- Invisible characters, such as zero-width spaces, are refused in the product name.
- SVG logos are turned into PNG in your browser. The server stores and serves only PNG.
- Billing emails for your partner bill keep the service's brand.
- Calendar events the assistant books still name the service in their last line.
- A server admin can remove a brand. Clients then see the service's brand again.

## Related

- [How White-label Cloud works](how-it-works.md)
- [Domain](domain.md)
- [Email sender](email-sender.md)
- [Activate White-label Cloud](activate.md)
