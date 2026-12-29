// Search (/) covers every call: caller, number, title, summary and transcript text.
import type { Call, Contact, TranscriptSegment } from '@linedesk/db/types'
import type { ReactNode } from 'react'
import { callerName, callTitle, formatPhone } from '../inbox-model.ts'
import { i18n } from '../i18n/index.tsx'
import { fold } from '../ui/fold.ts'

export type SearchHit = { field: string; text: string; atMs?: number }

type Searchable = { call: Call; contact?: Contact; segments: TranscriptSegment[]; assistantName: string }

function speakerName(s: TranscriptSegment, callerLabel: string, assistantName: string): string {
  return s.speaker === 'caller'
    ? callerLabel
    : s.speaker === 'agent'
      ? assistantName
      : s.speaker === 'human'
        ? i18n().t('inbox.search.team')
        : i18n().t('inbox.search.event')
}

function textsOf({ call, contact, segments, assistantName }: Searchable): SearchHit[] {
  const caller = callerName(call, contact)
  return [
    { field: i18n().t('inbox.search.summary'), text: call.summary ?? '' },
    { field: i18n().t('inbox.search.topic'), text: callTitle(call) },
    ...segments.map(s => ({ field: speakerName(s, caller, assistantName), text: s.text, atMs: s.at_ms })),
  ]
}

const has = (text: string, q: string) => fold(text).includes(q)
const normalize = (query: string) => fold(query.trim())
const wordsOf = (query: string) => normalize(query).split(/\s+/).filter(Boolean)
const digitsOf = (text: string) => text.replace(/\D/g, '')

/** The digits of a query written like a phone number ("(503) 555-0100"), or null for any other query. */
function phoneDigits(query: string): string | null {
  const digits = digitsOf(query)
  return /^[\d\s()+.-]+$/.test(query.trim()) && digits.length >= 3 ? digits : null
}

/** Where the query appears in the call's content: the whole query first, else the first of its words; null if nowhere. */
export function searchHit(item: Searchable, query: string): SearchHit | null {
  const texts = textsOf(item)
  const q = normalize(query)
  return texts.find(t => has(t.text, q)) ?? texts.find(t => wordsOf(query).some(w => has(t.text, w))) ?? null
}

/** A call matches when the query is its number (any punctuation), or every word of the query appears somewhere in it, in any order. */
export function matchesSearch(item: Searchable, query: string): boolean {
  const { call, contact } = item
  const phone = phoneDigits(query)
  if (phone && digitsOf(call.from_number).includes(phone)) return true
  const everything = fold(
    [
      callerName(call, contact),
      contact?.company,
      call.from_number,
      formatPhone(call.from_number),
      ...textsOf(item).map(t => t.text),
    ]
      .filter(Boolean)
      .join('\n'),
  )
  return wordsOf(query).every(word => everything.includes(word))
}

/** What to mark in a text: the whole query if it is there, else the first of its words that is. */
function termIn(text: string, query: string): string | null {
  const lower = fold(text)
  return [normalize(query), ...wordsOf(query)].find(term => term && lower.includes(term)) ?? null
}

/** Where `term` (already folded) sits in the original text. Folding can change length, so a folded index cannot slice `text`. */
function rangeOf(text: string, term: string): [number, number] {
  const origin: number[] = []
  let at = 0
  for (const char of text) {
    const folded = fold(char)
    for (let n = 0; n < folded.length; n++) origin.push(at)
    at += char.length
  }
  const start = fold(text).indexOf(term)
  let end = start + term.length
  while (origin[end] === origin[end - 1]) end++ // never stop inside a character
  return [origin[start]!, origin[end] ?? text.length]
}

/** Wrap the first match in <mark>; with `max`, trim the text around the match. */
export function highlight(text: string, query: string | null, max?: number): ReactNode {
  const clip = (t: string) => (max && t.length > max ? `${t.slice(0, max)}…` : t)
  const q = query ? termIn(text, query) : null
  if (!q) return clip(text)
  const [i, end] = rangeOf(text, q)
  const from = max && text.length > max ? Math.max(0, i - Math.round(max * 0.3)) : 0
  const to = max && text.length > max ? Math.min(text.length, from + max) : text.length
  return (
    <>
      {from > 0 ? '…' : ''}
      {text.slice(from, i)}
      <mark>{text.slice(i, end)}</mark>
      {text.slice(end, to)}
      {to < text.length ? '…' : ''}
    </>
  )
}
