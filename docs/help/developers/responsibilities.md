---
title: Your responsibilities
description: What you decide and answer for when you run a Linedesk server: callers' data, recording notices, AI disclosure, outbound calls and emergencies.
topic: dev-run
order: 8
updated: 2026-12-05
---

Whoever runs a Linedesk server, a business or an agency that runs it for clients, decides who it talks to, what it says and what it keeps. This page lists what that means.

> **Note:** This is not legal advice. Laws differ between countries and states. Check the rules that apply to you and your callers.

## Callers' data

Calls, recordings, transcripts, summaries and contacts are stored on your server and sent only to the providers you connect, on your own accounts. So you are responsible for that data under privacy laws such as the GDPR or the CCPA.

- Tell callers how you use their data, for example in your privacy policy. Transcripts and summaries are personal data too, not only recordings.
- Sign data processing agreements with your providers where your law requires them.
- Some speech and language model providers process data outside the EU. Where your law requires it, check their transfer safeguards and use their zero-retention options. For OpenRouter, **Zero data retention only** under [Server admin › Providers](app:admin/providers/answering) is on by default.
- Keep recordings only as long as you need them: **Keep recordings for** under [Workspace settings › General](app:workspace/general/recordings), **Recordings**.
- If you run Linedesk for clients, cover their callers' data in your contract with them.

## When a caller asks for their data

- **Export:** **Export calls** under [Workspace settings › General](app:workspace/general/export) gives the calls of a date range as a CSV file.
- **Delete:** delete the caller's calls in the inbox and their contact. Deleted items can be restored for 30 days, then they are erased for good, with the recording.

## What can leave your server

Only these, and each can be turned off or sent to you instead:

- **Report a bug and Request a feature** (Help menu): an email to the Linedesk team, with phone numbers, email addresses and keys in the text masked. Set `FEEDBACK_EMAIL` to your own address, or to `off`.
- **Setup reports**: sent only after the admin says yes to the exact text, and redacted. Set `SETUP_FEEDBACK_URL` to your own address, or to `off`.
- **Error reports**: only when you set `SENTRY_DSN`, to your own Sentry project. Off by default.

## Recording

Many places require that callers are told about a recording. Some, including several US states such as California, require everyone's consent. In some countries, such as Germany, recording a call without consent is a crime, and a notice at the start may not be enough.

When calls are recorded and the greeting does not say so, the greeting settings warn you and offer **Add recording notice** ("This call may be recorded and transcribed."). See [Greeting and languages](../greeting-and-languages.md). If you cannot meet the rules for your callers, turn recording off.

## AI disclosure

By default the assistant says it is an AI at the start of the call. Some US states require this, and so does the EU AI Act. Keep it unless you are sure you do not need it. See [Rules and AI disclosure](../rules-and-ai-disclosure.md).

## Calls Linedesk makes

Calls with an AI voice fall under robocall and telemarketing laws in many places, such as the TCPA in the United States. Only let Linedesk call people who asked to be called or already do business with you.

## Emergencies

Linedesk is not an emergency service and can fail like any phone line. Do not make it the only way people can reach you in an emergency. If you get emergency calls, set up an on-call contact and tell callers to hang up and dial the emergency number when someone is in danger.

## What the assistant says

The assistant works from your instructions and can make mistakes. Keep them accurate and review its calls in the inbox. You are responsible for what it tells your callers.

Full text: [operator-responsibilities.md](https://github.com/linedesk/linedesk/blob/main/docs/operator-responsibilities.md).

## Related

- [Recordings and export](../recordings-and-export.md)
- [Rules and AI disclosure](../rules-and-ai-disclosure.md)
- [Outbound calls](../outbound-calls.md)
