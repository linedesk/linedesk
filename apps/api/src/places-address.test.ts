// Address autocomplete for the number request form (numberRequest.addressSuggestions / addressDetails): the requests
// Google gets, and how a listing's address parts become the form's fields.
import { describe, expect, test, vi } from 'vitest'
import {
  ADDRESS_FIELD_MASK,
  AUTOCOMPLETE_FIELD_MASK,
  addressOfPlace,
  autocompleteAddresses,
  PlacesError,
  placeAddressDetails,
} from './places.ts'

const KEY = 'places-key-made-up-0123'
const SESSION = 'session-0123456789'
const answer = (status: number, body: unknown = {}) => vi.fn(async () => new Response(JSON.stringify(body), { status }))
const requestOf = (fetchMock: ReturnType<typeof answer>) => {
  const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
  return { url, init, headers: new Headers(init.headers) }
}
const c = (longText: string, types: string[], shortText = longText) => ({ longText, shortText, types })

describe('requests', () => {
  test('Autocomplete: only the number country, the UI language, the session, the smallest mask', async () => {
    const fetchMock = answer(200, {
      suggestions: [
        {
          placePrediction: {
            placeId: 'ChIJchile0000000001',
            text: { text: 'Avenida República de Chile 1520, Tegucigalpa, Honduras' },
            structuredFormat: {
              mainText: { text: 'Avenida República de Chile 1520' },
              secondaryText: { text: 'Tegucigalpa, Honduras' },
            },
          },
        },
        { placePrediction: { placeId: 'ChIJnotext000000002' } },
        { queryPrediction: { text: { text: 'avenida' } } },
      ],
    })
    const results = await autocompleteAddresses(KEY, 'Avenida Rep', 'HN', SESSION, fetchMock, 'es')
    expect(results).toEqual([
      { placeId: 'ChIJchile0000000001', main: 'Avenida República de Chile 1520', secondary: 'Tegucigalpa, Honduras' },
    ])
    const { url, init, headers } = requestOf(fetchMock)
    expect(url).toBe('https://places.googleapis.com/v1/places:autocomplete')
    expect(headers.get('x-goog-api-key')).toBe(KEY)
    expect(headers.get('x-goog-fieldmask')).toBe(AUTOCOMPLETE_FIELD_MASK)
    expect(JSON.parse(init.body as string)).toEqual({
      input: 'Avenida Rep',
      includedRegionCodes: ['hn'],
      languageCode: 'es',
      regionCode: 'hn',
      sessionToken: SESSION,
    })
  })

  test('Details of the pick: address parts only, with the session that ends it', async () => {
    const fetchMock = answer(200, { id: 'ChIJchile0000000001' })
    await placeAddressDetails(KEY, 'ChIJchile0000000001', SESSION, fetchMock, 'en')
    const { url, headers } = requestOf(fetchMock)
    expect(url).toBe(
      `https://places.googleapis.com/v1/places/ChIJchile0000000001?languageCode=en&sessionToken=${SESSION}`,
    )
    expect(headers.get('x-goog-fieldmask')).toBe(ADDRESS_FIELD_MASK)
    expect(ADDRESS_FIELD_MASK).toBe('id,formattedAddress,addressComponents')
  })

  test('a refused key is a PlacesError (the handler then offers no suggestions)', async () => {
    await expect(autocompleteAddresses(KEY, 'Main', 'US', SESSION, answer(403))).rejects.toBeInstanceOf(PlacesError)
  })
})

describe('addressOfPlace', () => {
  test('US: number before the street, suite, ZIP+4, state code', () => {
    expect(
      addressOfPlace({
        addressComponents: [
          c('1420', ['street_number']),
          c('Southeast Hawthorne Boulevard', ['route'], 'SE Hawthorne Blvd'),
          c('Suite 200', ['subpremise']),
          c('Buckman', ['neighborhood', 'political']),
          c('Portland', ['locality', 'political']),
          c('Multnomah County', ['administrative_area_level_2', 'political']),
          c('Oregon', ['administrative_area_level_1', 'political'], 'OR'),
          c('United States', ['country', 'political'], 'US'),
          c('97214', ['postal_code']),
          c('3912', ['postal_code_suffix']),
        ],
      }),
    ).toEqual({
      street: '1420 Southeast Hawthorne Boulevard',
      extended: 'Suite 200',
      city: 'Portland',
      postal_code: '97214-3912',
      region: 'OR',
      country: 'US',
    })
  })

  test('Germany: street before the number; no district in the street line', () => {
    expect(
      addressOfPlace({
        addressComponents: [
          c('112', ['street_number']),
          c('Hauptstraße', ['route']),
          c('Altstadt', ['sublocality_level_1', 'sublocality', 'political']),
          c('Heidelberg', ['locality', 'political']),
          c('Baden-Württemberg', ['administrative_area_level_1', 'political'], 'BW'),
          c('Germany', ['country', 'political'], 'DE'),
          c('69117', ['postal_code']),
        ],
      }),
    ).toEqual({ street: 'Hauptstraße 112', city: 'Heidelberg', postal_code: '69117', region: 'BW', country: 'DE' })
  })

  test('Honduras: the colonia belongs to the street line', () => {
    expect(
      addressOfPlace({
        addressComponents: [
          c('1520', ['street_number']),
          c('Avenida República de Chile', ['route']),
          c('Colonia Palmira', ['sublocality_level_1', 'sublocality', 'political']),
          c('Tegucigalpa', ['locality', 'political']),
          c('Francisco Morazán Department', ['administrative_area_level_1', 'political'], 'Francisco Morazán'),
          c('Honduras', ['country', 'political'], 'HN'),
          c('11101', ['postal_code']),
        ],
      }),
    ).toEqual({
      street: 'Avenida República de Chile 1520, Colonia Palmira',
      city: 'Tegucigalpa',
      postal_code: '11101',
      region: 'Francisco Morazán',
      country: 'HN',
    })
  })

  test('Honduras as Google answers it: the short text is the long Spanish name; the region is its name (LIN-1017)', () => {
    expect(
      addressOfPlace({
        addressComponents: [
          c('Tegucigalpa', ['locality', 'political']),
          c(
            'Departamento de Francisco Morazán',
            ['administrative_area_level_1', 'political'],
            'Departamento de Francisco Morazán',
          ),
          c('Honduras', ['country', 'political'], 'HN'),
        ],
      }),
    ).toMatchObject({ city: 'Tegucigalpa', region: 'Francisco Morazán', country: 'HN' })
  })

  test('UK: post town as the city; no route: the first part of the formatted address', () => {
    expect(
      addressOfPlace({
        formattedAddress: 'Unit 4 Riverside Works, London SE1 9PP, UK',
        addressComponents: [
          c('London', ['postal_town']),
          c('England', ['administrative_area_level_1', 'political'], 'England'),
          c('United Kingdom', ['country', 'political'], 'GB'),
          c('SE1 9PP', ['postal_code']),
        ],
      }),
    ).toEqual({
      street: 'Unit 4 Riverside Works',
      city: 'London',
      postal_code: 'SE1 9PP',
      region: 'England',
      country: 'GB',
    })
  })

  test('nothing known: nothing filled', () => {
    expect(addressOfPlace({})).toEqual({})
  })
})
