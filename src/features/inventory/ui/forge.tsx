import { useEffect, useId, useRef, useState } from 'react'
import {
  Alert,
  Button,
  Checkbox,
  Combobox,
  Group,
  Loader,
  NativeSelect,
  SimpleGrid,
  Stack,
  Switch,
  Tabs,
  Text,
  TextInput,
  Textarea,
  UnstyledButton,
  useCombobox,
} from '@mantine/core'
import { signedChange, signedWith } from '@/shared/lib/signed'
import { distanceStep, fromFeet } from '@/shared/lib/distance'
import { wholeFeet } from '@/shared/lib/distance-input'
import { useDistanceFormat } from '@/shared/lib/use-distance'
import { useDistanceField } from '@/shared/lib/use-distance-field'
import { Modal } from '@/shared/ui/overlays'
import { useDebouncedValue } from '@mantine/hooks'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, Check, Copy, Plus, Sparkles } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { CopyArtPrompt } from '@/shared/ui/copy-art-prompt'
import { useAuth } from '@/features/auth'
import { formatGp } from '@/shared/lib/money'
import {
  descriptionLimit,
  proposalDescriptionLimit,
  localizedDescription,
  localizedName,
  type Translations,
} from '@/shared/lib/translations'
import { fromPounds, toPounds } from '@/shared/lib/weight'
import { refusalJustSaid } from '@/shared/ui/refusal'
import { usePhone } from '@/shared/ui/use-viewport'
import { catalogueSearchQuery } from '../api'
import { draftFrom, rankStartingPoints, type CatalogueItem } from '../domain/catalogue'
import {
  itemCategories,
  rarities,
  slotKinds,
  draftIssue,
  definitionToDraft,
  type DefinitionDraft,
  type ItemCategory,
  type ItemDefinition,
  type SlotKind,
} from '../domain/item'
import { GpInput, WeightFields } from './amount-fields'
import { iconKeys } from './icons'
import { ItemIcon } from './item-icon'
import { ItemNote } from './item-note'
import { ItemThing } from './item-thing'
import { categoryGlyphs, categoryIcons } from './item-visuals'
import { CurseFields } from './curse-fields'
import { LooksSelect } from './looks-select'
import { MagicFields } from './magic-fields'
import { Stepper } from './stepper'
import { useWeightFormat } from './use-weight'
import { WayRow, WayRows } from './way-rows'
import { RarityMark } from '@/shared/ui/rarity-mark'
import { Thing } from '@/shared/ui/thing'
import '@/shared/ui/page-card.css'
import '@/shared/ui/wood.css'
import '@/shared/ui/choice-key.css'
import './forge.css'

export type ForgeTarget = { id: string; name: string; portrait: React.ReactNode }
/** What the forge hands back besides the draft: recipients and amount, or the proposal extras. */
export type ForgeExtra = { characterIds: string[]; amount: number; suggestedGp: number | null }
/** RYT-206: how a new DM item starts; "choose" asks first. */
export type EditorStart = 'choose' | 'blank' | 'existing' | 'describe'
type Language = 'en' | 'es'

const defaultSlot: Partial<Record<ItemCategory, SlotKind>> = {
  weapon: 'one_hand',
  armor: 'body',
  shield: 'shield',
}
const emptyDraft = (): DefinitionDraft => ({
  name: '',
  category: 'gear',
  icon: 'package',
  rarity: 'common',
  weight_lb: 0,
  value_gp: null,
  description: '',
  translations: null,
  slot_kind: 'none',
  properties: {},
})

type Texts = { name: string; description: string; otherName: string; otherDescription: string }
/**
 * The reader edits the text of their language; the other language is the optional second one.
 * An item first written in the other language keeps that text as its second language.
 */
function splitTexts(draft: DefinitionDraft, language: Language): Texts {
  const other: Language = language === 'en' ? 'es' : 'en'
  const record = { ...draft, translations: draft.translations ?? null }
  const own = record.translations?.[language]
  const second = record.translations?.[other]
  return {
    name: localizedName(record, language),
    description: localizedDescription(record, language),
    otherName: second?.name ?? (own ? draft.name : ''),
    otherDescription: second?.description ?? (own ? draft.description : ''),
  }
}
function joinTexts(texts: Texts, language: Language): Translations {
  const other: Language = language === 'en' ? 'es' : 'en'
  if (!texts.otherName.trim()) return null
  return {
    [language]: { name: texts.name.trim(), description: texts.description },
    [other]: { name: texts.otherName.trim(), description: texts.otherDescription },
  }
}

type StoredPicture = { image_path: string | null; basic_key: string | null }

/** Live card of the item being made, on its piece of wood (RYT-032). */
function ForgePreview({
  draft,
  name,
  description,
  priced,
  image,
  stored,
  large = false,
}: {
  draft: DefinitionDraft
  name: string
  description: string
  priced: number | null | undefined
  image?: string | null
  /** What the item already has to show, under a freshly chosen picture. */
  stored: StoredPicture
  /** RYT-206: the column beside the form on wide screens shows the card upright and large. */
  large?: boolean
}) {
  const { t, i18n } = useTranslation()
  const { format } = useWeightFormat()
  const { format: distance } = useDistanceFormat()
  const p = draft.properties
  const shown = name.trim() || t('forge.unnamed')
  const facts = [
    draft.category === 'weapon' && p.dice
      ? `${p.dice} ${t(`inventory.damage.${p.damageType ?? 'slashing'}`)}`
      : null,
    draft.category === 'weapon' && p.attackBonus
      ? `${signedChange(p.attackBonus)} ${t('inventory.forge.attackShort')}`
      : null,
    draft.category === 'weapon' && p.damageBonus
      ? `${signedChange(p.damageBonus)} ${t('inventory.forge.damageShort')}`
      : null,
    draft.category === 'armor' ? `${t('inventory.card.armor')} ${p.base ?? 10}` : null,
    draft.category === 'shield' ? `+${p.acBonus ?? 2} ${t('inventory.card.shield')}` : null,
    draft.category !== 'shield' && p.acBonus
      ? `${signedChange(p.acBonus)} ${t('inventory.forge.acShort')}`
      : null,
    p.speedBonus ? signedWith(p.speedBonus, distance) : null,
    p.rations ? t('items.supplies.rationsEach', { count: p.rations }) : null,
    p.water ? t('items.supplies.waterEach', { count: p.water }) : null,
    p.container?.loadReductionPercent
      ? t('items.container.reductionShort', { percent: p.container.loadReductionPercent })
      : null,
    format(draft.weight_lb, 3),
    priced === undefined
      ? null
      : priced === null
        ? t('store.noValue')
        : t('store.value', { value: formatGp(priced, i18n.language) }),
  ].filter(Boolean)
  return (
    <section
      className="forge-preview page-card"
      data-large={large || undefined}
      aria-label={t('forge.preview')}
    >
      {/* RYT-098: the chosen picture opens the viewer, so it can be checked before saving. */}
      <span className="forge-preview-art wood">
        {image ? (
          <Thing image={{ kind: 'photo', src: image }} viewable={shown} />
        ) : (
          <ItemThing item={{ ...draft, ...stored }} viewable={shown} glow />
        )}
      </span>
      <span className="forge-preview-body">
        <span className="forge-preview-name user-copy">{shown}</span>
        <ItemNote rarity={draft.rarity} parts={[t(`inventory.category.${draft.category}`)]} />
        <span className="forge-preview-facts">
          {facts.map((fact) => (
            <span key={fact}>{fact}</span>
          ))}
        </span>
        {description.trim() && <span className="forge-preview-text user-copy">{description}</span>}
      </span>
    </section>
  )
}

function CategoryGlyph({ category }: { category: ItemCategory }) {
  const Glyph = categoryGlyphs[category]
  return <Glyph size={24} aria-hidden="true" />
}

/**
 * RYT-104: "Start from an existing item" searches the campaign catalogue; items the DM marked as
 * templates come first, then basic catalogue items. Results stay in the drawer's scroll flow as
 * the software keyboard resizes the viewport.
 */
function StartingPoint({
  campaignId,
  autoFocus = false,
  onPick,
}: {
  campaignId: string
  autoFocus?: boolean
  onPick: (item: CatalogueItem) => void
}) {
  const { t, i18n } = useTranslation()
  const { state } = useAuth()
  const [query, setQuery] = useState('')
  const [chosen, setChosen] = useState('')
  const [debounced] = useDebouncedValue(query, 250)
  const list = useCombobox({ onDropdownClose: () => list.resetSelectedOption() })
  const search = useQuery({
    ...catalogueSearchQuery(state.user?.id ?? 'anon', campaignId, debounced, 60),
    enabled: Boolean(state.user) && list.dropdownOpened,
  })
  const matches = rankStartingPoints(search.data ?? [], i18n.language)
  const label = t('items.start.label')
  return (
    <Combobox
      store={list}
      onOptionSubmit={(id) => {
        const item = matches.find((entry) => entry.id === id)
        if (!item) return
        setChosen(localizedName(item, i18n.language))
        setQuery('')
        list.closeDropdown()
        onPick(item)
      }}
    >
      <div>
        <Combobox.EventsTarget withExpandedAttribute>
          <TextInput
            label={label}
            data-autofocus={autoFocus || undefined}
            // Chosen as a way to start, the field needs no explanation of what it does.
            description={autoFocus ? undefined : t('items.start.hint')}
            placeholder={t('items.start.placeholder')}
            value={list.dropdownOpened ? query : chosen}
            rightSection={search.isFetching ? <Loader size={16} /> : undefined}
            onClick={() => list.openDropdown()}
            onFocus={() => list.openDropdown()}
            onBlur={() => {
              list.closeDropdown()
              setQuery('')
            }}
            onChange={(event) => {
              setQuery(event.currentTarget.value)
              list.resetSelectedOption()
              list.openDropdown()
            }}
            onKeyDown={(event) => {
              if (event.key === 'Escape') setQuery('')
              if (event.key === 'Enter' && list.dropdownOpened) event.preventDefault()
            }}
          />
        </Combobox.EventsTarget>
        {list.dropdownOpened && (
          <Combobox.Options aria-label={label} className="forge-template-options">
            {search.isError && (
              <Combobox.Option value="" disabled>
                {t('query.error')}
              </Combobox.Option>
            )}
            {search.isPending && !search.data && (
              <Combobox.Option value="" disabled>
                {t('common.loading')}
              </Combobox.Option>
            )}
            {matches.map((item) => (
              <Combobox.Option key={item.id} value={item.id} className="start-option">
                <ItemThing item={item} size={40} />
                <span className="start-option-name user-copy">
                  {localizedName(item, i18n.language)}
                </span>
                <span className="start-option-kind">
                  {item.is_template
                    ? t('items.start.template')
                    : t(`inventory.category.${item.category}`)}
                </span>
              </Combobox.Option>
            ))}
            {search.data && matches.length === 0 && (
              <Combobox.Option value="" disabled>
                {t('store.noMatch')}
              </Combobox.Option>
            )}
          </Combobox.Options>
        )}
      </div>
    </Combobox>
  )
}

/**
 * The forge: create or edit an item (DM), optionally from an existing one, then hand it out; or,
 * for a Player, describe a new item for the DM to review (`proposal`, RYT-105).
 */
export function Forge({
  campaignId,
  definition,
  initial,
  initialName,
  lead,
  start = 'blank',
  unsaved = false,
  media,
  note,
  image,
  storedPicture,
  mode,
  targets,
  initialGive,
  initialAmount = 1,
  amountLabel,
  title,
  submitLabel,
  pending,
  error,
  onSave,
  onClose,
}: {
  campaignId: string
  definition: ItemDefinition | null
  /** A draft to start from, e.g. a Player's proposal under review. */
  initial?: DefinitionDraft
  /** Name of a new item, e.g. the text searched without results. */
  initialName?: string
  /** RYT-192: "Describe", whose draft fills the form; one of the ways a new item starts. */
  lead?: React.ReactNode
  /** RYT-206: how a new DM item starts; callers that already offered a choice start blank. */
  start?: EditorStart
  /** Content the form does not count itself (a Forge draft) that closing would lose. */
  unsaved?: boolean
  media?: React.ReactNode
  /** After the picture and its art prompt: a Player's balance note for the DM (RYT-221). */
  note?: React.ReactNode
  /** Freshly chosen image (object URL) or null when removed; shown in the live preview. */
  image?: string | null
  /** Without a definition: what the item shows today (a Player's proposal under review). */
  storedPicture?: StoredPicture
  /** RYT-224 'change': a Player proposes the whole item as it should be; no amount. */
  mode: 'dm' | 'proposal' | 'change'
  targets: ForgeTarget[]
  /** Characters preselected to receive a new item (for example "New item for Arin"). */
  initialGive?: string[]
  initialAmount?: number
  /** Always show the amount stepper with this label (a proposal under review). */
  amountLabel?: string
  title?: string
  submitLabel?: string
  pending: boolean
  error: string | null
  onSave: (draft: DefinitionDraft, extra: ForgeExtra) => void
  onClose: () => void
}) {
  const { t, i18n } = useTranslation()
  const speedField = useDistanceField()
  const language: Language = i18n.language.startsWith('en') ? 'en' : 'es'
  const other: Language = language === 'en' ? 'es' : 'en'
  const dm = mode === 'dm'
  const change = mode === 'change'
  const phone = usePhone()
  const id = useId()
  const { unit } = useWeightFormat()
  const [draft, setDraft] = useState<DefinitionDraft>(
    () =>
      initial ??
      (definition
        ? definitionToDraft(definition)
        : { ...emptyDraft(), name: initialName?.trim().slice(0, 100) ?? '' }),
  )
  const [texts, setTexts] = useState<Texts>(() => splitTexts(draft, language))
  // RYT-206: a new DM item first chooses how to start, unless the caller already knows.
  const [phase, setPhase] = useState<'choose' | 'existing' | 'describe' | 'form'>(() =>
    !dm || definition || initial || initialName?.trim() || start === 'blank'
      ? 'form'
      : start === 'describe' && !lead
        ? 'choose'
        : start,
  )
  const [step, setStep] = useState(0)
  const [visited, setVisited] = useState(0)
  const [languageTab, setLanguageTab] = useState<Language>(language)
  const [give, setGive] = useState<string[]>(() => initialGive ?? [])
  const [amount, setAmount] = useState<number | null>(initialAmount)
  const [suggested, setSuggested] = useState<number | null>(null)
  const set = (change: Partial<DefinitionDraft>) =>
    setDraft((current) => ({ ...current, ...change }))
  const setText = (change: Partial<Texts>) => setTexts((current) => ({ ...current, ...change }))
  const setProps = (change: DefinitionDraft['properties']) =>
    setDraft((current) => ({ ...current, properties: { ...current.properties, ...change } }))
  const p = draft.properties
  // A new item with typed content asks before Escape, Back or the close button throw it away.
  const [discarding, setDiscarding] = useState(false)
  // What the form started from (a name searched, a copied item): only changes to it ask.
  const [baseline, setBaseline] = useState(() => ({
    name: texts.name.trim(),
    description: texts.description.trim(),
  }))
  // A Player's proposal or change asks before losing any edit, its starting draft included.
  const snapshot = () => JSON.stringify([draft, texts, suggested, amount])
  const [opened] = useState(snapshot)
  const dirty =
    unsaved ||
    (!dm && snapshot() !== opened) ||
    (!definition &&
      !initial &&
      (texts.name.trim() !== baseline.name || texts.description.trim() !== baseline.description))
  // The question opens after the key press that asked it: the same Escape would otherwise reach
  // the dialog's own Escape listener, added while the event was still travelling, and close it.
  // Where focus was when closing was asked, so "Keep editing" puts it back there.
  const resumeAt = useRef<HTMLElement | null>(null)
  const requestClose = () => {
    if (!dirty || pending) return onClose()
    resumeAt.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    void window.setTimeout(() => setDiscarding(true), 0)
  }
  const keepEditing = () => setDiscarding(false)
  useEffect(() => {
    if (discarding || !resumeAt.current) return
    // The trap focuses its first field when it turns back on; this runs after it.
    const timer = window.setTimeout(() => {
      resumeAt.current?.focus()
      resumeAt.current = null
    }, 0)
    return () => window.clearTimeout(timer)
  }, [discarding])
  const issue = draftIssue({ name: texts.name, properties: p })
  const diceInvalid = issue === 'dice'
  const valid = issue === null
  const shows = definition ?? storedPicture
  const stored: StoredPicture = {
    image_path: image === null ? null : (shows?.image_path ?? null),
    basic_key: shows?.basic_key ?? p.looks ?? null,
  }
  const otherLabel = t(other === 'en' ? 'items.language.en' : 'items.language.es')
  const giveBlock = dm && targets.length > 0 && (
    <fieldset className="plain-fieldset">
      <legend>
        <Text fw={600} size="sm">
          {t('inventory.forge.giveTo')}
        </Text>
        {!definition && (
          <Text size="sm" c="dimmed">
            {t('store.giveHint')}
          </Text>
        )}
      </legend>
      <div className="give-roster" role="group">
        {targets.map((target) => (
          <UnstyledButton
            key={target.id}
            type="button"
            aria-pressed={give.includes(target.id)}
            className="choice-key give-target"
            onClick={() =>
              setGive((current) =>
                current.includes(target.id)
                  ? current.filter((id) => id !== target.id)
                  : [...current, target.id],
              )
            }
          >
            {target.portrait}
            <span className="user-copy">{target.name}</span>
          </UnstyledButton>
        ))}
      </div>
    </fieldset>
  )
  // A preselected recipient ("New item for Arin") is shown first so the target is obvious.
  const giveFirst = Boolean(initialGive?.length)
  const container = p.container
  const free = Boolean(definition || initial)
  const stepNames = [
    t('forge.step.identity'),
    t('forge.step.rules'),
    t(dm ? 'forge.step.value' : change ? 'forge.step.weight' : 'forge.step.amount'),
  ]
  // A step that cannot be left yet says why beside the button that would leave it.
  const stepIssue = (index: number) =>
    index === 0 && !texts.name.trim()
      ? 'forge.nameNeeded'
      : index === 1 && diceInvalid
        ? 'inventory.forge.diceError'
        : null
  const blocker =
    [0, 1, 2]
      .slice(0, step + 1)
      .map(stepIssue)
      .find(Boolean) ?? null
  const reachable = (index: number) =>
    index <= step ||
    ((free || index <= visited) && [0, 1, 2].slice(0, index).every((at) => !stepIssue(at)))
  // A new step puts focus on its first field; a touch screen focuses the step itself instead, so
  // the keyboard does not cover the step for a field most items leave as it is.
  const goTo = (index: number) => {
    if (refusalJustSaid()) return
    setStep(index)
    setVisited((current) => Math.max(current, index))
    const touch = window.matchMedia('(pointer: coarse)').matches
    requestAnimationFrame(() =>
      document
        .querySelector<HTMLElement>(
          touch
            ? '.forge-step[aria-current="step"]'
            : `[data-forge-step="${index}"] :is(input:not([type="hidden"]), textarea)`,
        )
        ?.focus({ preventScroll: true }),
    )
  }
  // The modal's own autofocus acts once; every later way to start or back to the choice puts focus
  // on what it shows first.
  const shownPhase = useRef(phase)
  useEffect(() => {
    if (shownPhase.current === phase) return
    shownPhase.current = phase
    const frame = requestAnimationFrame(() => {
      const root = document.querySelector('.forge-modal')
      const target =
        phase === 'choose'
          ? root?.querySelector('.way-row')
          : phase === 'form'
            ? root?.querySelector('[data-forge-step] :is(input:not([type="hidden"]), textarea)')
            : phase === 'existing'
              ? root?.querySelector('[role="combobox"], input')
              : root?.querySelector('textarea')
      ;(target as HTMLElement | null)?.focus({ preventScroll: true })
    })
    return () => cancelAnimationFrame(frame)
  }, [phase])
  const save = () => {
    if (!valid || pending) return
    onSave(
      {
        ...draft,
        name: texts.name.trim(),
        description: texts.description,
        translations: joinTexts(texts, language),
        value_gp: dm ? draft.value_gp : null,
      },
      { characterIds: give, amount: amount ?? 1, suggestedGp: dm ? null : suggested },
    )
  }
  const languageName = (code: Language) =>
    t(code === 'en' ? 'forge.language.en' : 'forge.language.es')
  const ownFields = (
    <>
      <TextInput
        required
        data-autofocus
        maxLength={100}
        label={t('inventory.forge.name')}
        value={texts.name}
        onChange={(event) => setText({ name: event.currentTarget.value })}
      />
      <Textarea
        autosize
        minRows={4}
        maxRows={14}
        maxLength={dm ? descriptionLimit : proposalDescriptionLimit}
        label={t('inventory.forge.description')}
        value={texts.description}
        onChange={(event) => setText({ description: event.currentTarget.value })}
      />
    </>
  )
  // The second language: its fields read "Nombre" on screen under the language's heading and
  // carry the language in their accessible name.
  const otherFields = (
    <>
      <TextInput
        maxLength={100}
        lang={other}
        label={t('inventory.forge.name')}
        aria-label={t('items.language.name', { language: otherLabel })}
        value={texts.otherName}
        onChange={(event) => setText({ otherName: event.currentTarget.value })}
      />
      <Textarea
        autosize
        minRows={4}
        maxRows={14}
        maxLength={dm ? descriptionLimit : proposalDescriptionLimit}
        lang={other}
        label={t('inventory.forge.description')}
        aria-label={t('items.language.description', { language: otherLabel })}
        description={t('items.language.needsName')}
        inputWrapperOrder={['label', 'input', 'description', 'error']}
        value={texts.otherDescription}
        onChange={(event) => setText({ otherDescription: event.currentTarget.value })}
      />
    </>
  )
  const identity = (
    <Stack gap="lg">
      {phone ? (
        <Tabs
          value={languageTab}
          onChange={(next) => setLanguageTab((next as Language) ?? language)}
        >
          <Tabs.List grow className="forge-language-tabs">
            {[language, other].map((code) => {
              const named = code === language ? texts.name.trim() : texts.otherName.trim()
              return (
                <Tabs.Tab key={code} value={code} rightSection={named ? <Check size={14} /> : null}>
                  {languageName(code)}
                </Tabs.Tab>
              )
            })}
          </Tabs.List>
          <Tabs.Panel value={language} pt="md">
            <Stack gap="md">{ownFields}</Stack>
          </Tabs.Panel>
          <Tabs.Panel value={other} pt="md">
            <Stack gap="md">{otherFields}</Stack>
          </Tabs.Panel>
        </Tabs>
      ) : (
        <div className="forge-languages">
          <fieldset className="plain-fieldset forge-language">
            <legend>{languageName(language)}</legend>
            <Stack gap="md">{ownFields}</Stack>
          </fieldset>
          <fieldset className="plain-fieldset forge-language">
            <legend>{languageName(other)}</legend>
            <Stack gap="md">{otherFields}</Stack>
          </fieldset>
        </div>
      )}
      {media}
      {media && (
        <CopyArtPrompt
          subject={{
            kind: 'item',
            name: texts.name,
            traits: [draft.category, draft.rarity],
            details: texts.description,
          }}
        />
      )}
      {note}
    </Stack>
  )
  const rules = (
    <Stack gap="lg">
      <fieldset className="plain-fieldset">
        <legend>
          <Text fw={600} size="sm" mb={6}>
            {t('inventory.forge.category')}
          </Text>
        </legend>
        <div className="forge-category-grid">
          {itemCategories.map((category) => (
            <label key={category} className="choice-key">
              <input
                type="radio"
                className="forge-radio"
                name={`${id}-category`}
                value={category}
                checked={draft.category === category}
                onChange={() => {
                  setProps({ looks: undefined })
                  set({
                    category,
                    slot_kind: defaultSlot[category] ?? 'none',
                    // Keep a custom icon; otherwise follow the category mark.
                    icon:
                      draft.icon === 'package' || draft.icon === categoryIcons[draft.category]
                        ? categoryIcons[category]
                        : draft.icon,
                  })
                }}
              />
              <CategoryGlyph category={category} />
              <span>{t(`inventory.category.${category}`)}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset className="plain-fieldset">
        <legend>
          <Text fw={600} size="sm" mb={6}>
            {t('inventory.forge.rarity')}
          </Text>
        </legend>
        <div className="forge-rarity-row">
          {rarities.map((rarity) => (
            <label key={rarity} className="choice-key">
              <input
                type="radio"
                className="forge-radio"
                name={`${id}-rarity`}
                value={rarity}
                checked={draft.rarity === rarity}
                onChange={() => set({ rarity })}
              />
              <RarityMark rarity={rarity} />
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset className="plain-fieldset">
        <legend>
          <Text fw={600} size="sm" mb={6}>
            {t('inventory.forge.icon')}
          </Text>
        </legend>
        <div className="forge-icons" role="group">
          {iconKeys.map((icon) => (
            <UnstyledButton
              key={icon}
              type="button"
              aria-pressed={draft.icon === icon}
              aria-label={t('inventory.forge.iconLabel', {
                icon: t(`inventory.icon.${icon}` as 'inventory.icon.package'),
              })}
              className="choice-key"
              onClick={() => set({ icon })}
            >
              <ItemIcon icon={icon} size={24} />
            </UnstyledButton>
          ))}
        </div>
      </fieldset>
      <NativeSelect
        label={t('inventory.forge.slot')}
        value={draft.slot_kind}
        data={slotKinds.map((kind) => ({
          value: kind,
          label: t(`inventory.slotKind.${kind}`),
        }))}
        onChange={(event) => {
          set({ slot_kind: event.currentTarget.value as SlotKind })
          setProps({ looks: undefined })
        }}
      />
      {dm && !shows?.basic_key && (
        <LooksSelect
          campaignId={campaignId}
          item={draft}
          value={p.looks ?? null}
          onChange={(looks) => setProps({ looks: looks ?? undefined })}
        />
      )}
      {draft.category === 'armor' && (
        <fieldset className="plain-fieldset forge-props">
          <legend>
            <Text fw={600} size="sm" mb={6}>
              {t('forge.properties')}
            </Text>
          </legend>
          <SimpleGrid cols={{ base: 1, xs: 2 }} spacing="sm">
            <Stepper
              label={t('inventory.forge.armorBase')}
              min={0}
              max={30}
              value={p.base ?? 10}
              onChange={(value) => setProps({ base: value ?? undefined })}
            />
            <Stepper
              label={t('inventory.forge.acBonus')}
              min={-5}
              max={10}
              value={p.acBonus ?? 0}
              onChange={(value) => setProps({ acBonus: value ? value : undefined })}
            />
            <NativeSelect
              label={t('inventory.forge.dexCap')}
              value={p.dexCap === null || p.dexCap === undefined ? 'none' : String(p.dexCap)}
              data={[
                { value: 'none', label: t('inventory.forge.dexFull') },
                { value: '2', label: '+2' },
                { value: '0', label: t('inventory.forge.dexNone') },
              ]}
              onChange={(event) =>
                setProps({
                  dexCap:
                    event.currentTarget.value === 'none' ? null : Number(event.currentTarget.value),
                })
              }
            />
            <Checkbox
              label={t('inventory.card.stealth')}
              checked={p.stealthDisadvantage ?? false}
              onChange={(event) => setProps({ stealthDisadvantage: event.currentTarget.checked })}
            />
          </SimpleGrid>
        </fieldset>
      )}
      {draft.category === 'shield' && (
        <Stepper
          label={t('inventory.card.shield')}
          min={0}
          max={10}
          value={p.acBonus ?? 2}
          onChange={(value) => setProps({ acBonus: value ?? undefined })}
        />
      )}
      {draft.category === 'weapon' && (
        <fieldset className="plain-fieldset forge-props">
          <legend>
            <Text fw={600} size="sm" mb={6}>
              {t('forge.properties')}
            </Text>
          </legend>
          <SimpleGrid cols={{ base: 1, xs: 2 }} spacing="sm">
            <TextInput
              label={t('inventory.forge.dice')}
              placeholder="1d8"
              value={p.dice ?? ''}
              error={diceInvalid ? t('inventory.forge.diceError') : undefined}
              onChange={(event) => setProps({ dice: event.currentTarget.value || undefined })}
            />
            <NativeSelect
              label={t('inventory.forge.damageType')}
              value={p.damageType ?? 'slashing'}
              data={(['bludgeoning', 'piercing', 'slashing'] as const).map((type) => ({
                value: type,
                label: t(`inventory.damage.${type}`),
              }))}
              onChange={(event) =>
                setProps({
                  damageType: event.currentTarget.value as 'bludgeoning' | 'piercing' | 'slashing',
                })
              }
            />
            <Stepper
              label={t('inventory.forge.attackBonus')}
              min={-5}
              max={10}
              value={p.attackBonus ?? 0}
              onChange={(value) => setProps({ attackBonus: value ? value : undefined })}
            />
            <Stepper
              label={t('inventory.forge.damageBonus')}
              min={-5}
              max={10}
              value={p.damageBonus ?? 0}
              onChange={(value) => setProps({ damageBonus: value ? value : undefined })}
            />
            <Checkbox
              label={t('inventory.forge.finesse')}
              checked={p.finesse ?? false}
              onChange={(event) => setProps({ finesse: event.currentTarget.checked })}
            />
            <Checkbox
              label={t('inventory.forge.ranged')}
              checked={p.ranged ?? false}
              onChange={(event) => setProps({ ranged: event.currentTarget.checked })}
            />
          </SimpleGrid>
        </fieldset>
      )}
      {draft.category === 'consumable' && (
        <fieldset className="plain-fieldset forge-props">
          <legend>
            <Text fw={600} size="sm">
              {t('items.supplies.title')}
            </Text>
            <Text size="sm" c="dimmed">
              {t('items.supplies.hint')}
            </Text>
          </legend>
          <SimpleGrid cols={{ base: 1, xs: 2 }} spacing="sm" mt={6}>
            <Stepper
              label={t('items.supplies.rations')}
              min={0}
              max={100}
              step={0.5}
              decimalScale={1}
              value={p.rations ?? 0}
              onChange={(value) => setProps({ rations: value ? value : undefined })}
            />
            <Stepper
              label={t('items.supplies.water')}
              min={0}
              max={100}
              step={0.5}
              decimalScale={1}
              value={p.water ?? 0}
              onChange={(value) => setProps({ water: value ? value : undefined })}
            />
          </SimpleGrid>
        </fieldset>
      )}
      {draft.category === 'gear' && (
        <fieldset className="plain-fieldset forge-props">
          <legend className="visually-hidden-live">{t('items.container.title')}</legend>
          <Switch
            size="md"
            label={t('items.container.toggle')}
            description={t('items.container.hint')}
            checked={Boolean(container)}
            onChange={(event) =>
              setProps({
                container: event.currentTarget.checked
                  ? { capacityLb: 30, loadReductionPercent: 0 }
                  : undefined,
              })
            }
          />
          {container && (
            <SimpleGrid cols={{ base: 1, xs: 2 }} spacing="sm" mt="sm">
              <Stepper
                label={t(
                  unit === 'kg' ? 'items.container.capacityKg' : 'items.container.capacityLb',
                )}
                min={0}
                max={unit === 'kg' ? 5000 : 10000}
                step={unit === 'kg' ? 5 : 10}
                decimalScale={3}
                value={fromPounds(container.capacityLb, unit)}
                onChange={(value) =>
                  setProps({
                    container: { ...container, capacityLb: toPounds(value ?? 0, unit) },
                  })
                }
              />
              <Stepper
                label={t('items.container.reduction')}
                min={0}
                max={90}
                step={5}
                suffix=" %"
                value={container.loadReductionPercent}
                onChange={(value) =>
                  setProps({
                    container: { ...container, loadReductionPercent: Math.round(value ?? 0) },
                  })
                }
              />
            </SimpleGrid>
          )}
        </fieldset>
      )}
      {draft.slot_kind !== 'none' && draft.category !== 'armor' && draft.category !== 'shield' && (
        <fieldset className="plain-fieldset forge-props">
          <legend>
            <Text fw={600} size="sm" mb={6}>
              {t('inventory.forge.modifiers')}
            </Text>
          </legend>
          <SimpleGrid cols={{ base: 1, xs: 2 }} spacing="sm">
            <Stepper
              label={t('inventory.forge.acBonus')}
              min={-5}
              max={10}
              value={p.acBonus ?? 0}
              onChange={(value) => setProps({ acBonus: value ? value : undefined })}
            />
            <Stepper
              label={speedField.label(t('inventory.forge.speedBonus'))}
              min={fromFeet(-30, speedField.unit)}
              max={fromFeet(60, speedField.unit)}
              step={distanceStep(speedField.unit)}
              decimalScale={1}
              value={fromFeet(p.speedBonus ?? 0, speedField.unit)}
              refuse={(value) =>
                wholeFeet(value, speedField.unit) === null ? speedField.notWhole(value) : null
              }
              onChange={(value) =>
                setProps({ speedBonus: wholeFeet(value ?? 0, speedField.unit) || undefined })
              }
            />
          </SimpleGrid>
        </fieldset>
      )}
      {draft.category !== 'consumable' && (
        <MagicFields
          magic={p}
          weapon={draft.category === 'weapon'}
          onChange={(magic) => setProps(magic)}
        />
      )}
      {dm && (
        <CurseFields
          curse={p.curse}
          item={draft}
          known={Boolean(definition && !definition.properties.curse)}
          texts={[
            { language, description: texts.description },
            // A second language is kept only with its name.
            ...(texts.otherName.trim()
              ? [{ language: other, description: texts.otherDescription }]
              : []),
          ]}
          onChange={({ curse, descriptions: [description = '', second] }) => {
            setProps({ curse })
            setText({ description, ...(second !== undefined && { otherDescription: second }) })
          }}
        />
      )}
    </Stack>
  )
  const value = (
    <Stack gap="lg">
      {giveFirst && giveBlock}
      <SimpleGrid cols={{ base: 1, xs: 2 }} spacing="md">
        <WeightFields
          label={t('items.weight.each')}
          pounds={draft.weight_lb}
          onChange={(weight_lb) => set({ weight_lb })}
        />
        {dm ? (
          <GpInput
            withSteps
            label={t('inventory.forge.value')}
            placeholder={t('store.noValue')}
            value={draft.value_gp}
            onChange={(value_gp) => set({ value_gp })}
          />
        ) : (
          <GpInput
            withSteps
            label={t('items.propose.suggested')}
            description={t('items.propose.suggestedHint')}
            placeholder={t('items.propose.noSuggestion')}
            value={suggested}
            onChange={setSuggested}
          />
        )}
      </SimpleGrid>
      {!giveFirst && giveBlock}
      {(give.length > 0 || (!dm && !change) || amountLabel) && (
        <Stepper
          label={amountLabel ?? t(dm ? 'inventory.card.amount' : 'items.propose.quantity')}
          min={1}
          max={1000}
          required
          longPress
          value={amount}
          onChange={setAmount}
        />
      )}
    </Stack>
  )
  const submitText =
    submitLabel ??
    t(
      change
        ? 'items.change.send'
        : !dm
          ? 'items.propose.send'
          : definition
            ? 'inventory.forge.save'
            : 'inventory.forge.create',
    )
  const preview = (
    <ForgePreview
      draft={draft}
      name={texts.name}
      description={texts.description}
      priced={dm ? draft.value_gp : suggested === null ? undefined : suggested}
      image={image}
      stored={stored}
      large
    />
  )
  // Phones and narrow windows show the card as one row above the steps (container query).
  const compactPreview = (
    <ForgePreview
      draft={draft}
      name={texts.name}
      description={texts.description}
      priced={dm ? draft.value_gp : suggested === null ? undefined : suggested}
      image={image}
      stored={stored}
    />
  )
  const ways = (
    <Stack gap="sm">
      <Text fw={600}>{t('forge.start.title')}</Text>
      <WayRows>
        <WayRow
          autoFocus
          icon={<Plus size={24} aria-hidden="true" />}
          title={t('store.create.blank')}
          hint={t('forge.start.blankHint')}
          onClick={() => setPhase('form')}
        />
        <WayRow
          icon={<Copy size={22} aria-hidden="true" />}
          title={t('store.create.existing')}
          hint={t('forge.start.existingHint')}
          onClick={() => setPhase('existing')}
        />
        {lead && (
          <WayRow
            icon={<Sparkles size={22} aria-hidden="true" />}
            title={t('store.create.describe')}
            hint={t('forge.start.describeHint')}
            onClick={() => setPhase('describe')}
          />
        )}
      </WayRows>
    </Stack>
  )
  const backToWays = (
    <Button
      variant="subtle"
      w="fit-content"
      leftSection={<ArrowLeft size={16} aria-hidden="true" />}
      onClick={() => setPhase('choose')}
    >
      {t('forge.start.other')}
    </Button>
  )
  const steps = (
    <ol className="forge-steps" aria-label={t('forge.steps')}>
      {stepNames.map((name, index) => (
        <li key={name}>
          <UnstyledButton
            type="button"
            className="forge-step"
            aria-current={step === index ? 'step' : undefined}
            data-done={index < step || (free && index !== step) || undefined}
            disabled={!reachable(index)}
            onClick={() => goTo(index)}
          >
            <span className="forge-step-mark" aria-hidden="true">
              {index < visited && index !== step && !stepIssue(index) ? (
                <Check size={14} />
              ) : (
                index + 1
              )}
            </span>
            <span className="forge-step-name">{name}</span>
          </UnstyledButton>
        </li>
      ))}
    </ol>
  )
  const body =
    phase === 'choose' ? (
      ways
    ) : phase === 'existing' ? (
      <Stack gap="md">
        {backToWays}
        <StartingPoint
          campaignId={campaignId}
          autoFocus
          onPick={(item) => {
            const next = draftFrom(item, true)
            setDraft(next)
            const split = splitTexts(next, language)
            setTexts(split)
            setBaseline({ name: split.name.trim(), description: split.description.trim() })
            setPhase('form')
          }}
        />
      </Stack>
    ) : phase === 'describe' ? (
      <Stack gap="md">
        {backToWays}
        {lead}
      </Stack>
    ) : (
      <Stack gap="lg">
        {/* RYT-221: a Player's proposal offers the Forge above the form it fills. */}
        {!dm && lead}
        <div className="forge-compact-preview" data-phone={phone || undefined}>
          {compactPreview}
        </div>
        {steps}
        <div data-forge-step={step} key={step} className="forge-step-body">
          {step === 0 ? identity : step === 1 ? rules : value}
        </div>
      </Stack>
    )
  return (
    <>
      <Modal
        returnFocus={false}
        opened
        onClose={requestClose}
        closeOnEscape={!discarding}
        trapFocus={!discarding}
        closeOnClickOutside={!discarding}
        fullScreen={phone}
        size={phase === 'form' ? 920 : 560}
        title={
          title ??
          t(
            change
              ? 'items.change.title'
              : !dm
                ? 'items.propose.title'
                : definition
                  ? 'inventory.forge.editTitle'
                  : 'inventory.forge.title',
          )
        }
        closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
        className="forge-drawer"
        classNames={{ body: 'forge-modal-body', content: 'forge-modal' }}
      >
        {phase === 'form' ? (
          <form
            className="forge-form"
            onSubmit={(event) => {
              event.preventDefault()
              if (refusalJustSaid()) return
              // Enter in a field of a new item moves on; the last step, or an edit, saves.
              if (!free && step < 2) {
                if (!stepIssue(step)) goTo(step + 1)
                return
              }
              save()
            }}
          >
            <div className="forge-layout" data-aside={!phone || undefined}>
              {!phone && <div className="forge-aside">{preview}</div>}
              <div className="forge-main">{body}</div>
            </div>
            {phase === 'form' && (
              <div className="forge-dock">
                {error && (
                  <Alert color="red" role="alert" mb="xs">
                    {error}
                  </Alert>
                )}
                <div className="forge-dock-row">
                  {/* J3-19: a step that cannot be left says what is missing, beside the button. */}
                  <Text size="sm" c="dimmed" className="forge-dock-reason" aria-live="polite">
                    {blocker && !pending ? t(blocker as 'forge.nameNeeded') : ''}
                  </Text>
                  {step > 0 && (
                    <Button type="button" variant="default" onClick={() => goTo(step - 1)}>
                      {t('forge.previous')}
                    </Button>
                  )}
                  {step < 2 && (
                    // A new item's Next is the form's submit button, so Enter in a field moves on.
                    <Button
                      type={free ? 'button' : 'submit'}
                      variant={free ? 'default' : 'filled'}
                      aria-disabled={Boolean(stepIssue(step)) || undefined}
                      onClick={
                        free
                          ? () => {
                              if (!stepIssue(step)) goTo(step + 1)
                            }
                          : undefined
                      }
                    >
                      {t('forge.next')}
                    </Button>
                  )}
                  {(free || step === 2) && (
                    <Button
                      type="submit"
                      aria-disabled={pending || !valid}
                      aria-busy={pending}
                      leftSection={pending ? <Loader size={16} /> : undefined}
                      disabled={!valid && !pending}
                    >
                      {submitText}
                    </Button>
                  )}
                </div>
              </div>
            )}
          </form>
        ) : (
          // The ways to start hold their own forms (the Forge's description), so no form wraps
          // them: a nested form would submit this one.
          <div className="forge-main">{body}</div>
        )}
      </Modal>
      <Modal
        opened={discarding}
        onClose={keepEditing}
        title={t(change ? 'items.change.discardTitle' : 'forge.discardTitle')}
        closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
        returnFocus={false}
        centered
        // Above the forge it was asked from.
        zIndex={300}
      >
        <Stack gap="md">
          <Text>{t('forge.discardBody')}</Text>
          <Group justify="flex-end" gap="sm">
            <Button variant="subtle" data-autofocus onClick={keepEditing}>
              {t('forge.keepEditing')}
            </Button>
            <Button color="red" variant="light" onClick={onClose}>
              {t('forge.discard')}
            </Button>
          </Group>
        </Stack>
      </Modal>
    </>
  )
}
