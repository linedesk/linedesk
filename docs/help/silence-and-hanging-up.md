---
title: Silence and hanging up
description: Set how fast your assistant talks, what it does when the line goes quiet, and when and how it ends a call, under Assistant › Advanced.
topic: assistant
order: 5
app: assistant/advanced
updated: 2026-12-05
---

The defaults suit most businesses. Change them in [Assistant › Advanced](app:assistant/advanced).

## Talking speed

1. Open [Assistant › Advanced](app:assistant/advanced).
2. Under **Talking speed**, move the slider toward **Slower** or **Faster**. It runs from 20% slower to 20% faster. Arrow keys move it by 1%.
3. Select **Save**.

**Normal** is the voice's own pace. Select **Normal** under the slider to go back to it. The change applies from the next call.

## Silence on the line

When a caller says nothing, the assistant asks if they are still there. The setting reads as one sentence: "After [8] seconds of silence Maya asks [Are you still there?], up to [2] times."

- **Ask after, seconds**: the wait before the first question, and between questions. From 4 to 30 seconds. The default is 8.
- **What it asks**: the words. The default is "Are you still there?".
- **Times to ask**: from 0 to 4. The default is 2. With 0, the assistant does not ask.

The assistant never asks this while a call is being put through to a person.

## Hanging up

- **What it says when the caller has nothing else**: the goodbye before the assistant ends a call that is finished. The default is "Thanks for calling. Goodbye!".
- **After silence, seconds**: when the line stays silent this long, the assistant says its closing line and hangs up. From 4 to 120 seconds. The default is 24. It must be longer than the last question's time (wait times the number of questions: 16 seconds with the defaults).
- **What it says before hanging up**: the closing line for a silent call. The default asks the caller to call back anytime.
- **Longest call, minutes**: the assistant ends a call that gets this long. From 1 to 30 minutes. The default is 20. This limits what one call can cost.

A call that was put through to a person is never ended by the assistant, and it can go on past the limit.

## Good to know

- Each line you write can have at most 200 characters.
- If a value is out of range, the app shows what is allowed when you save.
- Callers on slow lines may pause while they think. If your callers get cut off, raise the wait times.
- Try your changes with a [test call](test-call.md): stay silent to hear the reminders.

## Related

- [Voice and call quality](voice.md)
- [Transfers](transfers.md)
- [Making a test call](test-call.md)
