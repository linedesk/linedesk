import { deflateSync } from 'node:zlib'
import { expect, test } from 'vitest'
import { signatureSizeOk } from '../src/letter-of-intent.ts'

/** A PNG header claiming `width`×`height` pixels (the IHDR chunk is all signatureSizeOk reads). */
function png(width: number, height: number): Uint8Array {
  const out = Buffer.alloc(33)
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(out, 0)
  out.writeUInt32BE(13, 8)
  out.write('IHDR', 12, 'latin1')
  out.writeUInt32BE(width, 16)
  out.writeUInt32BE(height, 20)
  out[24] = 8
  out[25] = 6
  return Buffer.concat([out, deflateSync(Buffer.alloc(0))])
}

test('a drawn signature of a signature pad size is taken', () => {
  expect(signatureSizeOk(png(600, 200))).toBe(true)
  expect(signatureSizeOk(png(2000, 800))).toBe(true)
})

test('a small PNG that claims a huge picture is refused before anything unpacks it (security review of #2160)', () => {
  expect(signatureSizeOk(png(20000, 20000))).toBe(false)
  expect(signatureSizeOk(png(6000, 100))).toBe(false)
  expect(signatureSizeOk(png(0, 100))).toBe(false)
})

test('anything that is no PNG is refused', () => {
  expect(signatureSizeOk(Buffer.from('not a png at all, just some text'))).toBe(false)
  expect(signatureSizeOk(new Uint8Array(4))).toBe(false)
})
