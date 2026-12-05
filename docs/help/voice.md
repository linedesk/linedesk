---
title: Voice and call quality
description: Choose how your assistant sounds, play samples, pick a call quality level, and clone a voice where your server allows it.
topic: assistant
order: 3
app: assistant/general
updated: 2026-12-05
---

The voice decides how your assistant sounds on the phone. Call quality decides how smart and natural it is. Both are under [Assistant › General](app:assistant/general).

## Choose a voice

1. Open [Assistant › General](app:assistant/general) and find **Voice**.
2. Select **Play** next to a voice to hear a sample.
3. Select the voice you want. The list suggests voices that fit your languages. The pick saves at once.

Select **More voices** to see every voice from your voice providers. You can search, and filter by language, accent, gender and provider. A voice marked "Native" in a language speaks it without an accent. A voice that is not native still speaks the language, with its own accent.

If you change the assistant's languages and the voice cannot speak them, the voice changes to one that can, and the app tells you. You can undo it.

The change applies from the next call.

## Call quality

**Call quality** shows the levels your server offers, up to three. Each shows a short description and, where calls have a price, its price per minute. The server's default level is marked **Default**:

- **Standard**: fast and reliable for most calls.
- **Premium**: a smarter model and a more expressive voice, for longer or trickier calls.
- **Ultra**: the most natural conversation. One model hears and speaks, with real pauses and tone.

Select **Choose specific models** to pick the language model and the voice model yourself (on Ultra: the realtime model). Each stays on its default until you change it. **Back to defaults** resets them.

On Ultra, the assistant speaks with the voices of its realtime model. Pick one in the **Voice** card, and play a sample first.

Premium and Ultra can cost more per minute. Where calls have a price, only workspace owners and admins can raise the level; anyone who can edit the assistant can lower it. If you do not see **Call quality** at all, the company that provides Linedesk to you sets it. The change applies from the next call.

## Clone a voice

Where your voice provider can clone and a server admin turned cloning on (it is off by default), **Clone a voice** appears under the voices. You give the voice a name, upload one to two minutes of clear speech (MP3, WAV, M4A, WebM or OGG, at most 10 MB), confirm that the speaker agreed to the cloning, and select **Clone voice**. The recording goes to the voice provider and Linedesk does not keep it. The new voice becomes your assistant's voice at once.

## Good to know

- Voices come from the providers set up on your server. On a self-hosted server, a server admin adds provider keys under [Server admin › Providers](app:admin/providers). Without a key you cannot hear samples.
- Talking speed is under **Advanced**. See [Silence and hanging up](silence-and-hanging-up.md).

## Related

- [Greeting and languages](greeting-and-languages.md)
- [Making a test call](test-call.md)
- [Silence and hanging up](silence-and-hanging-up.md)
