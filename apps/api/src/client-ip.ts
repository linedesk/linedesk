// Who is asking, for rate limits: the address of the connection, or, when that is a proxy listed
// in TRUSTED_PROXIES (addresses or IPv4 and IPv6 ranges: Caddy, the Vite dev proxy), the last address before our proxies in
// X-Forwarded-For. Headers from anyone else are ignored, so a client cannot pick its own bucket.
import { getConnInfo } from '@hono/node-server/conninfo'
import type { Context } from 'hono'
import { ipv6Groups } from './ip-address.ts'

/** The header the API sets for Better Auth; any value a client sends in it is replaced. */
export const CLIENT_IP_HEADER = 'x-linedesk-client-ip'

const plain = (ip: string) => ip.trim().replace(/^::ffff:/, '')

export const trustedProxies = (env: Record<string, string | undefined> = process.env) =>
  (env.TRUSTED_PROXIES ?? '').split(',').map(plain).filter(Boolean)

const ipv4 = (ip: string) => {
  const parts = ip.split('.').map(Number)
  return parts.length === 4 && parts.every(n => Number.isInteger(n) && n >= 0 && n <= 255)
    ? parts.reduce((a, n) => a * 256 + n, 0)
    : null
}

/** The first `size` bits of two IPv6 addresses are equal. */
function sameIpv6Network(ip: string, base: string, size: number): boolean {
  const [a, b] = [ipv6Groups(ip), ipv6Groups(base)]
  if (!a || !b || size > 128) return false
  for (let bit = 0; bit < size; bit += 16) {
    const keep = Math.min(16, size - bit)
    const mask = (0xffff << (16 - keep)) & 0xffff
    if ((a[bit / 16]! & mask) !== (b[bit / 16]! & mask)) return false
  }
  return true
}

/** An exact address, or a range like `172.16.0.0/12` or `fd00::/8`. */
function matches(ip: string, entry: string): boolean {
  const parts = entry.split('/')
  if (parts.length > 2) return false
  const [base, bits] = parts
  if (bits === undefined) return ip === base
  const size = Number(bits)
  if (!/^\d+$/.test(bits) || !Number.isInteger(size) || size < 0) return false
  if (base!.includes(':')) return sameIpv6Network(ip, base!, size)
  const [a, b] = [ipv4(ip), ipv4(base!)]
  if (a === null || b === null || size > 32) return false
  const block = 2 ** (32 - size)
  return Math.floor(a / block) === Math.floor(b / block)
}

const isTrusted = (ip: string, trusted: string[]) => trusted.some(entry => matches(ip, entry))

/** `socket` is the connection's address; `forwardedFor` the X-Forwarded-For header, if any. */
export function resolveClientIp(
  socket: string | undefined,
  forwardedFor: string | undefined,
  trusted: string[],
): string | null {
  if (!socket) return null
  const direct = plain(socket)
  if (!isTrusted(direct, trusted)) return direct
  const chain = (forwardedFor ?? '').split(',').map(plain).filter(Boolean)
  for (let i = chain.length - 1; i >= 0; i--) if (!isTrusted(chain[i]!, trusted)) return chain[i]!
  return direct
}

function socketAddress(c: Context): string | undefined {
  try {
    return getConnInfo(c).remote.address
  } catch {
    return undefined // not running in the Node server (a test without a socket)
  }
}

/**
 * The bucket a per-address limit counts in: an IPv4 address, or an IPv6 address's /64 network
 * (one customer usually holds a whole /64, so single addresses would let them rotate past a limit).
 */
export function addressBucket(ip: string | null): string {
  if (!ip) return 'unknown'
  const groups = ipv6Groups(ip)
  return groups
    ? `${groups
        .slice(0, 4)
        .map(g => g.toString(16))
        .join(':')}::/64`
    : ip
}

/** The address the request comes from (see the top of this file), or null without a socket. */
export const clientIpOf = (c: Context) =>
  resolveClientIp(socketAddress(c), c.req.header('x-forwarded-for'), trustedProxies())

/** The headers Better Auth sees: our client IP header, never the client's own. */
export function clientIpHeaders(c: Context): Headers {
  const headers = new Headers(c.req.raw.headers)
  headers.delete(CLIENT_IP_HEADER)
  const ip = clientIpOf(c)
  if (ip) headers.set(CLIENT_IP_HEADER, ip)
  return headers
}

/** The request Better Auth sees: our client IP header, never the client's own. */
export function withClientIp(c: Context): Request {
  return new Request(c.req.raw, { headers: clientIpHeaders(c) })
}
