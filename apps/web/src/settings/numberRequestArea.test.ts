// The business-check form's Area field follows the business's city until the owner picks an area (LIN-1020).
import { expect, test } from 'vitest'
import { areaForCity, areaName, samePlace } from './numberRequestArea.ts'

const AREAS = ['TEGUCIGALPA', 'SAN PEDRO SULA', 'LA CEIBA']

test('the city picks its area, accents and case aside', () => {
  expect(areaForCity(AREAS, 'Tegucigalpa', '', false)).toBe('TEGUCIGALPA')
  expect(areaForCity(AREAS, 'San Pedro Sula', 'TEGUCIGALPA', false)).toBe('SAN PEDRO SULA')
  expect(areaForCity(AREAS, 'la ceíba', 'SAN PEDRO SULA', false)).toBe('LA CEIBA')
})

test('the field stays: the area is already the city’s, the carrier has no such place, or no city', () => {
  expect(areaForCity(AREAS, 'Tegucigalpa', 'TEGUCIGALPA', false)).toBeNull()
  expect(areaForCity(AREAS, 'Choluteca', 'TEGUCIGALPA', false)).toBeNull()
  expect(areaForCity(AREAS, '  ', 'TEGUCIGALPA', false)).toBeNull()
})

test('an area the owner picked or typed is never replaced by the city', () => {
  expect(areaForCity(AREAS, 'San Pedro Sula', 'LA CEIBA', true)).toBeNull()
  expect(areaForCity(AREAS, 'San Pedro Sula', '', true)).toBeNull()
})

test('places read as people write them', () => {
  expect(areaName('SAN PEDRO SULA')).toBe('San Pedro Sula')
  expect(areaName('Tegucigalpa')).toBe('Tegucigalpa')
  expect(samePlace('', '')).toBe(false)
})
