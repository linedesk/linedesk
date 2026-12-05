// The Area field of the business-check form (NumberRequest.tsx AreaPicker): the carrier's places as people write them,
// and which of them the business's city picks.

/** A place as the carrier writes it (often in capitals: LONDON), as people write it (London). */
export const areaName = (area: string) =>
  area === area.toUpperCase() ? area.toLowerCase().replace(/(^|[\s-])\p{L}/gu, m => m.toUpperCase()) : area

/** Accents and case aside: "Tegucigalpa" is "TEGUCIGALPA", "San Pedro Sula" is "san pedro sula". */
export const samePlace = (a: string, b: string) => {
  const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim()
  return !!plain(a) && plain(a) === plain(b)
}

/**
 * The area the business's `city` picks: the carrier's place of that name (`areas`, the ones it has numbers in), when
 * it is not `current` already. Null, so the field stays as it is: the owner picked or typed an area (`byHand`), no
 * city, or the carrier has no place of its name. Asked when the form opens and on every change of the city (typed,
 * or a street suggestion picked), LIN-1020.
 */
export function areaForCity(areas: readonly string[], city: string, current: string, byHand: boolean): string | null {
  if (byHand || !city.trim()) return null
  const own = areas.find(area => samePlace(area, city))
  return own && own !== current ? own : null
}
