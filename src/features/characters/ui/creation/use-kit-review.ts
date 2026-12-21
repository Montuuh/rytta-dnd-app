import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useCampaign } from '@/features/campaigns'
import { useQuery } from '@tanstack/react-query'
import { useAuth } from '@/features/auth'
import { campaignItemCatalogueQuery } from '@/features/inventory'
import { useStartingKitPreview } from '../../api'
import type { ClassDef } from '../../domain/class-catalog'
import {
  claimChoice,
  defaultSelection,
  initialSpellPick,
  type KitPreview,
  type KitSelection,
  type SpellPick,
} from '../../domain/kit-review'
import { spellTargets, suggestedSpells } from '../../domain/starting-kit'
import type { KitRequest } from './use-create-sheet'

/**
 * Item names by reference (`chainMail`, `<ref>--<key>`): the names the preview carries, else, for
 * the DM, the campaign's item packs (Players cannot read them), else the reference read aloud.
 */
export function useKitItemNames(preview: KitPreview | null | undefined) {
  const campaign = useCampaign()
  const { state } = useAuth()
  const { i18n } = useTranslation()
  const dm = campaign.role === 'dm'
  const catalogue = useQuery({
    ...campaignItemCatalogueQuery(state.user?.id ?? '', campaign.id),
    enabled: dm,
  })
  const language = i18n.language.startsWith('en') ? 'en' : 'es'
  const data = catalogue.data
  const sent = preview?.names
  const name = useMemo(() => {
    const names = new Map<string, string>()
    for (const item of [...(data?.items ?? []), ...(data?.hidden ?? [])])
      names.set(item.key, item.name[language])
    for (const [ref, named] of Object.entries(sent ?? {})) names.set(ref, named[language])
    return (ref: string) => names.get(ref) ?? spokenRef(ref)
  }, [data, sent, language])
  return { name, loading: dm && catalogue.isPending }
}
/** A reference read aloud when no pack names it: `holySymbolAmulet` → "Holy symbol amulet". */
const spokenRef = (ref: string) => {
  const words = ref
    .replace(/^[0-9a-f]{8}--/, '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/** Gold with its unit; `.amount` gives the figure alone. */
export function useGold() {
  const { t, i18n } = useTranslation()
  const amount = (value: number) =>
    new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 2 }).format(value)
  return Object.assign((value: number) => t('creation.kit.gp', { amount: amount(value) }), {
    amount,
  })
}

/** A short list: every name up to four, else three and "and N more". */
export function useShortList() {
  const { t, i18n } = useTranslation()
  return (names: string[]) => {
    const list = new Intl.ListFormat(i18n.language, { type: 'conjunction' })
    if (names.length <= 4) return list.format(names)
    return t('creation.kit.andMore', {
      list: names.slice(0, 3).join(', '),
      count: names.length - 3,
    })
  }
}

export function useItemLine(preview: KitPreview | null | undefined) {
  const { t } = useTranslation()
  const names = useKitItemNames(preview)
  return (item: { ref: string; qty: number }) =>
    item.qty > 1
      ? t('creation.kit.qty', { name: names.name(item.ref), qty: item.qty })
      : names.name(item.ref)
}

type Keyed<T> = { key: string; value: T }

/**
 * RYT-247: what step 4 decides: the kit option and picks of each side (Rytta's defaults until
 * the Player changes them) and the spells, starting from the class's suggestions. Both start
 * again when the class or the background changes.
 */
export function useKitReview({
  classKey,
  backgroundKey,
  classDef,
}: {
  classKey: string | null
  backgroundKey: string | null
  classDef: ClassDef | null
}) {
  const campaign = useCampaign()
  const preview = useStartingKitPreview(campaign.id, classKey, backgroundKey)
  const key = `${classKey ?? ''}:${backgroundKey ?? ''}`
  const [chosen, setChosen] = useState<Keyed<KitSelection> | null>(null)
  const [spellsChosen, setSpellsChosen] = useState<Keyed<SpellPick> | null>(null)
  const targets = classDef ? spellTargets(classDef, 1) : null
  const caster =
    !!classDef &&
    classDef.caster !== 'none' &&
    !!targets &&
    (targets.cantrips !== 0 || targets.prepared > 0)
  const selection =
    chosen?.key === key ? chosen.value : preview.data ? defaultSelection(preview.data) : null
  const spells =
    spellsChosen?.key === key
      ? spellsChosen.value
      : classDef && targets && caster
        ? initialSpellPick(suggestedSpells(classDef), targets)
        : null
  /** What creating claims: null when neither side has a kit; a null choice when the kits could
   * not be read (the sheet asks again later). */
  const request = (): KitRequest | null => {
    if (preview.isError) return { choice: null }
    if (!selection) return null
    const choice = claimChoice(selection)
    return choice ? { choice } : null
  }
  return {
    preview,
    selection,
    setSelection: (value: KitSelection) => setChosen({ key, value }),
    spells,
    setSpells: (value: SpellPick) => setSpellsChosen({ key, value }),
    targets,
    caster,
    suggested: classDef ? suggestedSpells(classDef) : null,
    request,
  }
}
export type KitReview = ReturnType<typeof useKitReview>
