// In-call SMS (LIN-941): what an assistant's texts may be, filling a fixed text, checking a text the assistant
// wrote, and who may run the two actions.
import { describe, expect, test } from 'vitest'
import {
  actions,
  assistantUpdate,
  customVariablesOf,
  fillText,
  isTextableNumber,
  LINK_SHORTENERS,
  messageSendText,
  rolePermissions,
  senderNumbersOf,
  textContentProblem,
  textTemplatesInput,
  textUrlProblem,
  textValueProblem,
  variablesOf,
  workspaceSetTexts,
  writtenText,
} from './index.ts'

const fixed = (name: string, body: string, id = name.replace(/\W/g, '')) => ({ id, name, mode: 'fixed' as const, body })
const written = (name: string, instruction: string, id = name.replace(/\W/g, '')) => ({
  id,
  name,
  mode: 'assistant' as const,
  instruction,
})
const ok = (texts: unknown[]) => textTemplatesInput.safeParse(texts).success

describe('an assistant’s texts', () => {
  test('at most ten, each with a unique name and id; a fixed text or an instruction of at most 300 characters', () => {
    expect(ok([fixed('Online booking', 'Book online here: https://brightwater.example/book')])).toBe(true)
    expect(ok([written('Directions', 'Where to park. Include https://maps.example/x')])).toBe(true)
    expect(ok([])).toBe(true)
    expect(ok(Array.from({ length: 11 }, (_, i) => fixed(`Text ${i}`, 'Hello')))).toBe(false)
    expect(ok([fixed('', 'Hello')])).toBe(false)
    expect(ok([fixed('n'.repeat(41), 'Hello')])).toBe(false)
    expect(ok([fixed('Empty', '  ')])).toBe(false)
    expect(ok([written('Empty', '')])).toBe(false)
    expect(ok([fixed('Long', 'a'.repeat(301))])).toBe(false)
    expect(ok([written('Long', 'a'.repeat(301))])).toBe(false)
    expect(ok([fixed('Book', 'A', 'a'), fixed('book', 'B', 'b')])).toBe(false)
    expect(ok([fixed('One', 'A', 'x'), fixed('Two', 'B', 'x')])).toBe(false)
    expect(ok([{ ...fixed('Book', 'A'), id: 'no spaces' }])).toBe(false)
  })

  test('each text keeps only what its mode uses', () => {
    const parsed = textTemplatesInput.parse([
      { id: 'a', name: ' Book ', mode: 'fixed', body: ' Book here ', instruction: 'ignored' },
      { id: 'b', name: 'Directions', mode: 'assistant', body: 'ignored', instruction: 'Where to park' },
    ])
    expect(parsed).toEqual([
      { id: 'a', name: 'Book', mode: 'fixed', body: 'Book here' },
      { id: 'b', name: 'Directions', mode: 'assistant', instruction: 'Where to park' },
    ])
  })

  test('variables: {lower_case} names, braces in pairs, at most five the assistant fills', () => {
    expect(variablesOf('Hi {caller_name}, your visit is on {date} at {date}.')).toEqual({
      variables: ['caller_name', 'date'],
    })
    expect(customVariablesOf('{business}: {caller_name}, see you {date} at {address}')).toEqual(['date', 'address'])
    expect(textContentProblem({ mode: 'fixed', body: 'Your visit is on {date' })).toBe('braces')
    expect(textContentProblem({ mode: 'fixed', body: 'Your visit is on date}' })).toBe('braces')
    expect(textContentProblem({ mode: 'fixed', body: 'On {{date}}' })).toBe('braces')
    expect(textContentProblem({ mode: 'fixed', body: 'On {Date}' })).toBe('variableName')
    expect(textContentProblem({ mode: 'fixed', body: 'On { date }' })).toBe('variableName')
    expect(textContentProblem({ mode: 'fixed', body: `On {${'a'.repeat(31)}}` })).toBe('variableName')
    expect(textContentProblem({ mode: 'fixed', body: '{a} {b} {c} {d} {e} {business} {caller_name}' })).toBeNull()
    expect(textContentProblem({ mode: 'fixed', body: '{a} {b} {c} {d} {e} {f}' })).toBe('tooManyVariables')
    // An instruction is not a template: braces there are plain words.
    expect(textContentProblem({ mode: 'assistant', instruction: 'Say {whatever}' })).toBeNull()
  })

  test('links in a text follow the link rules; a control character is refused, a line break is not', () => {
    const body = (text: string) => textContentProblem({ mode: 'fixed', body: text })
    expect(body('Book here: https://brightwater.example/book.')).toBeNull()
    expect(body('Book here: brightwater.example/book')).toBeNull()
    expect(body('Book here: http://brightwater.example/book')).toBe('urlHttps')
    expect(body('Book here: https://user:pw@brightwater.example/book')).toBe('urlInvalid')
    expect(body('Book here: https://203.0.113.7/book')).toBe('urlInvalid')
    expect(body('Book here: 203.0.113.7/book')).toBe('urlInvalid')
    expect(body('Book here: https://bit.ly/abc')).toBe('shortener')
    expect(body('Book here: https://bit.ly./abc')).toBe('shortener')
    expect(body('Book here: bit.ly/abc')).toBe('shortener')
    expect(body('Book here: https://brightwater.example/{date}')).toBe('linkVariable')
    expect(body('Line one\nline two')).toBeNull()
    expect(body('Book\u200b here')).toBe('controlChars')
    expect(body('Book\there')).toBe('controlChars')
    expect(textContentProblem({ mode: 'assistant', instruction: 'Send https://tinyurl.com/x' })).toBe('shortener')
    for (const host of LINK_SHORTENERS) expect(textUrlProblem(`https://${host}/abc`)).toBe('shortener')
    expect(textUrlProblem('https://notbit.ly/abc')).toBeNull()
  })

  test('set with assistant.update, applied as a patch like its other settings', () => {
    const input = { assistantId: 'as_1', text_templates: [fixed('Online booking', 'https://brightwater.example/book')] }
    const parsed = assistantUpdate.input.parse(input)
    expect(assistantUpdate.patch!.set(parsed, '2026-12-04T00:00:00Z')).toEqual({ text_templates: input.text_templates })
    const shortener = { ...input, text_templates: [fixed('Book', 'https://bit.ly/x')] }
    expect(assistantUpdate.input.safeParse(shortener).success).toBe(false)
  })
})

describe('filling a fixed text', () => {
  const body = 'Hi {caller_name}, {business} sees you on {date}.'

  test('the server fills business and a known caller name; the assistant the rest', () => {
    expect(fillText(body, { business: 'Brightwater', caller_name: 'Mike' }, { date: 'Monday at 9' })).toBe(
      'Hi Mike, Brightwater sees you on Monday at 9.',
    )
    // A caller name the call knows wins over the assistant's.
    expect(fillText(body, { business: 'B', caller_name: 'Mike' }, { date: 'Mon', caller_name: 'X' })).toBe(
      'Hi Mike, B sees you on Mon.',
    )
    expect(fillText(body, { business: 'B' }, { date: 'Mon', caller_name: 'Ann' })).toBe('Hi Ann, B sees you on Mon.')
  })

  test('every variable needs a value: plain words, at most 100 characters, no links', () => {
    expect(fillText(body, { business: 'B' }, { date: 'Mon' })).toBeNull()
    expect(fillText(body, { business: 'B', caller_name: 'Mike' }, {})).toBeNull()
    expect(fillText(body, { business: 'B', caller_name: 'Mike' }, { date: '  ' })).toBeNull()
    expect(textValueProblem('Monday at 9')).toBeNull()
    expect(textValueProblem('12 Elm St. Apt 4')).toBeNull()
    expect(textValueProblem('a'.repeat(101))).toBe('invalid')
    expect(textValueProblem('Mon\nday')).toBe('invalid')
    expect(textValueProblem('see https://evil.example')).toBe('invalid')
    expect(textValueProblem('see evil.example/x')).toBe('invalid')
    expect(textValueProblem('192.0.2.1')).toBe('invalid')
    // A value is put in once: braces in it are not filled again.
    expect(fillText('On {date}', {}, { date: '{business}' })).toBe('On {business}')
  })

  test('the filled text has only the links and phone numbers the business wrote', () => {
    // A caller who named themselves "evil.com/login": the caller name is not the business's.
    expect(fillText(body, { business: 'B', caller_name: 'evil.com/login' }, { date: 'Mon' })).toBeNull()
    // A value that completes a link of the fixed text.
    expect(fillText('Book at {site}.com', {}, { site: 'evil' })).toBeNull()
    // A number to call that the business did not write.
    expect(fillText(body, { business: 'B', caller_name: 'Ann' }, { date: 'Mon, call 1 900 555 0142' })).toBeNull()
    expect(fillText('Call us at +1 503 555 0100 on {date}.', {}, { date: 'Mon' })).toBe(
      'Call us at +1 503 555 0100 on Mon.',
    )
    expect(fillText('Book: https://brightwater.example/book ({date})', {}, { date: '2026-12-08' })).toBe(
      'Book: https://brightwater.example/book (2026-12-08)',
    )
    // The business's own name may look like a link.
    expect(fillText('{business}: see you {date}', { business: 'Brightwater.example' }, { date: 'Mon' })).toBe(
      'Brightwater.example: see you Mon',
    )
  })
})

describe('a text the assistant writes', () => {
  const instruction = 'Directions to our shop and where to park. Include https://maps.example/x'

  test('control characters become spaces; at most 300 characters', () => {
    expect(writtenText('Park behind\nthe shop.\u0007', instruction)).toBe('Park behind the shop.')
    expect(writtenText('', instruction)).toBeNull()
    expect(writtenText(undefined, instruction)).toBeNull()
    expect(writtenText('a'.repeat(301), instruction)).toBeNull()
  })

  test('only the links of its instruction, written exactly so', () => {
    expect(writtenText('Map: https://maps.example/x. Park in the back.', instruction)).toBe(
      'Map: https://maps.example/x. Park in the back.',
    )
    expect(writtenText('Map: https://maps.example/y', instruction)).toBeNull()
    expect(writtenText('Map: https://maps.example/x?a=1', instruction)).toBeNull()
    expect(writtenText('Map: evil.example', instruction)).toBeNull()
    expect(writtenText('Call 192.0.2.1', instruction)).toBeNull()
  })

  test('a link must be one of the instruction, not a part of it; a phone number too', () => {
    const own = 'Send the booking link https://book.brightwater.example/x or call (503) 555-0100.'
    expect(writtenText('Book: https://book.brightwater.example/x', own)).toBe(
      'Book: https://book.brightwater.example/x',
    )
    expect(writtenText('Book: brightwater.example', own)).toBeNull()
    expect(writtenText('Book: https://book.brightwater.ex', own)).toBeNull()
    expect(writtenText('Or call 503-555-0100.', own)).toBe('Or call 503-555-0100.')
    expect(writtenText('Or call 1-900-555-0142.', own)).toBeNull()
  })
})

describe('message.sendText and workspace.setTexts', () => {
  test('in the registry; the send only for the voice agent, the switch only for server admins', () => {
    expect(actions.get('message.sendText')).toBe(messageSendText)
    expect(actions.get('workspace.setTexts')).toBe(workspaceSetTexts)
    expect(messageSendText.permission).toBe('agent')
    expect(rolePermissions.agent).toContain('agent')
    for (const role of ['owner', 'admin', 'member'] as const) expect(rolePermissions[role]).not.toContain('agent')
    expect(workspaceSetTexts.permission).toBe('instance:admin')
    expect(messageSendText.patch).toBeUndefined()
  })

  test('the agent names a text and its call, with values or its own words; never a number', () => {
    expect(messageSendText.input.safeParse({ callId: 'call_1', name: 'Online booking' }).success).toBe(true)
    expect(messageSendText.input.safeParse({ callId: 'c', name: 'A', values: { date: 'Mon' } }).success).toBe(true)
    expect(messageSendText.input.safeParse({ callId: 'c', name: 'A', text: 'Hi' }).success).toBe(true)
    expect(messageSendText.input.safeParse({ name: 'Online booking' }).success).toBe(false)
    expect(Object.keys(messageSendText.input.parse({ callId: 'c', name: 'l', to: '+15035550142' }))).toEqual([
      'callId',
      'name',
    ])
  })
})

test('US and Canadian numbers can get a text; others and withheld ones cannot', () => {
  expect(isTextableNumber('+15035550142')).toBe(true)
  expect(isTextableNumber('+14165550142')).toBe(true)
  expect(isTextableNumber('+4930123456')).toBe(false)
  expect(isTextableNumber('anonymous')).toBe(false)
  expect(isTextableNumber('+1503555014')).toBe(false)
})

test('the Caribbean countries of the +1 plan cannot get a text', () => {
  for (const n of ['+18765550142', '+18095550142', '+12685550142', '+12465550142'])
    expect(isTextableNumber(n), n).toBe(false)
  expect(isTextableNumber('+16045550142')).toBe(true)
})

test('sender numbers: E.164, separated by commas', () => {
  expect(senderNumbersOf('+15035550100, +15035550101')).toEqual(['+15035550100', '+15035550101'])
  expect(senderNumbersOf('+15035550100, 5035550101')).toEqual([])
  expect(senderNumbersOf('')).toEqual([])
})
