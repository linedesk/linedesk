---
title: Speech, AI model and voice
description: Connect the services that let the assistant hear, think and speak on calls, test them, and see what each costs per call minute.
topic: dev-configure
order: 4
app: admin/providers/answering
updated: 2026-12-05
---

To answer a call, the assistant must hear the caller, decide what to say and speak. On a self-hosted server you connect the services for this under [Server admin › Providers › Answering calls](app:admin/providers/answering). Until they are connected, calls are logged as missed.

## Pick a way

The page has two tabs under **How calls are answered**:

| | One realtime model | Three parts |
| --- | --- | --- |
| What it is | One speech-to-speech model hears and speaks (OpenAI Realtime) | Speech to text, a language model and a voice, each from its own service |
| Accounts | One (OpenAI) | Up to three |
| Rough cost | About $0.05 per call minute (gpt-realtime-mini) | The sum of the three parts below |
| Not available | Warm transfer, the voice picker, the cached greeting | Nothing |

Pick **Three parts** when your assistants put callers through to your team (warm transfer) or need a choice of voices. To go back from the realtime model to three parts, disconnect OpenAI Realtime.

> **Note:** While nothing is connected, the page offers **Or use one key for speech, model and voice**: one OpenAI key, tested first and stored only when it works. Calls are then answered by OpenAI Realtime, with the limits above.

## Three parts

Connect one service in each list. **Recommended** marks our pick. **Show more** lists the others.

| Part | Services | Rough cost (list prices) |
| --- | --- | --- |
| Speech to text | **AssemblyAI** (recommended), Deepgram, ElevenLabs Scribe, OpenAI transcription | AssemblyAI about $0.0075, Deepgram about $0.008, OpenAI about $0.003 per call minute; ElevenLabs per hour of audio on your plan |
| Language model | **OpenAI** (recommended), OpenRouter, Anthropic, Google Gemini, Groq, Mistral | OpenRouter about $0.003 per call minute with the default models; the others per token at their list prices |
| Voice | **ElevenLabs** (recommended), Cartesia | ElevenLabs about $0.02 per call minute; Cartesia per character on your plan |

## Connect a service

1. Open [Server admin › Providers › Answering calls](app:admin/providers/answering) and click the tab.
2. Click **Connect** on the service. The dialog shows **How to get a key** with the steps and a link to the service.
3. Create the key at the service. For example, AssemblyAI: sign up at assemblyai.com, add a payment method, then copy the key under **Dashboard › API Keys**.
4. Do the privacy step, where the dialog shows one. It keeps the service from training on your calls, for example AssemblyAI's **Opt Out of Data Sharing for Model Improvement Program** or ElevenLabs' **Data use** switch.
5. Paste the key and click **Save**. Linedesk tests it at once. When it works, the dialog closes and the service shows **Works**.
6. Repeat for the other two parts.

OpenRouter also has **Connect with OpenRouter**: you sign in there and it creates the key for you.

## Try it

**Test again** checks the key and is free. **Try it** makes a real round trip and costs a little:

- Speech to text: **Transcribe a sample call** and compare it with what was said.
- Language model: **Ask it a caller's question** and see the answer and how long it took.
- Voice: **Hear the voice** plays the greeting a caller would hear.

Then make a test call from the browser. See [Test call](../test-call.md).

## Settings per service

- **AssemblyAI › Wait for callers to finish** (on by default): the assistant waits until the caller is done. Off, it answers about a quarter of a second sooner but often starts while the caller only pauses.
- **OpenRouter › Zero data retention only** (on by default): calls only go to endpoints that keep nothing after answering. Calls never go to providers that train on them, with this switch on or off.
- Models: each quality level (Standard, Premium, Ultra) has default models. See and change them under [Server admin › Call quality](app:admin/call-quality). Each assistant picks its own voice.

## Good to know

- Keys are stored encrypted with `SECRETS_KEY`. Without it, the page says keys can't be saved.
- A background check tests each key every 6 hours. See [Troubleshooting](troubleshooting.md#a-provider-shows-red).
- Keys can also go into `.env` (for example `ASSEMBLYAI_STT_API_KEY`, `OPENAI_API_KEY`, `ELEVENLABS_API_KEY`). A value saved in the app wins. See [Settings reference](settings-reference.md).
- Deep reference: [self-hosting.md](https://github.com/linedesk/linedesk/blob/main/docs/self-hosting.md#install).

## Related

- [Phone carrier](phone-carrier.md)
- [Voice](../voice.md)
- [Test call](../test-call.md)
- [Settings reference](settings-reference.md)
