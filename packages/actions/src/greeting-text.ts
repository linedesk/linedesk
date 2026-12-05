// The recording notice as a sentence of the greeting text (LIN-819), written in by the settings and the onboarding. The
// call says the saved greeting as written.

import type { Language } from './languages.ts'
import { mentionsRecording, spokenLines } from './spoken-lines.ts'

/**
 * The greeting with a sentence (the recording notice) said right after it: before its closing question when it ends
 * with one ("How can I help?"), so the caller hears the notice without a pause and answers the question last.
 */
export function withSentenceBeforeQuestion(greeting: string, sentence: string): string {
  const sentences = greeting
    .trim()
    .match(SENTENCE)
    ?.map(s => s.trim()) ?? [greeting.trim()]
  const question = sentences.length > 1 && /[?？]$/.test(sentences.at(-1) ?? '') ? sentences.pop() : undefined
  return [...sentences, sentence, ...(question ? [question] : [])].join(' ')
}

/**
 * The greeting with the recording notice in it (LIN-819: the sentence is part of the greeting text, the agent adds
 * nothing): `language`'s default sentence before the closing question, unless the greeting already says the call is
 * recorded. An empty greeting gets the fallback greeting first, as a call would open with it.
 */
export function withRecordingSentence(greeting: string, language: Language = 'en'): string {
  if (mentionsRecording(greeting)) return greeting
  const lines = spokenLines(language)
  return withSentenceBeforeQuestion(greeting.trim() || lines.fallbackGreeting, lines.recordingNotice)
}

/** The greeting without its sentences that say the call is recorded (recording turned off). */
export function withoutRecordingSentence(greeting: string): string {
  const sentences =
    greeting
      .trim()
      .match(SENTENCE)
      ?.map(s => s.trim()) ?? []
  return sentences.filter(s => !mentionsRecording(s)).join(' ')
}

/** Sentences, also with the full stops and question marks of Hindi and Japanese. */
const SENTENCE = /[^.!?。！？।]+[.!?。！？।]+|[^.!?。！？।]+$/g
