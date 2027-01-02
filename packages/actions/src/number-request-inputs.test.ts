// The number flow's preselections: the area code from the business address (instant numbers), and how a carrier
// requirement of its own is asked for and checked (business check).
import { describe, expect, test } from 'vitest'
import { areaCodeNear } from './area-codes.ts'
import { addressFromLine, requirementInput, requirementValueProblem, shortRegion } from './number-requests.ts'

describe('areaCodeNear', () => {
  test("the city's code in its state", () => {
    expect(areaCodeNear('1420 SE Hawthorne Blvd, Portland, OR 97214, USA', 'US')).toBe('503')
    expect(areaCodeNear('12 Water St, Portland, ME 04101', 'US')).toBe('207')
    expect(areaCodeNear('100 King St W, Toronto, ON M5X 1A9, Canada', 'CA')).toBe('416')
  })
  test('the state written out, and a city the list lacks: the first code of the state', () => {
    expect(areaCodeNear('9 Main St, Portland, Oregon', 'US')).toBe('503')
    const tigard = areaCodeNear('11945 SW Pacific Hwy, Tigard, OR 97223', 'US')
    expect(tigard).not.toBe('')
    expect(['458', '503', '541', '971']).toContain(tigard)
  })
  test('no state: only a city one state has', () => {
    expect(areaCodeNear('1 Main St, Portland', 'US')).toBe('')
  })
  test('nothing for an empty address, another country, or no state or city', () => {
    expect(areaCodeNear('', 'US')).toBe('')
    expect(areaCodeNear(null, 'US')).toBe('')
    expect(areaCodeNear('Hauptstraße 112, 69117 Heidelberg', 'DE')).toBe('')
    expect(areaCodeNear('Hauptstraße 112, 69117 Heidelberg', 'US')).toBe('')
    expect(areaCodeNear('1420 SE Hawthorne Blvd, Portland, OR 97214', null)).toBe('')
  })
  test('the street is never read as the state', () => {
    expect(areaCodeNear('OR Building, Salem, OR', 'US')).toBe(areaCodeNear('1 Main St, Salem, OR', 'US'))
  })
  test('a city named like a state is not read as the state', () => {
    // The White House: Washington is the city, DC the state (before: Washington state's first code, 206).
    expect(areaCodeNear('1600 Pennsylvania Ave NW, Washington, DC 20500', 'US')).toBe('202')
    // Washington, PA is not in Washington state (206); the list has no Washington, PA, so the first PA code.
    expect(areaCodeNear('123 Main St, Washington, PA 15301', 'US')).toBe('215')
  })
})

describe('requirementInput', () => {
  test("a fixed list of the carrier's values is a choice", () => {
    expect(requirementInput({ name: 'End User Type', acceptance: { values: ['Business', 'Individual'] } })).toBe(
      'choice',
    )
  })
  test('an ISO date pattern or "date of" is a day', () => {
    expect(
      requirementInput({ name: 'End User Date of Birth', acceptance: { regex: '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' } }),
    ).toBe('date')
    expect(requirementInput({ name: 'Start', acceptance: { regex: '^\\d{4}-\\d{2}-\\d{2}$' } })).toBe('date')
    expect(requirementInput({ name: 'Date of incorporation', acceptance: {} })).toBe('date')
  })
  test('anything else is text', () => {
    expect(requirementInput({ name: 'CEO name (in German)', acceptance: { maxLength: 100 } })).toBe('text')
  })
})

describe('requirementValueProblem', () => {
  test('empty is no problem here (missingRequirements says it)', () => {
    expect(requirementValueProblem({ acceptance: { regex: '^\\d+$' } }, '')).toBeNull()
    expect(requirementValueProblem({ acceptance: { regex: '^\\d+$' } }, undefined)).toBeNull()
  })
  test("the carrier's values, lengths and pattern", () => {
    expect(requirementValueProblem({ acceptance: { values: ['Business'] } }, 'Company')).toBe('choice')
    expect(requirementValueProblem({ acceptance: { values: ['Business'] } }, 'Business')).toBeNull()
    expect(requirementValueProblem({ acceptance: { minLength: 5 } }, 'abc')).toBe('length')
    expect(requirementValueProblem({ acceptance: { maxLength: 2 } }, 'abc')).toBe('length')
    expect(requirementValueProblem({ acceptance: { regex: '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' } }, '1.2.1990')).toBe(
      'format',
    )
    expect(requirementValueProblem({ acceptance: { regex: '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' } }, '1990-02-01')).toBeNull()
  })
  test('a pattern JavaScript cannot read is left to the carrier', () => {
    expect(requirementValueProblem({ acceptance: { regex: '(?<!x' } }, 'anything')).toBeNull()
  })
})

describe('addressFromLine', () => {
  test("Google's formatted addresses split into the form's fields", () => {
    expect(addressFromLine('1420 SE Hawthorne Blvd, Portland, OR 97214, USA')).toEqual({
      street: '1420 SE Hawthorne Blvd',
      city: 'Portland',
      postal_code: '97214',
      region: 'OR',
    })
    expect(addressFromLine('Hauptstraße 112, 69117 Heidelberg, Germany')).toEqual({
      street: 'Hauptstraße 112',
      city: 'Heidelberg',
      postal_code: '69117',
    })
  })
  test('a postal code after the city (UK, Canada, Honduras)', () => {
    expect(addressFromLine('221 Baker Street, London NW1 6XE, UK')).toEqual({
      street: '221 Baker Street',
      city: 'London',
      postal_code: 'NW1 6XE',
    })
    expect(addressFromLine('100 King St W, Toronto ON M5X 1A9, Canada')).toMatchObject({ postal_code: 'M5X 1A9' })
    expect(addressFromLine('Avenida República de Chile 1520, Tegucigalpa 11101, Honduras')).toEqual({
      street: 'Avenida República de Chile 1520',
      city: 'Tegucigalpa',
      postal_code: '11101',
    })
  })
  test('a part of its own between the city and the country is the region, by its short name (LIN-1017)', () => {
    expect(
      addressFromLine(
        'Avenida República de Chile 1520, Tegucigalpa 11101, Departamento de Francisco Morazán, Honduras',
      ),
    ).toEqual({
      street: 'Avenida República de Chile 1520',
      city: 'Tegucigalpa',
      postal_code: '11101',
      region: 'Francisco Morazán',
    })
    expect(addressFromLine('1420 SE Hawthorne Blvd, Portland, Oregon, USA')).toMatchObject({ region: 'Oregon' })
  })
  test('every part before the city is the street; the city is the part before the region (staging, LIN-1017)', () => {
    // A Google listing in Tegucigalpa: the street used to be "Plaza América" and the city "local 1".
    expect(addressFromLine('Plaza América, local 1, Tegucigalpa, Francisco Morazán, Honduras')).toEqual({
      street: 'Plaza América, local 1',
      city: 'Tegucigalpa',
      region: 'Francisco Morazán',
    })
    expect(addressFromLine('123 Main St, Suite 4, Portland, OR 97214, USA')).toEqual({
      street: '123 Main St, Suite 4',
      city: 'Portland',
      postal_code: '97214',
      region: 'OR',
    })
    expect(addressFromLine('Hauptstraße 112, 69117 Heidelberg, Baden-Württemberg, Germany')).toEqual({
      street: 'Hauptstraße 112',
      city: 'Heidelberg',
      postal_code: '69117',
      region: 'Baden-Württemberg',
    })
    expect(addressFromLine('Calle 5, Tegucigalpa, 11101, Honduras')).toEqual({
      street: 'Calle 5',
      city: 'Tegucigalpa',
      postal_code: '11101',
    })
    expect(addressFromLine('Hauptstraße 1, Berlin')).toEqual({ street: 'Hauptstraße 1', city: 'Berlin' })
    expect(addressFromLine('Hauptstraße 1')).toEqual({ street: 'Hauptstraße 1' })
  })
})

describe('shortRegion (LIN-1017)', () => {
  test.each([
    ['Departamento de Francisco Morazán', 'Francisco Morazán'],
    ['Francisco Morazán Department', 'Francisco Morazán'],
    ['Departamento del Valle', 'Valle'],
    ['Provincia di Milano', 'Milano'],
    ['Provincia de Buenos Aires', 'Buenos Aires'],
    ['Estado de México', 'México'],
    ['Estado do Rio de Janeiro', 'Rio de Janeiro'],
    ['Departamento Central', 'Central'],
    ['Francisco Morazán', 'Francisco Morazán'],
    ['OR', 'OR'],
    ['Distrito Federal', 'Distrito Federal'],
    ['England', 'England'],
    ['  Departamento   de  Cortés ', 'Cortés'],
  ])('%s → %s', (name, short) => {
    expect(shortRegion(name)).toBe(short)
  })
})
