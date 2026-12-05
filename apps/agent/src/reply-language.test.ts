// The voice follows the language the caller speaks (LIN-268). What the assistant replies in comes from the prompt's
// language line (LIN-964: no extra rule is added when the caller switches).
import { initializeLogger, voice } from '@livekit/agents'
import { beforeAll, expect, test } from 'vitest'
import { followCallerLanguage, type LanguageVoice } from './caller-language.ts'

beforeAll(() => initializeLogger({ pretty: false, level: 'fatal' }))

test('each switch of the voice is passed on', () => {
  const session = new voice.AgentSession({})
  const tts: LanguageVoice & { languages: string[] } = {
    languages: [],
    updateOptions: ({ language }) => void tts.languages.push(language!),
  }
  const switches: string[] = []
  const spokenNow = followCallerLanguage(session, tts, { main: 'de', others: ['zh', 'pl'] }, 'call_1', language =>
    switches.push(language),
  )
  const heard = (language: string, transcript: string) =>
    session.emit(voice.AgentSessionEventTypes.UserInputTranscribed, {
      type: 'user_input_transcribed',
      isFinal: true,
      language,
      transcript,
      speakerId: null,
      createdAt: Date.now(),
    } as never)
  heard('zh', '我家卫生间的马桶一直漏水')
  heard('zh', '我叫王丽，姓王')
  heard('de', 'Können wir bitte Deutsch sprechen')
  expect(switches).toEqual(['zh', 'de'])
  expect(tts.languages).toEqual(['zh', 'de'])
  expect(spokenNow()).toBe('de')
})
