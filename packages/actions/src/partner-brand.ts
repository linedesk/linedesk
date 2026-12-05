// A white-label partner's brand (docs/white-label.md, slice S4): the product name, logo, color, support email and terms
// and privacy links its clients see instead of the install's. In the app at once (a client workspace shows it); in
// emails only once the partner is approved and its bill has a paid invoice, so a trial cannot borrow a bank's name to
// send sign-in codes and invitations from this install.
import { z } from 'zod'
import { brandingInput } from './branding.ts'
import { defineAction } from './define.ts'

const partnerId = z.string().min(1).max(64)
const email = z.string().trim().toLowerCase().pipe(z.email().max(254))
// i18n-ignore: the API's validation message for API clients; the web app checks first (team.partner.brand.urlInvalid)
const URL_TOO_LONG = 'At most 500 characters.'
// i18n-ignore: the API's validation message for API clients; the web app checks first (team.partner.brand.urlInvalid)
const URL_NOT_HTTPS = 'Use a full https:// link.'
/** A link shown to clients: https only, nothing a browser would run. */
const httpsUrl = z
  .string()
  .trim()
  .max(500, URL_TOO_LONG)
  .refine(value => {
    // No spaces or control characters: the URL parser drops tabs and line breaks, so they would be stored as typed.
    if (/[\s\p{Cc}]/u.test(value)) return false
    try {
      const url = new URL(value)
      return url.protocol === 'https:' && !!url.hostname && !url.username && !url.password
    } catch {
      return false
    }
  }, URL_NOT_HTTPS)

export const partnerBrandInput = z.object({
  partnerId,
  name: brandingInput.shape.name,
  color: brandingInput.shape.color,
  /** A PNG as a data URL; null removes the logo; left out keeps the current one. */
  logo: brandingInput.shape.logo,
  supportEmail: email.nullable(),
  termsUrl: httpsUrl.nullable(),
  privacyUrl: httpsUrl.nullable(),
})
export type PartnerBrandInput = z.infer<typeof partnerBrandInput>

/** The partner's saved brand, as `partnerBrand.get` and `partnerBrand.set` return it. */
export type PartnerBrand = {
  name: string
  color: string | null
  /** /v1/branding/partners/<id>/logo.png?v=<version>, or null without a logo. */
  logoUrl: string | null
  supportEmail: string | null
  termsUrl: string | null
  privacyUrl: string | null
}

/**
 * Where the brand stands with the instance admins (security review of #1111, M-2): `none` (never approved: clients and
 * emails get the install's), `pending` (the draft differs from the approved version: clients and emails keep the
 * approved one until an admin approves the change), `approved` (the draft is the approved version).
 */
export type PartnerBrandReviewState = 'none' | 'pending' | 'approved'

/**
 * `partnerBrand.get`: the partner's draft brand (null: none yet, clients see the install's), the version an instance
 * admin approved (what clients and emails get), and whether emails carry it. Emails carry the approved version once the
 * partner is `approved` and its bill has a paid subscription invoice and runs (`paid`; true where the install has no
 * billing). `canEdit`: the caller is the partner's owner and the partner is not suspended.
 */
export type PartnerBrandData = {
  brand: PartnerBrand | null
  /** `checking`: the automatic check of a change still runs; the page asks again until it ends. */
  review: {
    state: PartnerBrandReviewState
    approved: PartnerBrand | null
    approvedAt: string | null
    checking: boolean
  }
  emails: { active: boolean; approved: boolean; paid: boolean }
  canEdit: boolean
}

/**
 * The language model's check of the brand's current revision: `checking` (it still runs), `approved` (it
 * approved this version, no person did), `flagged` (serious concerns: waits for an instance admin), `failed` (no model,
 * or the check failed: waits for an instance admin), `held` (the partner is not approved yet: checked once it is). Null for a version an instance admin approved.
 */
export type PartnerBrandAiReview = {
  state: 'checking' | 'approved' | 'flagged' | 'failed' | 'held'
  /** The model's concerns, in English, for the admin; [] unless `flagged`. */
  concerns: string[]
}

/** One partner's brand as Server admin › Partners › Brands reviews it (`partnerBrand.reviews`). */
export type PartnerBrandReview = {
  partnerId: string
  partner: string
  partnerStatus: string
  state: PartnerBrandReviewState
  /** Approve names it, so an admin approves the version they saw, never a later one. */
  revision: number
  /** The hash of the reviewed content (name, logo, support email, links); approve names it too. */
  contentHash: string
  draft: PartnerBrand
  approved: PartnerBrand | null
  updatedAt: string
  approvedAt: string | null
  aiReview: PartnerBrandAiReview | null
}
export type PartnerBrandReviewList = { brands: PartnerBrandReview[] }

/** Why an instance admin's brand review was refused, as the rejection's `code` (`admin.partners.brands.error.<code>`). */
export const PARTNER_BRAND_REVIEW_CODES = ['brand_changed', 'no_brand'] as const
export type PartnerBrandReviewCode = (typeof PARTNER_BRAND_REVIEW_CODES)[number]

export const partnerBrandGet = defineAction({
  name: 'partnerBrand.get',
  // i18n-ignore: API and MCP docs for agents and developers, not shown in the app
  description:
    "The partner's brand (product name, logo, color, support email, terms and privacy links) and whether workspace emails carry it yet (the partner approved and a paid invoice). Anyone on the partner's team.",
  input: z.object({ partnerId }),
  permission: 'partner',
  readOnly: true,
})

export const partnerBrandSet = defineAction({
  name: 'partnerBrand.set',
  // i18n-ignore: API and MCP docs for agents and developers, not shown in the app
  description:
    "Set the partner's brand that its client workspaces show instead of the install's: product name, logo (a PNG data URL, null removes it, left out keeps it), color, support email (Reply-To of workspace emails), terms and privacy links (https). The partner's owner only.",
  input: partnerBrandInput,
  permission: 'partner',
  // Not a secret, but up to half a megabyte: the command log notes that a logo was sent, not the image.
  sensitive: ['logo'],
})

/** Why an admin approved or reset a brand, kept in the audit log with the action: optional (Janik, 2026-12-04). */
const reason = z.string().trim().max(500).optional()

export const partnerBrandReviews = defineAction({
  name: 'partnerBrand.reviews',
  // i18n-ignore: API and MCP docs for agents and developers, not shown in the app
  description:
    "Every partner's brand: its draft, the version approved for clients and emails, and whether a change waits for review. Instance admins only.",
  input: z.object({}),
  permission: 'instance:admin',
  readOnly: true,
})

export const partnerBrandApprove = defineAction({
  name: 'partnerBrand.approve',
  // i18n-ignore: API and MCP docs for agents and developers, not shown in the app
  description:
    "Approve a partner's brand: its clients and their emails get this revision (name, logo, support email, links) from now on. Names the `revision` and `contentHash` from partnerBrand.reviews; refused when the draft is not exactly that version any more (brand_changed). Instance admins only, optionally with a reason for the audit log.",
  input: z.object({
    partnerId,
    revision: z.number().int().min(1),
    contentHash: z.string().regex(/^[0-9a-f]{64}$/),
    reason,
  }),
  permission: 'instance:admin',
})

export const partnerBrandReset = defineAction({
  name: 'partnerBrand.reset',
  // i18n-ignore: API and MCP docs for agents and developers, not shown in the app
  description:
    "Remove a partner's brand, draft and approved version: its clients and their emails get the install's brand again at once. The partner may set a new one, which is checked again. Instance admins only, optionally with a reason for the audit log.",
  input: z.object({ partnerId, reason }),
  permission: 'instance:admin',
})
