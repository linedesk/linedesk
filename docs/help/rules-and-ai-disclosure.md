---
title: Rules and AI disclosure
description: Decide whether and when your assistant says it is an AI, set its tone, and switch call-handling habits on or off, under Assistant › Rules.
topic: assistant
order: 4
app: assistant/rules
updated: 2026-12-05
---

[Assistant › Rules](app:assistant/rules) holds the settings for how your assistant presents itself and how it handles calls. Each change saves at once.

## AI disclosure

**AI disclosure** sets whether and when the assistant says it is an AI. The assistant never claims to be a human in any mode. The choices:

- **At the start of the call**: the greeting says it. This is the default for new assistants.
- **At the start, caller must agree**: the greeting says it and asks the caller to agree to continue.
- **Only when asked**: the assistant says it only if a caller asks.
- **Don't mention**: the assistant does not bring it up. If asked, it says it is an AI.
- **Never, not even when asked**: the assistant neither confirms nor denies it.

Picking a mode that says it at the start adds the sentence to your greeting, where you can edit it. The other modes take it out. The greeting is said as you saved it.

The app shows a warning when a mode may not fit your workspace's country.

## Communication style

**Communication style** sets the tone. The default is **Standard**. The choices: **Standard**, **Professional and friendly**, **Casual and relaxed**, **Formal and factual**, or **Empathetic and warm**.

## Call handling

Each switch changes how the assistant handles calls. A switch you changed from its default is marked **Changed**.

- **Ask for the caller's name if unknown**: on by default.
- **Offer a callback when you can't answer**: on by default.
- **Confirm the callback number**: off by default.
- **Remember past calls**: on by default. The assistant knows the caller's earlier calls, open next steps and upcoming appointments.

## Recording notice

If your calls are recorded, many places require that callers are told. The notice is part of the greeting: what the greeting says is what callers hear.

- When calls are recorded and the greeting does not mention it, [Assistant › General](app:assistant/general) shows a hint under the greeting with **Add recording notice**. It adds the sentence "This call may be recorded and transcribed." (in the assistant's main language).
- When calls are not recorded but the greeting says they may be, the hint offers **Remove that sentence**.

How long recordings are kept is set under [Workspace settings › General › Recordings](app:workspace/general/recordings). With **Don't keep (delete after the summary)**, calls are not recorded at all. If recording is off on your server, a server admin turns it on under [Server admin › Providers › Recording storage](app:admin/providers/recording).

## You decide what the law needs

Laws about AI disclosure and call recording differ by country and state. Some places only need a notice, others need the caller's consent. You decide what applies to you. This is not legal advice: check the rules where you and your callers are.

## Related

- [Greeting and languages](greeting-and-languages.md)
- [Recordings and call export](recordings-and-export.md)
- [Making a test call](test-call.md)
