import { useEffect, useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useCreatureNames } from '@/features/combat'
import { homebrewQuery, type GlossaryEntry } from '@/features/glossary'
import { catalogueQuery, useItemText } from '@/features/inventory'
import {
  answerOf,
  creatureRoute,
  ruleResult,
  storeRoute,
  useSearchText,
  type SearchAnswer,
} from '@/features/search'
import type { CheatPin } from '@/shared/api/cheat-functions'
import { localizedDescription } from '@/shared/lib/translations'
import type { PaperPlace } from '../data/papers'
import { creatureOf } from '../domain/pins'
import { useSheetStore } from './store'
import { useWording } from './use-wording'

export type PinnedThing = {
  /** What it is, in the margin. */
  label: string
  /** Its name of now; the one it was pinned with until that is known, and when it is gone. */
  name: string
  /** What it does. Undefined while its text is on its way, null when there is nothing to say. */
  line: string | null | undefined
  /** Its page; a rule opens in the sheet. */
  to?: string
  /** `gone` is only said of a list that has been read whole. */
  state: 'here' | 'gone' | 'unknown'
}

/** The numbers of a spell that is resisted or that hurts; of any other, what its text says. */
const numbers = ['attack', 'save', 'damage', 'area', 'range'] as const
function lineOfAnswer(
  { text, facts }: SearchAnswer,
  say: ReturnType<typeof useSearchText>,
): string | null {
  const shown = numbers.flatMap((key) => {
    const fact = facts.find(
      ({ label }) => typeof label !== 'string' && label.key === `search.fact.${key}`,
    )
    return fact ? [{ key, value: say(fact.value) }] : []
  })
  if (shown.some(({ key }) => key === 'save' || key === 'damage' || key === 'attack'))
    return shown
      .map(({ key, value }) =>
        key === 'save' ? `${say({ key: 'search.fact.save', params: {} })}: ${value}` : value,
      )
      .join(apart)
  return text && say(text)
}
/** The dot ends a line, it does not start one. */
const apart = '\u00a0· '
const itemLimit = 200

/**
 * What each pin is today. Only the lists that some pin needs are read, and only with the leaf in
 * sight; until they are here, and if they fail, a pin keeps the name it was pinned with.
 */
export function usePinned(place: PaperPlace, pins: readonly CheatPin[], active: boolean) {
  const { userId, campaignId } = place
  const { t } = useTranslation()
  const say = useSearchText()
  const { language } = useWording()
  const itemText = useItemText()
  const has = (kind: CheatPin['kind']) => active && pins.some((pin) => pin.kind === kind)

  const glossary = useSheetStore().glossary?.value
  const requestBodies = glossary?.requestBodies
  const readsRules = has('rule')
  useEffect(() => {
    if (readsRules) requestBodies?.()
  }, [readsRules, requestBodies])
  // The catalog is built before the house rules are here, and does not say which of the two it is.
  const house = useQuery({
    ...homebrewQuery(userId, campaignId),
    enabled: active && pins.some(({ ref }) => ref.startsWith('homebrew.')),
  })
  const creatures = useCreatureNames(campaignId, { enabled: has('creature') })
  const items = useQuery({
    ...catalogueQuery(userId, campaignId),
    enabled: has('item'),
    // Nobody waits for the storeroom here: it is read with the leaf.
    refetchInterval: false,
  })

  const { catalog = null, bodies = null, bodiesError = false } = glossary ?? {}
  const unlisted = useMemo(() => new Set(catalog?.unlisted), [catalog])
  const rule = (pin: CheatPin): PinnedThing => {
    const known = { label: t('glossary.cat.rule'), name: pin.name, line: null }
    if (pin.ref.startsWith('homebrew.')) {
      const own = house.data?.find(({ id }) => pin.ref === `homebrew.${id}`)
      const label = t('search.label.house')
      if (!own) return { ...known, label, state: house.data ? 'gone' : 'unknown' }
      return { label, name: own.name, line: own.summary || own.body || null, state: 'here' }
    }
    if (!catalog) return { ...known, state: 'unknown' }
    const entry: GlossaryEntry | undefined = catalog.byId.get(pin.ref)
    const label = entry ? t(`glossary.cat.${entry.category}`) : known.label
    if (!entry || unlisted.has(entry)) {
      const name = entry?.name ?? pin.name
      return { ...known, label, name, state: glossary?.indexError ? 'unknown' : 'gone' }
    }
    const answer = answerOf(ruleResult(entry), {
      language,
      bodies,
      nameOf: (id) => catalog.byId.get(id)?.name ?? null,
    })
    const line = answer.partial ? (bodiesError ? null : undefined) : lineOfAnswer(answer, say)
    return { label, name: entry.name, line, state: 'here' }
  }
  const creature = (pin: CheatPin): PinnedThing => {
    const found = creatureOf(creatures.data ?? [], pin.ref)
    const label = t('search.label.creature')
    const read = creatures.data && !creatures.isPending && !creatures.error
    return {
      label,
      name: found?.name ?? pin.name,
      line: found
        ? found.cr
          ? t('search.gloss.creatureCr', { ac: found.ac, hp: found.hp, cr: found.cr })
          : t('search.gloss.creature', { ac: found.ac, hp: found.hp })
        : creatures.isPending && !creatures.isPaused
          ? undefined
          : null,
      to: creatureRoute(campaignId, found?.key ?? pin.ref),
      state: found ? 'here' : read ? 'gone' : 'unknown',
    }
  }
  const item = (pin: CheatPin): PinnedThing => {
    const found = items.data?.find(({ id, archived }) => id === pin.ref && !archived)
    const says = found && localizedDescription(found, language).replace(/\s+/g, ' ').trim()
    return {
      label: t('cheat.mine.item'),
      name: found ? itemText.nameOf(found) : pin.name,
      line: found
        ? [
            ...itemText.facts(found).slice(0, 2),
            says?.slice(0, itemLimit) || itemText.kind(found),
          ].join(apart)
        : items.isLoading
          ? undefined
          : null,
      to: storeRoute(campaignId, pin.ref),
      state: found ? 'here' : items.data ? 'gone' : 'unknown',
    }
  }
  return (pin: CheatPin) =>
    pin.kind === 'rule' ? rule(pin) : pin.kind === 'creature' ? creature(pin) : item(pin)
}
