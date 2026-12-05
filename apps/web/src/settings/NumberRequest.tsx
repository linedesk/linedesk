// A local number where the carrier checks the business first (country-coverage.ts tier `documents`; the
// numberRequest.* actions, apps/api/src/number-requests.ts). One form, built from the carrier's requirements: only the
// parts the country asks for, prefilled from what the workspace already knows (numberRequest.getProfile `suggested`).
// Sent once; the carrier's review usually takes 1 to 3 business days, the number then appears by itself. The list of
// requests and their state is NumberRequests (Settings › Phone numbers).
import {
  type AddressDetailsData,
  type AddressParts,
  type AddressSuggestion,
  type AddressSuggestionsData,
  type CoverageNumberType,
  formatPhoneIn,
  type LetterOfIntentData,
  missingRequirements,
  type NumberAreasData,
  type NumberRequestListData,
  type NumberRequestSummary,
  type NumberRequirementsData,
  nameInSentence,
  REGULATORY_DOCUMENT_MAX_BYTES,
  type RegulatoryDraft,
  type RegulatoryProfileData,
  type RequirementField,
  regulatoryDocumentTypes,
  requirementInput,
  documentRule,
  requirementLabel,
  requirementValueProblem,
} from '@linedesk/actions'
import { dollars } from '../onboarding/numberChoiceText.ts'
import { useT } from '@linedesk/i18n/react'
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { refreshQuery, useQuery } from '../cachedQuery.ts'
import { i18n } from '../i18n/index.tsx'
import { Checkbox, Select } from '../ui/controls.tsx'
import { Card, DateInput, FormField, Input, Textarea } from '../ui/form.tsx'
import { Button, Note } from '../ui/kit.tsx'
import { PhoneInput } from '../ui/PhoneInput.tsx'
import { callAction, readAction } from './settings-api.ts'
import { areaForCity, areaName, samePlace } from './numberRequestArea.ts'
import { SuggestInput } from './SuggestInput.tsx'

type Loaded = { form: NumberRequirementsData; profile: RegulatoryProfileData; list: NumberRequestListData }

const OPEN: readonly string[] = ['requested', 'submitted', 'pending_review', 'approved']

/** The carrier's file types as the file picker's `accept`. */
const ACCEPT = regulatoryDocumentTypes.join(',')

async function base64Of(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  let text = ''
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(text)
}

/**
 * The form for a local number in `country`. `onDone` once it is sent (the request then shows in NumberRequests);
 * `onCancel` goes back (to the number of another country, in Add number).
 */
export function NumberRequestForm({
  country,
  numberType,
  onDone,
  onCancel,
}: {
  country: string
  /** The number type to order (the phone step's number choice); default: the country's own type. */
  numberType?: CoverageNumberType
  onDone: () => void
  onCancel: () => void
}) {
  const t = useT()
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [loadProblem, setLoadProblem] = useState<string | null>(null)
  const [draft, setDraft] = useState<RegulatoryDraft>({})
  const [locality, setLocality] = useState('')
  const [signer, setSigner] = useState({ name: '', title: '', confirmed: false })
  const [letter, setLetter] = useState<LetterOfIntentData | null>(null)
  const [sending, setSending] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [tried, setTried] = useState(false)
  // Show the letter or Send was pressed without an area picked: the Area field says so.
  const [areaMissing, setAreaMissing] = useState(false)
  const [sent, setSent] = useState<'review' | 'ordered' | null>(null)

  const load = useCallback(async () => {
    try {
      const [form, profile, list] = await Promise.all([
        readAction<NumberRequirementsData>('numberRequest.requirements', {
          country,
          ...(numberType ? { numberType } : {}),
        }),
        readAction<RegulatoryProfileData>('numberRequest.getProfile'),
        readAction<NumberRequestListData>('numberRequest.list'),
      ])
      setLoaded({ form, profile, list })
      setDraft(current => (Object.keys(current).length ? current : profile.suggested))
      setSigner(s =>
        s.name
          ? s
          : {
              ...s,
              name: [profile.suggested.contact?.first_name, profile.suggested.contact?.last_name]
                .filter(Boolean)
                .join(' '),
            },
      )
    } catch (e) {
      setLoadProblem((e as Error).message)
    }
  }, [country, numberType])
  useEffect(() => {
    void load()
  }, [load])

  const form = loaded?.form
  const approved = !!loaded?.list.groups.some(
    g =>
      g.country === country &&
      g.numberType === form?.numberType &&
      g.status === 'approved' &&
      (!form?.byArea || g.locality === null || g.locality === locality),
  )
  const fields = form?.fields ?? []
  const loi = fields.some(f => 'loi' in f.source)
  const missing = useMemo(
    () => (form ? missingRequirements(form.fields, draft, loaded?.profile.documents ?? []) : []),
    [form, draft, loaded],
  )
  const countryName = nameInSentence(country, i18n())

  if (loadProblem)
    return (
      <Note tone="danger" action={<Button onClick={onCancel}>{t('settings.phone.request.back')}</Button>}>
        {loadProblem}
      </Note>
    )
  if (!loaded || !form) return <p className="help">{t('settings.phone.request.loading')}</p>

  if (sent)
    return (
      <div className="nr-sent">
        <Note tone="success" title={t('settings.phone.request.sentTitle', { country: countryName })}>
          {sent === 'ordered' ? t('settings.phone.request.sentOrdered') : t('settings.phone.request.sentReview')}
        </Note>
        <div className="nr-actions">
          <Button variant="primary" onClick={onDone}>
            {t('settings.phone.request.done')}
          </Button>
        </div>
      </div>
    )

  if (!form.available)
    return (
      <Note tone="neutral" action={<Button onClick={onCancel}>{t('settings.phone.request.back')}</Button>}>
        {t('settings.phone.request.unavailable', { country: countryName, why: form.unavailable ?? 'country' })}
      </Note>
    )

  const setContact = (key: 'first_name' | 'last_name' | 'email' | 'phone', value: string) =>
    setDraft(d => ({ ...d, contact: { ...d.contact, [key]: value } }))
  const setAddress = (key: 'street' | 'extended' | 'city' | 'postal_code' | 'region', value: string) =>
    setDraft(d => ({ ...d, address: { ...d.address, [key]: value, country: d.address?.country ?? country } }))
  const set = (key: 'legal_name' | 'registration_number' | 'tax_id' | 'website' | 'use_case', value: string) =>
    setDraft(d => ({ ...d, [key]: value }))
  const setValue = (id: string, value: string) => setDraft(d => ({ ...d, values: { ...d.values, [id]: value } }))
  // A picked address fills its parts; a floor or suite Google doesn't know stays as typed.
  const fillAddress = (parts: AddressParts) =>
    setDraft(d => ({
      ...d,
      address: {
        ...d.address,
        ...parts,
        region: parts.region ?? '',
        extended: parts.extended ?? d.address?.extended,
        country: parts.country ?? d.address?.country ?? country,
      },
    }))
  // Where the address is looked up: the number's country when the carrier wants the address there, else the business's.
  const addressCountry =
    form.addressScope === 'any' || form.addressScope === null ? (draft.address?.country ?? country) : country
  // A value of its own that won't pass the carrier's rules (its list, length or pattern): marked once Send was pressed.
  const valueProblem = (field: RequirementField) => requirementValueProblem(field, draft.values?.[field.id])
  const isMissing = (id: string) => tried && missing.includes(id)
  const needs = (field: string) => form.profile.includes(field as never)
  const contactField = fields.find(f => 'contact' in f.source)
  const addressField = fields.find(f => 'address' in f.source)
  const own = fields.filter(f => 'text' in f.source || 'document' in f.source)

  async function upload(field: RequirementField, file: File) {
    if (!(regulatoryDocumentTypes as readonly string[]).includes(file.type))
      return setProblem(t('settings.phone.request.fileType'))
    if (file.size > REGULATORY_DOCUMENT_MAX_BYTES) return setProblem(t('settings.phone.request.fileSize'))
    setProblem(null)
    try {
      await callAction('numberRequest.uploadDocument', {
        requirementId: field.id,
        filename: file.name,
        contentType: file.type,
        content: await base64Of(file),
      })
      const profile = await readAction<RegulatoryProfileData>('numberRequest.getProfile')
      setLoaded(l => (l ? { ...l, profile } : l))
    } catch (e) {
      setProblem((e as Error).message)
    }
  }

  async function showLetter() {
    setProblem(null)
    // The letter names a number of the area: without one, the field says so (as Send does).
    if (form?.byArea && !locality) return setAreaMissing(true)
    try {
      setLetter(
        await readAction<LetterOfIntentData>('numberRequest.letterOfIntent', {
          country,
          numberType: form?.numberType,
          ...(locality ? { locality } : {}),
        }),
      )
    } catch (e) {
      setProblem((e as Error).message)
    }
  }

  async function send() {
    setTried(true)
    if (!approved && (missing.length || own.some(f => 'text' in f.source && valueProblem(f))))
      return setProblem(t('settings.phone.request.missing'))
    if (form?.byArea && !locality) {
      setAreaMissing(true)
      return setProblem(t('settings.phone.request.pickArea'))
    }
    if (loi && (!letter || !signer.name.trim() || !signer.confirmed))
      return setProblem(t('settings.phone.request.signLetter'))
    setProblem(null)
    setSending(true)
    try {
      if (!approved) {
        const { values, ...rest } = draft
        await callAction('numberRequest.saveProfile', {
          ...rest,
          website: rest.website ?? '',
          address: { ...rest.address, country: rest.address?.country ?? country },
          values: values ?? {},
        })
      }
      await callAction('numberRequest.create', {
        country,
        numberType: form?.numberType,
        ...(locality ? { locality } : {}),
        ...(loi && letter
          ? {
              e164: letter.e164,
              letter: {
                signerName: signer.name.trim(),
                ...(signer.title.trim() ? { signerTitle: signer.title.trim() } : {}),
                confirmed: true,
              },
            }
          : {}),
      })
      setSent(approved ? 'ordered' : 'review')
      // The card under the numbers shows the new request at once (core rule 3).
      void refreshQuery(REQUESTS)
    } catch (e) {
      setProblem((e as Error).message)
    } finally {
      setSending(false)
    }
  }

  return (
    <form
      className="nr-form"
      onSubmit={e => {
        e.preventDefault()
        void send()
      }}
    >
      <div className="st-pn-t">
        <b>{t('settings.phone.request.titleType', { country: countryName, type: form.numberType })}</b>
        <span className="help">
          {approved
            ? t('settings.phone.request.introApproved', { country: countryName })
            : t('settings.phone.request.intro', { country: countryName })}
        </span>
      </div>
      {!form.inStock && <Note tone="info">{t('settings.phone.request.noStock', { country: countryName })}</Note>}

      {form.byArea && (
        <AreaPicker
          country={country}
          numberType={form.numberType}
          value={locality}
          city={draft.address?.city ?? ''}
          missing={areaMissing && !locality}
          onPick={area => {
            setLocality(area)
            if (area) setAreaMissing(false)
          }}
        />
      )}

      {!approved && (
        <>
          <Section title={t('settings.phone.request.business')}>
            <TextField
              id="nr-legal"
              label={t('settings.phone.request.legalName')}
              value={draft.legal_name}
              onChange={v => set('legal_name', v)}
              invalid={tried && !draft.legal_name?.trim()}
            />
            {needs('registration_number') && (
              <TextField
                id="nr-reg"
                label={t('settings.phone.request.registration')}
                value={draft.registration_number}
                onChange={v => set('registration_number', v)}
                invalid={fields.some(
                  f => 'profile' in f.source && f.source.profile === 'registration_number' && isMissing(f.id),
                )}
              />
            )}
            {needs('tax_id') && (
              <TextField
                id="nr-tax"
                label={t('settings.phone.request.taxId')}
                value={draft.tax_id}
                onChange={v => set('tax_id', v)}
                invalid={fields.some(f => 'profile' in f.source && f.source.profile === 'tax_id' && isMissing(f.id))}
              />
            )}
            {needs('website') && (
              <TextField
                id="nr-web"
                label={t('settings.phone.request.website')}
                value={draft.website}
                onChange={v => set('website', v)}
              />
            )}
            {needs('use_case') && (
              <FormField id="nr-use" label={t('settings.phone.request.useCase')}>
                <Textarea
                  id="nr-use"
                  rows={2}
                  value={draft.use_case ?? ''}
                  placeholder={t('settings.phone.request.useCasePlaceholder')}
                  onChange={e => set('use_case', e.target.value)}
                />
              </FormField>
            )}
          </Section>

          <Section title={t('settings.phone.request.address')} note={addressNote(form.addressScope, countryName)}>
            <FormField id="nr-street" label={t('settings.phone.request.street')} className="nr-field">
              <AddressStreetInput
                id="nr-street"
                value={draft.address?.street ?? ''}
                country={addressCountry}
                onText={v => setAddress('street', v)}
                onPick={fillAddress}
                invalid={!!addressField && isMissing(addressField.id) && !draft.address?.street?.trim()}
              />
            </FormField>
            <TextField
              id="nr-extended"
              label={t('settings.phone.request.extended')}
              value={draft.address?.extended}
              onChange={v => setAddress('extended', v)}
            />
            <div className="nr-row">
              <TextField
                id="nr-postal"
                label={t('settings.phone.request.postalCode')}
                value={draft.address?.postal_code}
                onChange={v => setAddress('postal_code', v)}
                invalid={!!addressField && isMissing(addressField.id) && !draft.address?.postal_code?.trim()}
              />
              <TextField
                id="nr-city"
                label={t('settings.phone.request.city')}
                value={draft.address?.city}
                onChange={v => setAddress('city', v)}
                invalid={!!addressField && isMissing(addressField.id) && !draft.address?.city?.trim()}
              />
            </div>
            {/* The state or region, where the address has one (from Google or the first step); the carrier takes it. */}
            {draft.address?.region !== undefined && draft.address.region !== '' && (
              <TextField
                id="nr-region"
                label={t('settings.phone.request.region')}
                value={draft.address.region}
                onChange={v => setAddress('region', v)}
              />
            )}
          </Section>

          <Section title={t('settings.phone.request.contact')}>
            <div className="nr-row">
              <TextField
                id="nr-first"
                label={t('settings.phone.request.firstName')}
                value={draft.contact?.first_name}
                onChange={v => setContact('first_name', v)}
                invalid={tried && !draft.contact?.first_name?.trim()}
              />
              <TextField
                id="nr-last"
                label={t('settings.phone.request.lastName')}
                value={draft.contact?.last_name}
                onChange={v => setContact('last_name', v)}
                invalid={tried && !draft.contact?.last_name?.trim()}
              />
            </div>
            <div className="nr-row">
              <TextField
                id="nr-email"
                label={t('settings.phone.request.email')}
                type="email"
                value={draft.contact?.email}
                onChange={v => setContact('email', v)}
                invalid={!!contactField && tried && !draft.contact?.email?.trim()}
              />
              {/* The app's phone field: written as people in the country write it, saved as E.164 for the carrier. */}
              <FormField id="nr-phone" label={t('settings.phone.request.phone')} className="nr-field">
                <PhoneInput
                  id="nr-phone"
                  value={draft.contact?.phone ?? ''}
                  onChange={v => setContact('phone', v)}
                  defaultCountry={country}
                  invalid={!!contactField && tried && !draft.contact?.phone?.trim()}
                />
              </FormField>
            </div>
          </Section>

          {own.length > 0 && (
            <Section title={t('settings.phone.request.carrierAsks', { country: countryName })}>
              {own.map(field =>
                'document' in field.source ? (
                  <DocumentField
                    key={field.id}
                    field={field}
                    country={country}
                    file={loaded.profile.documents.find(d => d.requirementId === field.id)?.filename ?? null}
                    invalid={isMissing(field.id)}
                    onFile={file => void upload(field, file)}
                  />
                ) : (
                  <RequirementValue
                    key={field.id}
                    field={field}
                    value={draft.values?.[field.id] ?? ''}
                    onChange={v => setValue(field.id, v)}
                    missing={isMissing(field.id)}
                    problem={tried ? valueProblem(field) : null}
                  />
                ),
              )}
            </Section>
          )}
        </>
      )}

      {loi && (
        <Section title={t('settings.phone.request.letter')} note={t('settings.phone.request.letterNote')}>
          {letter ? (
            <>
              <p className="help">
                {t('settings.phone.request.letterFor', { number: formatPhoneIn(letter.e164, country) })}{' '}
                <a href={`data:application/pdf;base64,${letter.pdf}`} download="letter-of-intent.pdf">
                  {t('settings.phone.request.letterOpen')}
                </a>
              </p>
              <div className="nr-row">
                <TextField
                  id="nr-signer"
                  label={t('settings.phone.request.signer')}
                  value={signer.name}
                  onChange={v => setSigner(s => ({ ...s, name: v }))}
                />
                <TextField
                  id="nr-signer-title"
                  label={t('settings.phone.request.signerTitle')}
                  value={signer.title}
                  onChange={v => setSigner(s => ({ ...s, title: v }))}
                />
              </div>
              <Checkbox checked={signer.confirmed} onChange={on => setSigner(s => ({ ...s, confirmed: on }))}>
                {t('settings.phone.request.signConfirm', { name: draft.legal_name || '' })}
              </Checkbox>
            </>
          ) : (
            <div>
              <Button size="sm" onClick={() => void showLetter()}>
                {t('settings.phone.request.letterShow')}
              </Button>
            </div>
          )}
        </Section>
      )}

      {problem && (
        <p className="k-field-msg" role="alert">
          {problem}
        </p>
      )}
      <p className="help nr-foot">
        {t('settings.phone.request.privacy')}
        {form.monthlyCents !== null &&
          ' ' +
            t('settings.phone.request.price', {
              amount: dollars(form.monthlyCents),
            })}
      </p>
      <div className="nr-actions">
        {/* Back at the start with its chevron, as on every onboarding step and in a dialog's footer. */}
        <Button variant="ghost" icon="left" className="nr-back" onClick={onCancel}>
          {t('settings.phone.request.back')}
        </Button>
        <Button variant="primary" type="submit" busy={sending}>
          {approved ? t('settings.phone.request.order') : t('settings.phone.request.send')}
        </Button>
      </div>
    </form>
  )
}

function addressNote(scope: NumberRequirementsData['addressScope'], country: string): string | undefined {
  if (scope === 'national') return i18n().t('settings.phone.request.addressNational', { country })
  if (scope === 'area') return i18n().t('settings.phone.request.addressArea')
  return undefined
}

function Section({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <fieldset className="nr-section">
      <legend>{title}</legend>
      {note && <p className="help">{note}</p>}
      {children}
    </fieldset>
  )
}

function TextField({
  id,
  label,
  description,
  value,
  onChange,
  invalid,
  placeholder,
  type = 'text',
}: {
  id: string
  label: string
  description?: string
  value: string | undefined
  onChange: (value: string) => void
  invalid?: boolean
  placeholder?: string
  type?: string
}) {
  return (
    <FormField id={id} label={label} description={description} className="nr-field">
      <Input
        id={id}
        type={type}
        value={value ?? ''}
        placeholder={placeholder}
        invalid={invalid}
        onChange={e => onChange(e.target.value)}
      />
    </FormField>
  )
}

/**
 * What counts for a document, in our own short words (documentRule, LIN-1017): "Utility bill (power, water, phone) ·
 * Bank statement · Lease or tax bill, issued in the last 3 months, with the business name and address". The carrier's
 * own explanation is never shown: long, English, and often about another country. Null when the requirement's name
 * says nothing we know; its label then stands alone.
 */
function useDocumentHint(field: RequirementField, country: string): string | null {
  const t = useT()
  const rule = documentRule(field.name, country)
  if (!rule) return null
  const kinds = rule.kinds.map(kind => t('settings.phone.request.doc.kind', { kind })).join(' · ')
  const shows = t('settings.phone.request.doc.shows', { shows: rule.shows })
  return rule.months
    ? t('settings.phone.request.doc.ruleRecent', {
        kinds,
        shows,
        recent: t('settings.phone.request.doc.recent', { months: rule.months }),
      })
    : t('settings.phone.request.doc.rule', { kinds, shows })
}

/**
 * A requirement of its own (`text` source) in the shape the carrier takes: its fixed list as a pick list, a day as a
 * date field, else a text field with its example as the placeholder and its longest length. A value its pattern or
 * length refuses is marked under the field once Send was pressed.
 */
function RequirementValue({
  field,
  value,
  onChange,
  missing,
  problem,
}: {
  field: RequirementField
  value: string
  onChange: (value: string) => void
  missing: boolean
  problem: ReturnType<typeof requirementValueProblem>
}) {
  const t = useT()
  const id = `nr-v-${field.id}`
  const { label, hint } = requirementLabel(field.name)
  const kind = requirementInput(field)
  const description = hint ?? (field.description && field.description.length <= 140 ? field.description : undefined)
  return (
    <FormField
      id={id}
      label={label}
      description={description}
      error={problem ? t('settings.phone.request.valueProblem', { problem }) : undefined}
      className="nr-field"
    >
      {kind === 'choice' ? (
        <Select
          id={id}
          label={label}
          value={value}
          options={(field.acceptance.values ?? []).map(v => ({ value: v, label: v }))}
          onChange={onChange}
        />
      ) : kind === 'date' ? (
        <DateInput id={id} value={value} onChange={onChange} invalid={missing || !!problem} />
      ) : (
        <Input
          id={id}
          value={value}
          placeholder={field.example}
          maxLength={field.acceptance.maxLength}
          invalid={missing || !!problem}
          onChange={e => onChange(e.target.value)}
        />
      )}
    </FormField>
  )
}

/** A new id per address typed: Google bills the keystrokes and the pick of one address as one session. */
const newSession = () => crypto.randomUUID().replaceAll('-', '')

/**
 * The street field with addresses from Google Places under it while typing (numberRequest.addressSuggestions, only in
 * `country`, in the UI language): a pick fills street, postal code, city and region. Never forced: what is typed is
 * kept as typed, and without business lookup on the server (or when Google fails) it is a plain text field.
 */
function AddressStreetInput({
  id,
  value,
  country,
  onText,
  onPick,
  invalid,
}: {
  id: string
  value: string
  country: string
  onText: (text: string) => void
  onPick: (parts: AddressParts) => void
  invalid: boolean
}) {
  const t = useT()
  const [typed, setTyped] = useState<string | null>(null)
  const [results, setResults] = useState<AddressSuggestion[]>([])
  // Off for the rest of the form once the server says it has no lookup.
  const [lookup, setLookup] = useState(true)
  const session = useRef(newSession())
  useEffect(() => {
    const query = typed?.trim() ?? ''
    if (!lookup || query.length < 3) return setResults([])
    let live = true
    const timer = setTimeout(() => {
      readAction<AddressSuggestionsData>('numberRequest.addressSuggestions', {
        query,
        country,
        session: session.current,
        language: i18n().locale,
      })
        .then(data => {
          if (!live) return
          if (!data.lookup) setLookup(false)
          setResults(data.results)
        })
        .catch(() => live && setResults([]))
    }, 250)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [typed, country, lookup])

  async function pick(placeId: string, main: string) {
    setResults([])
    setTyped(null)
    onText(main)
    try {
      const { address } = await readAction<AddressDetailsData>('numberRequest.addressDetails', {
        placeId,
        session: session.current,
        language: i18n().locale,
      })
      if (address) onPick(address)
    } catch {
      // The street stays as picked; the rest is typed.
    } finally {
      session.current = newSession()
    }
  }

  return (
    <SuggestInput
      id={id}
      value={value}
      autoComplete="street-address"
      invalid={invalid}
      listLabel={t('settings.phone.request.addressSuggestions')}
      suggestions={results.map(r => ({ key: r.placeId, label: r.main, detail: r.secondary }))}
      onText={text => {
        onText(text)
        setTyped(text)
      }}
      onPick={s => void pick(s.key, s.label)}
      footer={t('settings.phone.request.addressFromGoogle')}
    />
  )
}

function DocumentField({
  field,
  country,
  file,
  invalid,
  onFile,
}: {
  field: RequirementField
  /** The number's country: the document kinds that count there. */
  country: string
  file: string | null
  invalid: boolean
  onFile: (file: File) => void
}) {
  const t = useT()
  const id = `nr-doc-${field.id}`
  const { label, hint } = requirementLabel(field.name)
  const counts = useDocumentHint(field, country)
  return (
    <FormField id={id} label={label} description={counts ?? hint ?? undefined} className="nr-field">
      <div className={invalid ? 'nr-doc is-invalid' : 'nr-doc'}>
        <span className={file ? 'nr-doc-name' : 'nr-doc-name help'}>{file ?? t('settings.phone.request.noFile')}</span>
        <label className="k-btn k-btn-secondary k-btn-sm" htmlFor={id}>
          <span>{file ? t('settings.phone.request.replaceFile') : t('settings.phone.request.chooseFile')}</span>
        </label>
        <input
          id={id}
          type="file"
          accept={ACCEPT}
          hidden
          onChange={e => {
            const picked = e.target.files?.[0]
            if (picked) onFile(picked)
            e.target.value = ''
          }}
        />
      </div>
    </FormField>
  )
}

/**
 * The area of the number (a carrier that orders by area): picked from the carrier's places in the list under the field
 * (typing filters it). The business's own city picks its area when the carrier has it, when the form opens and again
 * whenever the city changes, until the owner picks or types an area (areaForCity); else the line under the field says
 * to pick one.
 */
function AreaPicker({
  country,
  numberType,
  value,
  city,
  missing,
  onPick,
}: {
  country: string
  numberType: string
  value: string
  /** The business's city (its address): picks its area when it is one of the carrier's areas. */
  city: string
  /** Show the letter or Send was pressed without an area. */
  missing: boolean
  onPick: (area: string) => void
}) {
  const t = useT()
  const [query, setQuery] = useState(value ? areaName(value) : city)
  const [areas, setAreas] = useState<string[]>([])
  // The query the areas shown are for.
  const [searched, setSearched] = useState<string | null>(null)
  // The owner picked or typed an area: the city no longer decides it. An area there already when the form opens is one.
  const [byHand, setByHand] = useState(!!value)
  // The latest pick handler and area, without a new search each render.
  const latest = useRef({ onPick, value })
  latest.current = { onPick, value }
  useEffect(() => {
    const timer = setTimeout(() => {
      readAction<NumberAreasData>('numberRequest.areas', {
        country,
        numberType,
        // The picked area's name is no search: the whole list shows, so another area is one click away.
        query: value && samePlace(value, query) ? '' : query,
        limit: 50,
      })
        .then(data => {
          setAreas(data.areas)
          setSearched(query)
        })
        .catch(() => setAreas([]))
    }, 200)
    return () => clearTimeout(timer)
  }, [country, numberType, query, value])
  // The city as it is now (typed, or a street suggestion picked) picks its area, until the owner picked one.
  useEffect(() => {
    if (byHand || !city.trim()) return
    let gone = false
    const timer = setTimeout(() => {
      readAction<NumberAreasData>('numberRequest.areas', { country, numberType, query: city, limit: 50 })
        .then(data => {
          const own = areaForCity(data.areas, city, latest.current.value, false)
          if (gone || !own) return
          latest.current.onPick(own)
          setQuery(areaName(own))
        })
        .catch(() => {})
    }, 400)
    return () => {
      gone = true
      clearTimeout(timer)
    }
  }, [country, numberType, city, byHand])
  // Typed, and the carrier has no area of that name: say so rather than show nothing.
  const none = !value && areas.length === 0 && !!query.trim() && searched === query
  return (
    <FormField
      id="nr-area"
      label={t('settings.phone.request.area')}
      description={missing ? undefined : none ? t('settings.phone.request.areaNone') : undefined}
      error={missing ? t('settings.phone.request.pickArea') : undefined}
      className="nr-field"
    >
      <SuggestInput
        id="nr-area"
        value={query}
        placeholder={t('settings.phone.request.areaPlaceholder')}
        invalid={missing}
        listLabel={t('settings.phone.request.area')}
        openOnFocus
        chevron
        picked={value}
        suggestions={areas.map(area => ({ key: area, label: areaName(area) }))}
        onText={text => {
          setQuery(text)
          setByHand(true)
          // A place typed in full is taken without picking it ("tegucigalpa").
          const typed = areas.find(area => samePlace(area, text))
          onPick(typed ?? '')
        }}
        onPick={s => {
          setByHand(true)
          onPick(s.key)
          setQuery(areaName(s.key))
        }}
      />
    </FormField>
  )
}

/** The workspace's checks and requests (numberRequest.list), one cached query for the card and the form. */
const REQUESTS = 'numberRequest.list'
const loadRequests = () => readAction<NumberRequestListData>('numberRequest.list')

/** Where the workspace's local-number requests stand (Settings › Phone numbers); nothing while it has none. */
export function NumberRequests({ canEdit }: { canEdit: boolean }) {
  const t = useT()
  const list = useQuery(canEdit ? REQUESTS : null, loadRequests).data ?? null
  const [busy, setBusy] = useState<string | null>(null)
  const shown = (list?.requests ?? []).filter(r => r.status !== 'active' && r.status !== 'cancelled')
  if (!canEdit || shown.length === 0) return null
  async function cancel(r: NumberRequestSummary) {
    setBusy(r.id)
    try {
      await callAction('numberRequest.cancel', { requestId: r.id })
      await refreshQuery(REQUESTS)
    } finally {
      setBusy(null)
    }
  }
  return (
    <Card id="st-phone-requests" learnMore="phone-numbers" title={t('settings.phone.requests.title')}>
      <ul className="nr-list">
        {shown.map(r => {
          const group = list?.groups.find(g => g.id === r.groupId)
          return (
            <li key={r.id} className="nr-item">
              <div>
                <b>
                  {r.locality
                    ? t('settings.phone.requests.itemArea', {
                        country: nameInSentence(r.country, i18n()),
                        locality: areaName(r.locality),
                      })
                    : t('settings.phone.requests.item', { country: nameInSentence(r.country, i18n()) })}
                </b>
                <span className="help">
                  {t('settings.phone.requests.status', { status: r.status })}
                  {(r.reason ?? group?.reason) && ` ${r.reason ?? group?.reason}`}
                </span>
              </div>
              {OPEN.includes(r.status) && (
                <Button size="sm" variant="ghost" busy={busy === r.id} onClick={() => void cancel(r)}>
                  {t('settings.phone.requests.cancel')}
                </Button>
              )}
            </li>
          )
        })}
      </ul>
    </Card>
  )
}
