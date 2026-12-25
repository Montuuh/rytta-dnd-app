import { useMemo, useState } from 'react'
import {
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
import { Balance } from './balance'
import { EmptyPanel } from './empty-panel'
import { ItemThing } from './item-thing'
import { categoryGlyphs } from './item-visuals'
import { LyingThing } from './lying-thing'
import { useWeightFormat } from './use-weight'
import { tabRow } from '@/shared/ui/tab-row'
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
  const [view, setViewState] = useState<SatchelView>(savedView)
  const setView = (next: SatchelView) => {
    setViewState(next)
    try {
      localStorage.setItem(viewKey, next)
    } catch {
      /* Still applies in memory. */
    }
  }
  const [filter, setFilter] = useState<ItemCategory | 'all'>('all')
  const [search, setSearch] = useState('')
  // J3-23: identical units read as one tile. The largest stack answers for the group (its card
  // acts on it); the tile shows the units of all of them.
  const loose = useMemo(() => {
    const groups = new Map<string, { stack: ItemStack; total: number }>()
    for (const stack of stacks) {
      if (stack.equipped_slot) continue
      const key = groupKey(stack)
      const group = groups.get(key)
      if (!group) groups.set(key, { stack, total: stack.quantity })
      else {
        group.total += stack.quantity
        if (stack.quantity > group.stack.quantity) group.stack = stack
      }
    }
    return [...groups.values()]
  }, [stacks])
  const present = new Set(loose.map(({ stack }) => definitions.get(stack.definition_id)?.category))
  const visible = useMemo(
    () =>
      loose.filter(({ stack }) => {
        const definition = definitions.get(stack.definition_id)
        if (!definition) return false
        if (filter !== 'all' && definition.category !== filter) return false
        const needle = search.trim().toLocaleLowerCase()
        return [
          definition.name,
          localizedName(definition, i18n.language),
          stack.custom_name ?? '',
        ].some((name) => name.toLocaleLowerCase().includes(needle))
      }),
    [loose, definitions, filter, search, i18n.language],
  )
  return (
    <div className="satchel-view">
      <Balance
        load={carriedLoad(stacks, definitions)}
        stacks={stacks}
        strength={strength}
        definitions={definitions}
      />
      <div className="satchel-tools">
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
        <TextInput
          className="satchel-search"
          aria-label={t('inventory.search')}
          placeholder={t('inventory.search')}
          leftSection={<Search size={16} aria-hidden="true" />}
          value={search}
          onChange={(event) => setSearch(event.currentTarget.value)}
        />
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
      {view === 'list' && loose.length > 0 && (
        <ul className="rows satchel-list" aria-label={t('inventory.view.satchel')}>
          {visible.map(({ stack, total }) => {
            const definition = definitions.get(stack.definition_id)!
            const name = stackName(stack, definition, i18n.language)
            const kind = [
              t(`inventory.category.${definition.category}`),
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
                    rarity: t(`inventory.rarity.${definition.rarity}`),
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
                  <RarityMark rarity={definition.rarity} iconOnly className="satchel-rarity" />
                </UnstyledButton>
              </li>
            )
          })}
          {canAdd && (
            <li className="rows-line">
              <UnstyledButton
                className="rows-press satchel-add-row"
                onClick={(event) => onAdd(event.currentTarget)}
              >
                <span className="rows-face" aria-hidden="true">
                  <Plus size={22} />
                </span>
                <span className="rows-name">{t('inventory.add')}</span>
              </UnstyledButton>
            </li>
          )}
        </ul>
      )}
      {view === 'grid' && loose.length > 0 && (
        <ul className="lying-grid satchel-grid wood" aria-label={t('inventory.view.satchel')}>
          {visible.map(({ stack, total }) => {
            const definition = definitions.get(stack.definition_id)!
            const name = stackName(stack, definition, i18n.language)
            return (
              <li key={groupKey(stack)}>
                <UnstyledButton
                  className="lying item-tile"
                  aria-label={t('inventory.tileLabel', {
                    name,
                    quantity: total,
                    rarity: t(`inventory.rarity.${definition.rarity}`),
                  })}
                  onClick={(event) => onOpen(stack, event.currentTarget)}
                >
                  <LyingThing
                    item={definition}
                    image={stackImage(stack, definition)}
                    name={name}
                    quantity={total}
                  />
                </UnstyledButton>
              </li>
            )
          })}
          {canAdd && (
            <li>
              <UnstyledButton className="lying" onClick={(event) => onAdd(event.currentTarget)}>
                <span className="lying-place" aria-hidden="true">
                  <Plus size={28} />
                </span>
                <span className="lying-name">{t('inventory.add')}</span>
              </UnstyledButton>
            </li>
          )}
        </ul>
      )}
      {loose.length === 0 && (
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
          {stacks.some((stack) => stack.equipped_slot)
            ? t('inventory.emptyEquipped')
            : canAdd
              ? t('inventory.emptyHelp')
              : t('inventory.emptyView')}
        </EmptyPanel>
      )}
      {loose.length > 0 && visible.length === 0 && (
        <Text c="dimmed" className="satchel-nothing">
          {t('inventory.noMatches')}
        </Text>
      )}
    </div>
  )
}
