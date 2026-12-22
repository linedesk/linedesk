// Contacts from a CSV file: read its bytes, parse it, guess which column is what, and plan the import
// (what is new, what matches an existing contact by number or email, what cannot be read). Pure, so it
// is tested without a browser; the dialog (ImportContacts.tsx) shows the plan and sends it with contact.import.
import { CONTACT_IMPORT_LIMITS, type NationalPhoneProblem, nameInSentence, phoneFromDigits } from '@linedesk/actions'
import type { Contact } from '@linedesk/db/types'
import type { Table } from '../insights/spreadsheet.ts'
import { formatNumber } from '../onboarding/flow.ts'
import { intlLocale } from '../i18n/format.ts'
import { i18n } from '../i18n/index.tsx'

export const IMPORT_FIELDS = ['phone', 'name', 'company', 'email', 'address', 'note'] as const
export type ImportField = (typeof IMPORT_FIELDS)[number]
/** Per column of the file: the contact field it fills, or `skip`. */
export type ColumnMap = (ImportField | 'skip')[]
export type ImportRow = { phone: string } & Partial<Record<Exclude<ImportField, 'phone'>, string>>
type TextField = Exclude<ImportField, 'phone'>

/**
 * The example file the dialog offers to download: one column per field, named as guessColumns maps it
 * (a test imports it), fictional US contacts; an empty cell and a value with commas show how those look.
 */
export const EXAMPLE_FILE_NAME = 'linedesk-contacts-example.csv'
// i18n-ignore: an example file to fill in; its column names are the ones guessColumns reads
export const EXAMPLE_CONTACTS: Table = {
  header: ['Name', 'Phone', 'Company', 'Email', 'Address', 'Note'],
  rows: [
    ['Sam Patel', '+1 503 555 0111', 'Patel Dental', 'sam@example.com', '1200 SW Main St, Portland, OR 97205', ''],
    ['Dana Brooks', '+1 503 555 0122', '', 'dana.brooks@example.com', '', 'Prefers a text message'],
    [
      'Luis Ortega',
      '+1 503 555 0133',
      'Ortega Builders',
      '',
      '845 NE Alberta St, Portland, OR 97211',
      'Gate code 4512, ring twice',
    ],
    ['Grace Kim', '+1 503 555 0144', '', 'grace.kim@example.com', '', ''],
  ],
}

/** Fields several columns can fill: the first readable number wins; name parts and address parts are joined. */
export const MULTI_COLUMN_FIELDS: readonly (ImportField | 'skip')[] = ['phone', 'name', 'address']
const JOIN: Partial<Record<TextField, string>> = { name: ' ', address: ', ' }

export const MAX_FILE_BYTES = 10 * 1024 * 1024
const excelFile = () => i18n().t('contacts.import.excel')
const notCsv = () => i18n().t('contacts.import.notCsv')

/** Why a file of this size is not read, or null. */
export function fileSizeProblem(bytes: number): string | null {
  if (bytes === 0) return i18n().t('contacts.import.empty')
  if (bytes <= MAX_FILE_BYTES) return null
  const mb = (n: number) => Math.round((n / 1024 / 1024) * 10) / 10
  return i18n().t('contacts.import.tooBig', { size: mb(bytes), max: mb(MAX_FILE_BYTES) })
}

const startsWith = (bytes: Uint8Array, magic: number[]) => magic.every((b, i) => bytes[i] === b)

/** Excel saves UTF-8 (with a BOM), UTF-16 ("Unicode text") or Windows-1252 (plain "CSV" on Windows). */
function decode(bytes: Uint8Array): string {
  if (startsWith(bytes, [0xff, 0xfe])) return new TextDecoder('utf-16le').decode(bytes)
  if (startsWith(bytes, [0xfe, 0xff])) return new TextDecoder('utf-16be').decode(bytes)
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return new TextDecoder('windows-1252').decode(bytes)
  }
}

/** The file's text, or why it cannot be imported (empty, too large, a workbook or not text at all). */
export function decodeCsvFile(bytes: Uint8Array): { text: string } | { problem: string } {
  const sizeProblem = fileSizeProblem(bytes.length)
  if (sizeProblem) return { problem: sizeProblem }
  // .xlsx is a zip file; .xls an OLE2 compound file.
  if (startsWith(bytes, [0x50, 0x4b, 0x03, 0x04]) || startsWith(bytes, [0xd0, 0xcf, 0x11, 0xe0]))
    return { problem: excelFile() }
  const text = decode(bytes)
  // Control characters other than tab and line breaks only appear in binary files (images, PDFs, archives).
  // biome-ignore lint/suspicious/noControlCharactersInRegex: that is what it looks for
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text.slice(0, 8192))) return { problem: notCsv() }
  return { text }
}

/** Count separators outside quoted fields in the first five nonblank records. */
function separatorOf(text: string): string {
  const counts: Record<string, number> = { ',': 0, ';': 0, '\t': 0 }
  let quoted = false
  let fieldStart = true
  let recordStart = 0
  let recordTabs = 0
  let records = 0
  for (let i = 0; i <= text.length && records < 5; i++) {
    const ch = text[i] ?? '\n'
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') i++
      else if (ch === '"') quoted = false
    } else if (ch === '\r' || ch === '\n') {
      if (text.slice(recordStart, i).trim()) {
        counts['\t']! += recordTabs
        records++
      }
      recordTabs = 0
      recordStart = i + 1
      fieldStart = true
    } else if (ch in counts) {
      if (ch === '\t') recordTabs++
      else counts[ch]!++
      fieldStart = true
    } else {
      quoted = fieldStart && ch === '"'
      fieldStart = false
    }
  }
  return ['\t', ';'].reduce((best, sep) => (counts[sep]! > counts[best]! ? sep : best), ',')
}

/**
 * RFC 4180: quotes doubled inside quoted fields, CRLF, LF or CR. Blank lines stay in as rows of one
 * empty cell, so a row's index + 1 is its row number in a spreadsheet.
 */
export function parseCsv(text: string): string[][] {
  const body = text.replace(/^﻿/, '')
  const sep = separatorOf(body)
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < body.length; i++) {
    const ch = body[i]!
    if (quoted) {
      if (ch === '"' && body[i + 1] === '"') {
        cell += '"'
        i++
      } else if (ch === '"') quoted = false
      else cell += ch
    } else if (ch === '"' && cell === '') quoted = true
    else if (ch === sep) {
      row.push(cell)
      cell = ''
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && body[i + 1] === '\n') i++
      row.push(cell)
      rows.push(row)
      row = []
      cell = ''
    } else cell += ch
  }
  if (cell !== '' || row.length) {
    row.push(cell)
    rows.push(row)
  }
  return rows
}

const hasText = (cells: string[]) => cells.some(c => c.trim() !== '')

export type CsvTable = {
  header: string[]
  data: string[][] /** Spreadsheet row number of data[0]. */
  firstRow: number
}

/** The header is the first row that names a phone column (some exports put a title line above it), else the first row. */
export function tableOf(rows: string[][]): CsvTable | { problem: string } {
  const candidates = rows
    .map((cells, index) => ({ cells, index }))
    .filter(r => hasText(r.cells))
    .slice(0, 10)
  if (!candidates.length) return { problem: i18n().t('contacts.import.empty') }
  const header = candidates.find(r => guessColumns(r.cells).includes('phone')) ?? candidates[0]!
  const data = rows.slice(header.index + 1)
  if (!data.some(hasText))
    return { problem: i18n().t('contacts.import.noRows') }
  return { header: header.cells.map(h => h.trim()), data, firstRow: header.index + 2 }
}

const HEADER_WORDS: Record<ImportField, RegExp> = {
  phone: /phone|\btel|mobil|handy|cell|festnetz|^(number|nummer|nr\.?)$/i,
  email: /e-?mail|^mail$/i,
  address: /address|street|adresse|stra(ß|ss)e|anschrift|city|\bort\b|wohnort|stadt|zip|postal|plz|postleitzahl/i,
  company: /company|business|organi[sz]ation|firm|unternehmen/i,
  note: /note|comment|notiz|bemerkung|kommentar/i,
  name: /name/i,
}
/** Checked in this order: "Phone number" is a phone, "Email name" an email, "Business address" an address. */
const GUESS_ORDER = ['phone', 'email', 'address', 'company', 'note', 'name'] as const
const NOT_A_FIELD = /fax|phonetic|yomi|prefix|suffix|nick|file as|user ?name/i
/** First, middle and last name columns are joined; a full-name column is used alone. */
const NAME_PART = /first|given|vor|middle|additional|last|family|sur|nach/i

/** Which field each column is, from its header. Phone and address may be several columns, name too when it is split in parts. */
export function guessColumns(header: string[]): ColumnMap {
  const taken = new Set<ImportField>()
  const columns: ColumnMap = header.map(title => {
    // A column's kind comes from its header alone: a second email column ("E-mail 2 Address") is skipped, not an address.
    const field = NOT_A_FIELD.test(title) ? undefined : GUESS_ORDER.find(f => HEADER_WORDS[f].test(title))
    if (!field || taken.has(field)) return 'skip'
    if (!MULTI_COLUMN_FIELDS.includes(field)) taken.add(field)
    return field
  })
  const nameColumns = columns.flatMap((f, i) => (f === 'name' ? [i] : []))
  const fullName = nameColumns.find(i => !NAME_PART.test(header[i]!))
  if (fullName === undefined) return columns
  return columns.map((f, i) => (f === 'name' && i !== fullName ? 'skip' : f))
}

export type ImportPlan = {
  /** What contact.import gets: one row per number, later rows of the same number merged into the first. */
  rows: ImportRow[]
  /** Rows that become new contacts, and rows that match an existing one (filling its empty fields). */
  added: number
  matched: number
  /**
   * Rows without a number that can be read: their spreadsheet row number, what the phone columns said and why (no
   * number at all, or the first one is too short, too long or not a number of the workspace country).
   */
  unreadable: { row: number; text: string; problem: UnreadablePhone }[]
  /** Rows whose number already came earlier in the file. */
  repeated: number
  /** Rows whose number belongs to a contact someone deleted; contact.import leaves those out. */
  deleted: number
  /** Rows with a value longer than a contact keeps; it is cut to fit. */
  shortened: number
}

const emailKey = (email: string | null | undefined) => email?.trim().toLowerCase() || null

const EXTENSION = /\s*(?:;?ext=|ext\.?|extension|x|#|durchwahl|dw\.?)\s*(\d{1,6})\s*$/i

/** "503-555-0142 ext. 12" → the number and "12". */
export function splitExtension(text: string): { number: string; extension: string | null } {
  const m = EXTENSION.exec(text)
  return m ? { number: text.slice(0, m.index), extension: m[1]! } : { number: text, extension: null }
}

/** Why a row's number cannot be imported: there is none, or what is wrong with the first one (phoneFromDigits). */
export type UnreadablePhone = 'missing' | NationalPhoneProblem

/**
 * One number in E.164, read the way the workspace country (`country`, ISO alpha-2) writes numbers: a national number
 * of that country ("(503) 555-0142" in the US, "020 7946 0958" in the UK), or any number with + or 00 and its country
 * code. Only a whole, valid number counts, so a national number of another country never becomes a made-up +1 one.
 */
function onePhone(text: string, country: string): { ok: true; e164: string } | { ok: false; problem: NationalPhoneProblem } {
  const compact = splitExtension(text)
    .number.replace(/\(0\)/g, '')
    .replace(/[^\d+]/g, '')
  if (!compact.replace(/\D/g, '')) return { ok: false, problem: 'too_short' }
  return phoneFromDigits(compact, country)
}

const numbersIn = (text: string, country: string) =>
  text
    .split(/\s*(?:\/|,|;|\bor\b|\boder\b)\s*/i)
    .filter(part => /\d/.test(part))
    .map(part => onePhone(part, country))

/** Every number in a cell ("503-555-0142 / 503-555-0199" has two), in E.164, for a workspace in `country` (US). */
export function importPhones(text: string, country = 'US'): string[] {
  return numbersIn(text, country).flatMap(p => (p.ok ? [p.e164] : []))
}

/** The first number in a cell, in E.164, or null. */
export const importPhone = (text: string, country = 'US'): string | null => importPhones(text, country)[0] ?? null

/** One row of the file as contact fields: the first readable number; other numbers and an extension go in the note. */
function rowOf(cells: string[], columns: ColumnMap, country: string) {
  const fields: Partial<Record<TextField, string>> = {}
  const phoneCells: string[] = []
  columns.forEach((field, col) => {
    const text = cells[col]?.trim()
    if (field === 'skip' || !text) return
    if (field === 'phone') return void phoneCells.push(text)
    const join = JOIN[field]
    if (!fields[field]) fields[field] = text
    else if (join) fields[field] += join + text
  })
  const read = phoneCells.flatMap(cell => numbersIn(cell, country))
  const numbers = [...new Set(read.flatMap(p => (p.ok ? [p.e164] : [])))]
  const problem: UnreadablePhone = read.find(p => !p.ok)?.problem ?? 'missing'
  const extension = phoneCells.map(t => splitExtension(t).extension).find(Boolean)
  const extra = [
    extension && i18n().t('contacts.import.note.extension', { extension }),
    ...numbers.slice(1).map(n => i18n().t('contacts.import.note.otherNumber', { number: formatNumber(n) })),
  ].filter(Boolean)
  if (numbers[0] && extra.length) fields.note = [fields.note, ...extra].filter(Boolean).join('\n')
  let shortened = false
  for (const field of Object.keys(fields) as TextField[]) {
    if (fields[field]!.length <= CONTACT_IMPORT_LIMITS[field]) continue
    fields[field] = fields[field]!.slice(0, CONTACT_IMPORT_LIMITS[field]).trim()
    shortened = true
  }
  return { fields, phone: numbers[0] ?? null, phoneText: phoneCells.join(' / '), problem, shortened }
}

/**
 * The rows of the file (without the header) as contacts to import, checked against the existing ones
 * (deleted ones included, as contact.import skips their numbers). `firstRow` is the spreadsheet row number of data[0];
 * `country` the workspace country (resolveWorkspaceCountry), which national numbers are read as.
 */
export function planImport(
  data: string[][],
  columns: ColumnMap,
  existing: Iterable<Contact>,
  firstRow = 2,
  country = 'US',
): ImportPlan {
  const phones = new Map<string, 'live' | 'deleted'>()
  const emails = new Set<string>()
  for (const c of existing) {
    // A merged contact's number fills the contact it went into.
    phones.set(c.phone, c.deleted_at && !c.merged_into ? 'deleted' : 'live')
    if (!c.deleted_at && emailKey(c.email)) emails.add(emailKey(c.email)!)
  }
  const byPhone = new Map<string, ImportRow>()
  const plan: ImportPlan = { rows: [], added: 0, matched: 0, unreadable: [], repeated: 0, deleted: 0, shortened: 0 }
  data.forEach((cells, i) => {
    if (!hasText(cells)) return
    const { fields, phone, phoneText, problem, shortened } = rowOf(cells, columns, country)
    if (!phone) return void plan.unreadable.push({ row: firstRow + i, text: phoneText, problem })
    if (phones.get(phone) === 'deleted') return void plan.deleted++
    if (shortened) plan.shortened++
    const earlier = byPhone.get(phone)
    if (earlier) {
      plan.repeated++
      for (const f of IMPORT_FIELDS) if (f !== 'phone' && !earlier[f] && fields[f]) earlier[f] = fields[f]
      return
    }
    const entry: ImportRow = { ...fields, phone }
    byPhone.set(phone, entry)
    plan.rows.push(entry)
    if (phones.has(phone) || (emailKey(entry.email) && emails.has(emailKey(entry.email)!))) plan.matched++
    else plan.added++
  })
  return plan
}

/** "the US", "the United Kingdom" in English; the country's name in the active language otherwise. */
function countryInSentence(country: string): string {
  if (intlLocale() === 'en') return country === 'US' ? 'the US' : nameInSentence(country)
  try {
    return new Intl.DisplayNames(intlLocale(), { type: 'region' }).of(country) ?? country
  } catch {
    return country
  }
}

/** What the preview says the import will do, in one line; `country`: the workspace country national numbers are read in. */
export function planSummary(plan: ImportPlan, country = 'US'): string {
  const { t } = i18n()
  const more = plan.unreadable.length - 3
  const rows = plan.unreadable.slice(0, 3).map(u => {
    const text = u.text.length > 30 ? `${u.text.slice(0, 30)}…` : u.text
    const problem = t('contacts.import.unreadable', { problem: u.problem })
    return text
      ? t('contacts.import.rowWithText', { row: u.row, text, problem })
      : t('contacts.import.row', { row: u.row, problem })
  })
  const unreadable = more > 0 ? t('contacts.import.andMore', { rows: rows.join(', '), count: more }) : rows.join(', ')
  return [
    t('contacts.import.planAdded', { count: plan.added }),
    t('contacts.import.planMatched', { count: plan.matched }),
    plan.repeated && t('contacts.import.planRepeated', { count: plan.repeated }),
    plan.deleted && t('contacts.import.planDeleted', { count: plan.deleted }),
    plan.shortened && t('contacts.import.planShortened', { count: plan.shortened }),
    plan.unreadable.length &&
      t('contacts.import.planUnreadable', {
        count: plan.unreadable.length,
        rows: unreadable,
        country: countryInSentence(country),
      }),
  ]
    .filter(Boolean)
    .join(' · ')
}
