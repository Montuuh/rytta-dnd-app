import { expect, test, type Locator, type Page, type TestInfo } from '@playwright/test'
import axe from 'axe-core'

/** Every control matched by `selector` inside `scope` (use `:visible`) meets the touch target.
 * One round trip instead of one per control; failures list every offending element's markup.
 * An inline glossary term keeps the text flow, so its effective hit area is measured instead: its
 * box grown by the invisible `::after` (44px each way). */
export async function expectTouchTargets(
  scope: Page | Locator,
  selector: string,
  min: { height: number; width?: number } = { height: 44 },
) {
  const small = await scope
    .locator(selector)
    .evaluateAll((controls, min: { height: number; width?: number }) => {
      return controls
        .filter((control) => {
          const box = control.getBoundingClientRect()
          if (control.matches('.glossary-term')) {
            const after = getComputedStyle(control, '::after')
            const height = box.height - parseFloat(after.top) - parseFloat(after.bottom)
            const width = box.width - parseFloat(after.left) - parseFloat(after.right)
            return !(height >= min.height && width >= Math.max(min.height, min.width ?? 0))
          }
          return box.height < min.height || (min.width !== undefined && box.width < min.width)
        })
        .map((control) => control.outerHTML.slice(0, 300))
    }, min)
  expect(small, `controls smaller than ${JSON.stringify(min)}`).toEqual([])
}

/** Review screenshots under test-results/ are opt-in with RYT_CAPTURE=1: each full-page capture
 * costs a render, and passing runs never read them. Evidence for docs/ uses RYT_EVIDENCE. */
export async function capture(
  page: Page,
  path: string,
  options: Parameters<Page['screenshot']>[0] = {},
) {
  if (process.env.RYT_CAPTURE) await page.screenshot({ fullPage: true, ...options, path })
}

/** Language × scheme matrices run in full at 390px, where text at 150% is tightest; wider
 * viewports keep only the base combination (es, dark, default theme) to catch layout breaks. */
export function limitMatrix(info: TestInfo, base: boolean) {
  test.skip(!base && !info.project.name.endsWith('mobile'), 'Full matrix runs at 390px only')
}

/**
 * What a field's placeholder paints, measured: its text width against the room inside the field.
 * A focused field paints no ellipsis, so "text-overflow: ellipsis" proves nothing; a placeholder
 * that is wider than its room is cut mid-letter.
 */
export async function placeholderRoom(field: Locator) {
  return field.evaluate((node) => {
    const input = node as HTMLInputElement
    const style = getComputedStyle(input)
    const context = document.createElement('canvas').getContext('2d')!
    // The placeholder can be set apart from the typed text (italic is wider or narrower).
    const face = getComputedStyle(input, '::placeholder')
    context.font = `${face.fontStyle} ${face.fontWeight} ${face.fontSize} ${face.fontFamily}`
    const text = context.measureText(input.placeholder).width
    const room = input.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
    return { text, room, placeholder: input.placeholder }
  })
}

/** Buttons whose label is cut by its own box: wider or taller content than the box shows. */
export async function clippedLabels(scope: Page | Locator, selector: string) {
  return scope
    .locator(selector)
    .evaluateAll((buttons) =>
      buttons.flatMap((button) =>
        [button, ...button.querySelectorAll<HTMLElement>('.mantine-Button-label, .bst-add-label')]
          .filter(
            (el) => el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1,
          )
          .map((el) => `${(button.textContent ?? '').trim()} (${el.className.split(' ')[0]})`),
      ),
    )
}

/**
 * Lets `count` animation frames pass and says which control held focus at the end of each, as its
 * accessible label or text. For "focus stays where it is" and "nothing opens later" checks, so a
 * test waits for frames, never for a fixed time.
 */
export async function focusAcrossFrames(page: Page, count = 30): Promise<string[]> {
  return page.evaluate(async (frames) => {
    const seen: string[] = []
    for (let frame = 0; frame < frames; frame += 1) {
      await new Promise((done) => requestAnimationFrame(done))
      const active = document.activeElement as HTMLElement | null
      seen.push(
        active?.getAttribute('aria-label') ??
          `${active?.tagName ?? 'none'}:${(active?.textContent ?? '').trim().slice(0, 30)}`,
      )
    }
    return seen
  }, count)
}

/**
 * RYT-154: the picker's "Copy art prompt" puts a prompt for the entity on screen in the clipboard
 * and says so; the prompt ends with what never appears in a picture.
 */
export async function expectArtPrompt(scope: Page | Locator, page: Page, expected: RegExp) {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await scope
    .getByRole('button', { name: /^(Copiar prompt de arte|Copy art prompt)$/ })
    .first()
    .click()
  await expect(scope.getByText(/^(Prompt copiado|Prompt copied)/).first()).toBeVisible()
  const text = await page.evaluate(() => navigator.clipboard.readText())
  expect(text).toMatch(expected)
  expect(text).toMatch(/Not in the style of any named artist, studio, game or existing work\.$/)
}

/** What a reader sees of a control beyond its words: initials in place of a picture. */
const monograms = '[class*="monogram"]'

/** WCAG 2.5.3 (RYT-260, A-1): the accessible name of every control on screen holds the words it
 * shows, in their order, so saying what is read presses it. The names are axe's, which joins blocks
 * without a space, so a word counts wherever it stands. Text only for screen readers and monograms
 * are not words on screen; `ignore` leaves out other decorative text. */
export async function expectNamesHoldText(page: Page, scope = 'body', ignore = monograms) {
  await page.evaluate(axe.source)
  const wrong = await page.evaluate(
    ({ scope, ignore }) => {
      const { axe } = window as unknown as { axe: typeof import('axe-core') }
      const words = (text: string) => text.toLocaleLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
      const seen = (node: Text, root: Element) => {
        for (let el = node.parentElement; el; el = el === root ? null : el.parentElement) {
          if (el.matches(ignore) || el.closest('svg')) return false
          const style = getComputedStyle(el)
          const box = el.getBoundingClientRect()
          if (style.clip === 'rect(0px, 0px, 0px, 0px)' || (box.width <= 1 && box.height <= 1))
            if (style.display !== 'contents') return false
        }
        const range = document.createRange()
        range.selectNodeContents(node)
        return range.getClientRects().length > 0
      }
      const shown = (root: Element) => {
        const text: string[] = []
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
        while (walker.nextNode())
          if (seen(walker.currentNode as Text, root)) text.push(walker.currentNode.nodeValue ?? '')
        return text.join(' ')
      }
      const controls =
        'button, a[href], summary, [role="button"], [role="link"], [role="tab"], [role="menuitem"], [role="option"], [role="switch"], [role="checkbox"], [role="radio"]'
      const wrong: string[] = []
      axe.setup(document)
      try {
        for (const control of document.querySelectorAll(scope)) {
          for (const el of control.querySelectorAll(controls)) {
            if (!(el as HTMLElement).checkVisibility({ visibilityProperty: true })) continue
            if (el.closest('[aria-hidden="true"], [inert]')) continue
            const text = shown(el)
            const name = axe.commons.text.accessibleText(el)
            const said = words(name).join(' ')
            let at = 0
            const held = words(text).every((word) => {
              const found = said.indexOf(word, at)
              at = found + word.length
              return found >= 0
            })
            if (!held) wrong.push(`"${text.replace(/\s+/g, ' ').trim()}" is named "${name}"`)
          }
        }
      } finally {
        axe.teardown()
      }
      return [...new Set(wrong)]
    },
    { scope, ignore },
  )
  expect(wrong, 'accessible names without the words on screen').toEqual([])
}
