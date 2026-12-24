import type { Locator } from '@playwright/test'

/** Likely words for a poster in both languages: wide letters, capitals, accents. */
export const titles = [
  'Recompensa',
  'RECOMPENSA',
  'WANTED',
  'Desaparecida',
  'Contramaestre',
  'CONTRAMAESTRE',
  'Proclamación',
  'Prohibido el paso',
  'Missing',
  'Reward',
  'Se busca',
]
/** Twenty-five letters: whole at its own size; enlarged, only a very small letter would hold it. */
export const longest = 'Desproporcionadísimamente'

/**
 * The words of a paper that are drawn in more than one line, as "Recompens / a". Hyphenation is turned
 * off first: whether the browser has a dictionary must not decide it.
 */
export const brokenWords = (scope: Locator) =>
  scope.evaluate((node) => {
    const sheet = document.createElement('style')
    sheet.textContent = '.paper, .paper * { hyphens: manual !important }'
    document.head.append(sheet)
    const found: string[] = []
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT)
    while (walker.nextNode()) {
      const text = walker.currentNode as Text
      for (const { 0: word, index } of text.data.matchAll(/\S+/g)) {
        const range = document.createRange()
        range.setStart(text, index)
        range.setEnd(text, index + word.length)
        // One box for each line; a tilted one has the same top all along.
        const tops = [...range.getClientRects()]
          .filter(({ width }) => width > 0)
          .map(({ top }) => Math.round(top))
        if (new Set(tops).size > 1) found.push(word)
      }
    }
    sheet.remove()
    return found
  })
