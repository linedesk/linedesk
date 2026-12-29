# Linedesk help

The help center at [linedesk.ai/help](https://linedesk.ai/help). The app links to it ("Learn more"), the website builds it from these files, and AI agents read the same Markdown.

Anyone can fix an article: edit the file and open a pull request.

## Three sections

| Section | Folder | Address | For |
| --- | --- | --- | --- |
| Use Linedesk | `docs/help/` | `linedesk.ai/help/<slug>` | Everyone who uses the app: self-hosted teams, partner clients, Linedesk Cloud workspaces. No jargon. |
| Partners | `docs/help/partners/` | `linedesk.ai/help/partners/<slug>` | White-label partners who run Linedesk under their own brand for their clients. |
| Developers and self-host | `docs/help/developers/` | `linedesk.ai/help/developers/<slug>` | People who install and run Linedesk, and developers who use the API, MCP or webhooks or change the code. |

## Files

- One article per file. The path without `.md` is the key the app links with (`transfers`, `partners/brand`, `developers/install`). Keep keys stable; when one must change, add a redirect on the website and change the key in `apps/web/src/help.ts`.
- `topics.json`: the topics of each section, in order (`section`: `use`, `partners` or `developers`).
- `map.json`: which code each article describes. CI comments on a pull request that changes that code but not the article.
- `images/`: screenshots, `<slug>-<what>.png`.
- Each article starts with front matter:

```yaml
---
title: Transfers
description: Put callers through to a person on your team, and choose who gets which calls. (one sentence, 160 characters at most; search engines and AI agents show it)
topic: calls
order: 1
app: assistant/transfers
updated: 2026-12-05
---
```

`order` sorts the articles in a topic. `app` (optional) is the place in the app the article is about: the page gets an "Open in Linedesk" button. `updated` is the day the text last matched the app.

## How to write

- Short and exact. Only what the reader needs; no lead-in, no "In this article", no filler. One idea per sentence. US English.
- Start with one or two sentences: what it does and when to use it.
- Then the steps, as a numbered list, one action per step. End with what the reader should see when it worked.
- Name each place in the app exactly as it shows, with › between levels, and link it into the app: `[Assistant › Transfers](app:assistant/transfers)`. Link targets are the app's addresses after the `#` (`calls`, `contacts`, `assistant/hours`, `workspace/team`, `integrations/zapier`, `account/security`, `partner/brand`, `admin/providers/telephony`). The website turns them into links to the reader's Linedesk. Buttons and fields stay in bold: **Add contact**.
- Then "Good to know": limits, costs, edge cases. Then "Related" with links to other articles (`[Booking](booking.md)`, `[Brand](partners/brand.md)` from the top folder, `[Install](../developers/install.md)` from a subfolder).
- Notes and warnings: a quote that starts with the word in bold: `> **Note:** …`, `> **Warning:** …` (data loss, costs, legal).
- Code: fenced blocks with the language (`sh`, `yaml`, `json`, `ts`). Every command must run as written; placeholders in `<angle brackets>`.
- Use the app's words: Assistant (not receptionist), Remind (not snooze), workspace.
- Examples use the demo business: Brightwater Plumbing & Heating in Portland, assistant Maya, owner Mike Brennan.
- Self-hosted servers: say where they differ ("On a self-hosted server, a server admin first connects …").
- Screenshots only where a button is hard to find: `![What it shows](images/<slug>-<what>.png)`, 2x, demo data, red box around the one thing that matters.
- Use Linedesk: 150 to 600 words. Partners and Developers: up to 900 words with code. Split a longer article.

## Keep it current

Change the article in the same pull request that changes the feature: text, `app:` links, screenshots. CI lists the articles that `map.json` ties to the changed code.
