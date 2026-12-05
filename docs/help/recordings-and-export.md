---
title: Recordings and call export
description: Choose how long call recordings are kept or turn recording off, and download your calls as a CSV spreadsheet.
topic: workspace
order: 3
app: workspace/general/recordings
updated: 2026-12-05
---

## Set how long recordings are kept

1. Open [Workspace settings › General › Recordings](app:workspace/general/recordings).
2. Under **Keep recordings for**, pick **30 days**, **60 days**, **90 days**, **180 days**, **1 year** or **Keep forever**.

The default is 90 days. Recordings older than your choice are deleted automatically. Only the audio goes: the call, its transcript and summary stay. With **Keep forever**, a recording stays until you delete the call.

## Turn recording off

Pick **Don't keep (delete after the summary)**. Calls are then not recorded at all. The transcript is written live during the call, and the summary comes from it. The call shows **Recording not kept**.

## Tell callers about recording

Linedesk does not add a recording notice by itself: you decide what callers hear. When calls are recorded and the greeting does not mention it, [Assistant › General](app:assistant/general) offers to add a notice. See [Rules and AI disclosure](rules-and-ai-disclosure.md).

If your workspace is in the EU or the UK, the page reminds you that recording usually needs the caller's consent, not just a notice. With a choice over 90 days, it reminds you that privacy laws such as the GDPR and the CCPA say to keep recordings only as long as you need them.

## Export calls

1. Open [Workspace settings › General › Export calls](app:workspace/general/export).
2. Pick the first day under **From** and the last day under **To**. The days count in your business time zone.
3. Click **Export CSV**.

The file has one row per call, newest first, with these columns: Started, Duration (s), From, Caller, Urgency, Outcome, Title, Summary, Next steps and Call ID. It opens in Excel, Numbers or Google Sheets. Recordings and transcripts are not in the file.

One export holds up to 10,000 calls. If there are more, you get the newest ones; pick a shorter range for the rest.

## Good to know

- Only owners and admins can change how long recordings are kept. Members see the setting but cannot change it, and they do not see **Export calls**.
- A deleted call can be restored for 30 days. Then it is erased with its recording. Owners and admins can pick **Delete permanently now**, which erases the recording, transcript and summary at once.
- When a person takes a transfer, that conversation is not recorded. See [Transfers](transfers.md).
- On a self-hosted server, recordings are kept in the storage a server admin picks: a folder on the server or an S3-compatible bucket. If the page says **Recording is off on this server**, nothing is recorded until a server admin turns it on under [Server admin › Providers › Recording storage](app:admin/providers/recording). Your choice is kept and applies then.
- After a plan ends, you can still read and export your calls for 90 days. See [Plans and billing](plans-and-billing.md).

## Related

- [Rules and AI disclosure](rules-and-ai-disclosure.md)
- [Call details](call-details.md)
- [Insights](insights.md)
- [Recording storage](developers/recordings-storage.md)
