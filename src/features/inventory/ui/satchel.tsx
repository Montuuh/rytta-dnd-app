import { useId, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  ActionIcon,
  Button,
  SegmentedControl,
  Text,
  TextInput,
  UnstyledButton,
  VisuallyHidden,
} from '@mantine/core'
import { LayoutGrid, List, Plus, Search } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { localizedName } from '@/shared/lib/translations'
import { SackGlyph } from '@/shared/ui/glyphs/drawings/sack'
import { QuantityTag } from '@/shared/ui/quantity-tag'
import { RarityMark } from '@/shared/ui/rarity-mark'
import { groupKey, stackImage, stackName } from '../domain/copy'
import { carriedLoad } from '../domain/encumbrance'
import {
  itemCategories,
  unitPounds,
  type ItemCategory,
  type ItemDefinition,
  type ItemStack,
} from '../domain/item'
import { satchelGroups, type SatchelGroup } from '../domain/satchel'
import { isSealed, rarityWord } from '../domain/secrets'
import { Balance } from './balance'
import { EmptyPanel } from './empty-panel'
import { ItemThing } from './item-thing'
import { categoryGlyphs } from './item-visuals'
import { LyingThing } from './lying-thing'
import { useWeightFormat } from './use-weight'
import { tabRow } from '@/shared/ui/tab-row'
import { usePhone } from '@/shared/ui/use-viewport'
import '@/shared/ui/rows.css'
import '@/shared/ui/wood.css'
import './satchel.css'

type SatchelView = 'grid' | 'list'
const viewKey = 'rytta-satchel-view'
function savedView(): SatchelView {
  try {
    return localStorage.getItem(viewKey) === 'list' ? 'list' : 'grid'
  } catch {
    return 'grid'
  }
}

/**
 * RYT-292 (M1): what a character carries, things first. The load takes one line and the search an icon;
 * the things lie in piles by what one does with them, and what is worn is here too, in its own.
 */
export function Satchel({
  stacks,
  definitions,
  strength,
  canAdd,
  onOpen,
  onAdd,
}: {
  stacks: ItemStack[]
  definitions: Map<string, ItemDefinition>
  strength: number
  canAdd: boolean
  onOpen: (stack: ItemStack, target: HTMLElement) => void
  onAdd: (target: HTMLElement) => void
}) {
  const { t, i18n } = useTranslation()
  const { format } = useWeightFormat()
  const findId = useId()
  const phone = usePhone()
  const [view, setViewState] = useState<SatchelView>(savedView)
  const setView = (next: SatchelView) => {
    setViewState(next)
    try {
      localStorage.setItem(viewKey, next)
    } catch {
      /* Still applies in memory. */
    }
  }
  const [finding, setFinding] = useState(false)
  const field = useRef<HTMLInputElement>(null)
  const [filter, setFilter] = useState<ItemCategory | 'all'>('all')
  const [search, setSearch] = useState('')
  const all = useMemo(() => satchelGroups(stacks, definitions), [stacks, definitions])
  const present = new Set(
    all.flatMap(({ piles }) =>
      piles.map(({ stack }) => definitions.get(stack.definition_id)!.category),
    ),
  )
  const needle = finding ? search.trim().toLocaleLowerCase() : ''
  const only = finding ? filter : 'all'
  const groups = all
    .map(({ group, piles }) => ({
      group,
      piles: piles.filter(({ stack }) => {
        const definition = definitions.get(stack.definition_id)!
        if (only !== 'all' && definition.category !== only) return false
        return [
          definition.name,
          localizedName(definition, i18n.language),
          stack.custom_name ?? '',
        ].some((name) => name.toLocaleLowerCase().includes(needle))
      }),
    }))
    .filter(({ piles }) => piles.length > 0)
  const empty = all.length === 0

  const tools = (
    <div className="satchel-tools">
      {canAdd && (
        <ActionIcon
          variant="default"
          size={44}
          aria-label={t('inventory.add')}
          title={t('inventory.add')}
          onClick={(event) => onAdd(event.currentTarget)}
        >
          <Plus size={20} aria-hidden="true" />
        </ActionIcon>
      )}
      <ActionIcon
        variant="default"
        size={44}
        aria-label={t('satchel.find')}
        title={t('satchel.find')}
        aria-expanded={finding}
        aria-controls={findId}
        onClick={() => {
          setFinding(!finding)
          if (!finding) requestAnimationFrame(() => field.current?.focus())
        }}
      >
        <Search size={18} aria-hidden="true" />
      </ActionIcon>
      <SegmentedControl
        className="store-view"
        aria-label={t('satchel.view')}
        value={view}
        onChange={(next) => setView(next as SatchelView)}
        data={[
          {
            value: 'grid',
            label: (
              <span className="view-option" title={t('store.viewGrid')}>
                <LayoutGrid size={18} aria-hidden="true" />
                <VisuallyHidden>{t('store.viewGrid')}</VisuallyHidden>
              </span>
            ),
          },
          {
            value: 'list',
            label: (
              <span className="view-option" title={t('store.viewList')}>
                <List size={18} aria-hidden="true" />
                <VisuallyHidden>{t('store.viewList')}</VisuallyHidden>
              </span>
            ),
          },
        ]}
      />
    </div>
  )

  const tile = (stack: ItemStack, total: number): ReactNode => {
    const definition = definitions.get(stack.definition_id)!
    const name = stackName(stack, definition, i18n.language)
    return (
      <li key={groupKey(stack)}>
        <UnstyledButton
          className="lying item-tile"
          aria-label={t('inventory.tileLabel', {
            name,
            quantity: total,
            rarity: t(rarityWord(definition)),
          })}
          onClick={(event) => onOpen(stack, event.currentTarget)}
        >
          <LyingThing
            item={definition}
            image={stackImage(stack, definition)}
            name={name}
            quantity={total}
            small={phone}
          />
        </UnstyledButton>
      </li>
    )
  }
  const line = (stack: ItemStack, total: number): ReactNode => {
    const definition = definitions.get(stack.definition_id)!
    const name = stackName(stack, definition, i18n.language)
    const kind = [
      stack.equipped_slot
        ? t(`inventory.slot.${stack.equipped_slot}`)
        : t(`inventory.category.${definition.category}`),
      ...(unitPounds(definition) > 0 ? [format(unitPounds(definition) * total)] : []),
    ].join(' · ')
    return (
      <li key={groupKey(stack)} className="rows-line store-row">
        <UnstyledButton
          className="rows-press"
          aria-label={t('inventory.rowLabel', {
            name,
            kind,
            quantity: total,
            rarity: t(rarityWord(definition)),
          })}
          onClick={(event) => onOpen(stack, event.currentTarget)}
        >
          <span className="rows-face">
            <ItemThing item={definition} image={stackImage(stack, definition)} size={48} />
          </span>
          <span className="rows-words">
            <span className="rows-name user-copy">{name}</span>
            <span className="rows-note">{kind}</span>
          </span>
          <QuantityTag value={total} />
          <RarityMark
            rarity={definition.rarity}
            sealed={isSealed(definition)}
            iconOnly
            className="satchel-rarity"
          />
        </UnstyledButton>
      </li>
    )
  }
  const find = (
    <div id={findId} hidden={!finding} className="satchel-find">
      <TextInput
        ref={field}
        className="satchel-search"
        aria-label={t('inventory.search')}
        placeholder={t('inventory.search')}
        leftSection={<Search size={16} aria-hidden="true" />}
        value={search}
        onChange={(event) => setSearch(event.currentTarget.value)}
      />
      <div ref={tabRow} className="key-strip" role="group" aria-label={t('inventory.filter')}>
        {(['all', ...itemCategories] as const)
          .filter((category) => category === 'all' || present.has(category))
          .map((category) => {
            const Icon = category === 'all' ? SackGlyph : categoryGlyphs[category]
            return (
              <UnstyledButton
                key={category}
                aria-pressed={filter === category}
                onClick={() => setFilter(category)}
              >
                <Icon size={20} aria-hidden="true" />
                <span>{t(`inventory.category.${category}`)}</span>
              </UnstyledButton>
            )
          })}
      </div>
    </div>
  )
  const titleId = (group: SatchelGroup) => `${findId}-${group}`

  return (
    <div className="satchel-view">
      <Balance
        load={carriedLoad(stacks, definitions)}
        stacks={stacks}
        strength={strength}
        definitions={definitions}
      />
      {empty ? (
        <EmptyPanel
          art="satchel"
          title={t('inventory.empty')}
          action={
            canAdd ? (
              <Button
                leftSection={<Plus size={16} aria-hidden="true" />}
                onClick={(event) => onAdd(event.currentTarget)}
              >
                {t('inventory.add')}
              </Button>
            ) : undefined
          }
        >
          {canAdd ? t('inventory.emptyHelp') : t('inventory.emptyView')}
        </EmptyPanel>
      ) : (
        <>
          {/* One head for the first pile, whichever it is or if none is left: the field that is being
              written in stays the same one. */}
          <div className="satchel-head">
            {groups[0] ? (
              <h2 id={titleId(groups[0].group)}>{t(`satchel.group.${groups[0].group}`)}</h2>
            ) : (
              <Text c="dimmed" className="satchel-nothing" role="status">
                {t('inventory.noMatches')}
              </Text>
            )}
            {tools}
            {find}
          </div>
          {groups.map(({ group, piles }, at) => (
            <section key={group} aria-labelledby={titleId(group)}>
              {at > 0 && (
                <div className="satchel-head">
                  <h2 id={titleId(group)}>{t(`satchel.group.${group}`)}</h2>
                </div>
              )}
              {view === 'list' ? (
                <ul className="rows satchel-list" aria-labelledby={titleId(group)}>
                  {piles.map(({ stack, total }) => line(stack, total))}
                </ul>
              ) : (
                <ul className="lying-grid satchel-grid wood" aria-labelledby={titleId(group)}>
                  {piles.map(({ stack, total }) => tile(stack, total))}
                </ul>
              )}
            </section>
          ))}
        </>
      )}
    </div>
  )
}
