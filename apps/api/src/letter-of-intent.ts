// The letter of intent some carriers want for a number (Telnyx: "Recently Signed Letter of Intent (LOI) Within 1
// Month"; docs/numbers-kyc.md): the business's legal name and address, the numbers it orders, the date and its
// intent to obtain them, signed by a person of the business. It names the numbers and is valid for one month, so the
// app makes a fresh one for every order (numberRequest.letterOfIntent shows it, numberRequest.create signs it) and
// never reuses one. The words come from packages/i18n/locales/en/server.json (`letterOfIntent.*`), always in English:
// the carrier's review reads English. The text is legal-facing: a change needs a maintainer's OK on the exact words.
import type { LetterSignature, RegulatoryDraft } from '@linedesk/actions'
import { SOURCE } from '@linedesk/i18n'
import { getT } from '@linedesk/i18n/server'
import { PDFDocument, type PDFFont, StandardFonts } from 'pdf-lib'

export type LetterInput = {
  profile: RegulatoryDraft
  /** ISO 3166 alpha-2 of the numbers. */
  country: string
  numbers: readonly string[]
  /** When it is made (ISO time): the letter's date. */
  at: string
  /** Null: the preview shown before signing. */
  signature: LetterSignature | null
}

/** Thrown when the drawn signature is not a PNG that can be embedded. */
export class LetterSignatureError extends Error {}

const A4 = { width: 595.28, height: 841.89 }
const MARGIN = 64
const SIZE = 11
const LEADING = 16

/** The standard PDF font has only Western European letters: others show as "?" (the carrier reads the PDF as text). */
function printable(font: PDFFont, text: string): string {
  return [...text]
    .map(ch => {
      try {
        font.encodeText(ch)
        return ch
      } catch {
        return '?'
      }
    })
    .join('')
}

function wrap(font: PDFFont, text: string, width: number): string[] {
  const lines: string[] = []
  let line = ''
  for (const word of text.split(/\s+/)) {
    const next = line ? `${line} ${word}` : word
    if (font.widthOfTextAtSize(next, SIZE) > width && line) {
      lines.push(line)
      line = word
    } else line = next
  }
  if (line) lines.push(line)
  return lines
}

/** The letter as a PDF. */
export async function letterOfIntentPdf(input: LetterInput): Promise<Uint8Array> {
  const { t, format } = getT(SOURCE)
  const p = input.profile
  const company = p.legal_name ?? ''
  const a = p.address ?? {}
  const address = [a.street, a.extended, [a.postal_code, a.city].filter(Boolean).join(' '), a.region, a.country]
    .filter(Boolean)
    .map(x => (x === a.country ? format.region(a.country!) : x))
    .join(', ')
  const date = format.date(new Date(input.at), { dateStyle: 'long', timeZone: 'UTC' })
  const count = input.numbers.length
  const country = format.region(input.country)

  const pdf = await PDFDocument.create()
  pdf.setTitle(t('server.letterOfIntent.title'))
  pdf.setCreationDate(new Date(input.at))
  const page = pdf.addPage([A4.width, A4.height])
  const font = await pdf.embedFont(StandardFonts.Helvetica)
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold)
  const width = A4.width - 2 * MARGIN
  let y = A4.height - MARGIN
  const write = (text: string, options: { font?: PDFFont; size?: number; gap?: number } = {}) => {
    const f = options.font ?? font
    for (const line of wrap(f, printable(f, text), width)) {
      page.drawText(line, { x: MARGIN, y, size: options.size ?? SIZE, font: f })
      y -= LEADING
    }
    y -= options.gap ?? 8
  }

  write(t('server.letterOfIntent.title'), { font: bold, size: 16, gap: 16 })
  write(t('server.letterOfIntent.date', { date }))
  write(t('server.letterOfIntent.to'), { gap: 16 })
  write(t('server.letterOfIntent.intent', { company, address, count, country }))
  for (const number of input.numbers) write(`    ${number}`, { font: bold, gap: 0 })
  y -= 12
  write(t('server.letterOfIntent.use', { company, country, count }))
  write(t('server.letterOfIntent.valid', { count }), { gap: 32 })

  write(t('server.letterOfIntent.signedFor', { company }), { font: bold })
  const s = input.signature
  if (!s) write(t('server.letterOfIntent.unsigned'))
  else {
    if (s.drawn) {
      let image: Awaited<ReturnType<PDFDocument['embedPng']>>
      const bytes = Buffer.from(s.drawn, 'base64')
      // pdf-lib unpacks the whole picture: a tiny PNG can claim 20000×20000 pixels (gigabytes). Only a signature's size.
      if (!signatureSizeOk(bytes)) throw new LetterSignatureError('too large')
      try {
        image = await pdf.embedPng(bytes)
      } catch {
        throw new LetterSignatureError('not a PNG')
      }
      const scaled = image.scaleToFit(220, 70)
      page.drawImage(image, { x: MARGIN, y: y - scaled.height + LEADING, ...scaled })
      y -= scaled.height + 4
    } else write(s.signerName, { font: await pdf.embedFont(StandardFonts.HelveticaOblique), size: 18 })
    write(t('server.letterOfIntent.name', { name: s.signerName }), { gap: 0 })
    if (s.signerTitle) write(t('server.letterOfIntent.role', { title: s.signerTitle }), { gap: 0 })
    write(t('server.letterOfIntent.signedAt', { date }))
  }
  return pdf.save({ useObjectStreams: false })
}

/** Largest drawn signature, in pixels: a signature pad's size with room for a high-density screen. */
export const SIGNATURE_MAX_WIDTH = 2000
export const SIGNATURE_MAX_HEIGHT = 800

/**
 * Whether a drawn signature is a PNG of a signature's size, read from its header (IHDR: width and height at bytes
 * 16 to 23) before anything unpacks it.
 */
export function signatureSizeOk(png: Uint8Array): boolean {
  const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
  if (png.length < 24 || signature.some((b, i) => png[i] !== b)) return false
  if (String.fromCharCode(png[12]!, png[13]!, png[14]!, png[15]!) !== 'IHDR') return false
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength)
  const width = view.getUint32(16)
  const height = view.getUint32(20)
  return width > 0 && height > 0 && width <= SIGNATURE_MAX_WIDTH && height <= SIGNATURE_MAX_HEIGHT
}
