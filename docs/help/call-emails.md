---
title: Call emails and summaries
description: Choose who gets an email after each call, send some calls to specific people by topic, and see what a call summary contains.
topic: after-call
order: 1
app: assistant/emails
updated: 2026-12-05
---

After every call, Maya writes a short summary. Linedesk emails it to the people you choose, so nobody has to open the app to see who called.

## Choose who gets the email

1. Open [Assistant › Email notifications](app:assistant/emails).
2. Under **Every call**, add the people who should get an email about every call. Use **Add person** and pick a team member. Tick **New teammates too** so people who join later start with it.
3. Under **Calls assigned to them**, add the people who should get an email when a teammate assigns a call to them. They never get one for calls they take themselves. This list shows when the workspace has two or more members.
4. People who get no call email at all are listed at the bottom, under **No call emails**.

Changes under **Every call** and **Calls assigned to them** apply at once. Everyone can add or remove themselves. Only owners and admins change the others. These two lists are for the whole workspace, so they cover every assistant.

## Send some calls to some people

If only some people need certain calls, add a topic.

1. Click **Add topic**.
2. Under **Calls about**, say what the calls are about, for example "water heaters, boilers or no hot water".
3. Under **Email**, pick who gets the email for these calls.
4. Optionally, under **Assign to**, pick one person. The call is assigned to them while nobody else has it.
5. Save the page.

After a call, a language model decides which topics fit, so people under a topic get the email only when the call is about it. If it cannot decide, everyone under a topic gets the email. Each assistant has its own topics, up to 20. Only owners and admins change topics. Topics are available only when a server admin has set up a language model. Without one, the page has no topics.

## What a summary contains

The subject is the call's title and who called, with "Urgent" first for urgent calls. In the email you see:

- Who called and their number, when Maya answered, and how long the call took.
- A short summary of what the caller wanted.
- **Key facts**: the details Maya collected, such as name, address or a reference number.
- **Next steps**: what the team should do, for example call the person back.
- **Booked**: the appointment, if Maya booked one.
- A button to open the call, and a **Call back** button when the caller's number is known.
- The transcript, cut after about 20 minutes of talk. The rest is in the app.

The same summary shows in the call view in the app.

## Your own notifications

Push notifications and setup emails are set per person in [User settings › Profile](app:account/profile). See [Notifications](notifications.md). Call emails are set only here.

## Good to know

- Each email is about one call. Each person gets one email per call, also when they are under several topics.
- Emails are sent only to team members.
- Every email has a link to change the email notifications.

## Related

- [Notifications](notifications.md)
- [Assign calls](assign-calls.md)
- [Transfers](transfers.md)
- [How Linedesk answers your calls](how-linedesk-answers-calls.md)
