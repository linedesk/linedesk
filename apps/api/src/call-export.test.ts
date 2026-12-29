import { describe, expect, test } from 'vitest'
import { callsCsv, callsTable, csvCell, type ExportedCall } from './call-export.ts'

const call = {
  id: 'call-1',
  started_at: '2026-01-15T15:30:00.000Z',
  duration_sec: 125,
  from_number: '+1 503 555 0100',
  callerName: 'Brightwater Plumbing & Heating',
  urgency: 'normal',
  outcome: 'booked',
  title: 'Leak, kitchen sink',
  summary: 'Caller asked for a visit.',
  action_items: [{ text: 'Send confirmation' }, { text: 'Bring a wrench' }],
} as unknown as ExportedCall

describe('csvCell', () => {
  test('quotes commas, quotes and newlines', () => {
    expect(csvCell('a, "b"')).toBe('"a, ""b"""')
    expect(csvCell('first\nsecond')).toBe('"first\nsecond"')
    expect(csvCell('first\rsecond')).toBe('"first\rsecond"')
  })

  test('text a spreadsheet would run as a formula gets a leading apostrophe', () => {
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`)
    expect(csvCell('@SUM(A1:A2)')).toBe("'@SUM(A1:A2)")
    expect(csvCell('+cmd')).toBe("'+cmd")
    expect(csvCell('-cmd')).toBe("'-cmd")
    expect(csvCell('\tSUM(A1)')).toBe("'\tSUM(A1)")
  })

  test('phone numbers and negative numbers stay as they are', () => {
    expect(csvCell('+1 503 555 0100')).toBe('+1 503 555 0100')
    expect(csvCell('-12')).toBe('-12')
    expect(csvCell(-12)).toBe('-12')
  })

  test('null and undefined are empty cells, zero is not', () => {
    expect(csvCell(null)).toBe('')
    expect(csvCell(undefined)).toBe('')
    expect(csvCell(0)).toBe('0')
  })
})

describe('callsTable', () => {
  test('formats the start time in the given time zone and joins the next steps', () => {
    const table = callsTable([call], 'America/New_York')
    expect(table.header).toEqual([
      'Started',
      'Duration (s)',
      'From',
      'Caller',
      'Urgency',
      'Outcome',
      'Title',
      'Summary',
      'Next steps',
      'Call ID',
    ])
    expect(table.rows).toEqual([
      [
        '2026-01-15 10:30',
        125,
        '+1 503 555 0100',
        'Brightwater Plumbing & Heating',
        'normal',
        'booked',
        'Leak, kitchen sink',
        'Caller asked for a visit.',
        'Send confirmation; Bring a wrench',
        'call-1',
      ],
    ])
    expect(callsTable([call], 'Asia/Dhaka').rows[0]?.[0]).toBe('2026-01-15 21:30')
  })
})

describe('callsCsv', () => {
  test('starts with a byte order mark and uses CRLF', () => {
    const csv = callsCsv([call], 'America/New_York')
    expect(csv.startsWith('\uFEFFStarted,Duration (s),From,Caller')).toBe(true)
    expect(csv).toContain(
      '2026-01-15 10:30,125,+1 503 555 0100,Brightwater Plumbing & Heating,normal,booked,"Leak, kitchen sink"',
    )
    expect(csv.endsWith('\r\n')).toBe(true)
    expect(csv.replaceAll('\r\n', '')).not.toContain('\n')
  })
})
