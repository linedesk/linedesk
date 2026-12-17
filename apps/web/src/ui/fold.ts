/** Lower-case text without accents, so "José" and "jose" match. Keeps one letter per letter for Latin text. */
export const fold = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
