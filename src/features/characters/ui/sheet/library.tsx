import { useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ActionIcon, Button, Stack, Switch, Tabs, Text, TextInput } from '@mantine/core'
import { Check, Plus, Search } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { GlossaryTerm, useClassName, useSrdLibrary } from '@/features/glossary'
import { addLibraryFeature } from '../../domain/progression'
import { slotsFor } from '../../domain/rules'
import {
  useClassCatalog,
  useClassDefName,
  useOriginCatalog,
  useOriginNames,
} from '../class-catalog'
import { featRef } from '../../domain/origin-catalog'
import type { PanelProps } from './panel-types'
import { BlockSheet } from './widgets'
import { SheetSelect } from './sheet-select'
import { packWhenShared } from '../../domain/pack-label'

export type LibraryTab = 'spells' | 'features' | 'feats'
/** Rows drawn at once; "Show more" adds as many again. */
const pageSize = 80
const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase()

/**
 * RYT-247: the library as a spell chooser for a character being created. Rows toggle a spell in
 * or out of the pick instead of adding it to the sheet; `room` refuses a spell of a level that is
 * full; `prepare` gives a Wizard's book a second toggle per spell. `bar` stays at the bottom.
 */
export type SpellChoice = {
  picked: (id: string) => boolean
  room: (level: number) => boolean
  toggle: (spell: { id: string; level: number }) => void
  suggested: ReadonlySet<string>
  prepare?: {
    prepared: (id: string) => boolean
    room: boolean
    toggle: (id: string) => void
  }
  bar: ReactNode
}

/** RYT-071: add SRD spells and class features from the glossary, filtered by class and level. */
export function LibraryPicker({
  opened,
  onClose,
  tab,
  onTab,
  props,
  alert,
  onExited,
}: {
  alert?: ReactNode
  opened: boolean
  onClose: () => void
  /** Called once the library has finished closing and left the page. */
  onExited?: () => void
  tab: LibraryTab
  onTab: (tab: LibraryTab) => void
  props: Pick<PanelProps, 'build' | 'level' | 'change' | 'pending'>
}) {
  const { t } = useTranslation()
  return (
    <BlockSheet
      opened={opened}
      onClose={onClose}
      title={t('panel.library')}
      alert={alert}
      className="library-sheet"
      onExited={onExited}
    >
      <LibraryContent tab={tab} onTab={onTab} props={props} />
    </BlockSheet>
  )
}

/** The library's search, filters and rows, for a sheet that draws its own overlay. */
export function LibraryContent({
  tab,
  onTab,
  props,
  choose,
}: {
  tab: LibraryTab
  onTab: (tab: LibraryTab) => void
  props: Pick<PanelProps, 'build' | 'level' | 'change' | 'pending'>
  choose?: SpellChoice
}) {
  const { t, i18n } = useTranslation()
  const library = useSrdLibrary()
  const catalog = useClassCatalog()
  const origins = useOriginCatalog()
  const originNames = useOriginNames()
  const className = useClassName()
  const defName = useClassDefName()
  const { build, level, change } = props
  const suggested = choose?.suggested
  // RYT-168: any class the campaign has (SRD or pack) filters by default.
  const ownClass = catalog?.classes.some((item) => item.key === build.classKey)
    ? build.classKey
    : null
  // Null until the player picks: the character's class, once the campaign's classes have loaded.
  const [picked, setPicked] = useState<string | null>(null)
  const classFilter = picked ?? ownClass ?? ''
  const setClassFilter = setPicked
  const [limit, setLimit] = useState(pageSize)
  const [anyLevel, setAnyLevel] = useState(false)
  const [query, setQuery] = useState('')
  const deferred = useDeferredValue(query)
  const slots = slotsFor(build.casterKind, level)
  const maxSpellLevel = slots.reduce((top, count, index) => (count > 0 ? index + 1 : top), 0)
  // Already on the sheet: linked entries by id, entries typed by hand by their name.
  const has = useMemo(() => {
    const items = [...build.spells, ...build.features]
    return {
      refs: new Set(items.map((item) => item.ref).filter(Boolean)),
      names: new Set(items.map((item) => plain(item.name))),
    }
  }, [build.spells, build.features])
  const rows = useMemo(() => {
    if (!library) return []
    const needle = plain(deferred.trim())
    const matches = (name: string) => !needle || plain(name).includes(needle)
    if (tab === 'spells')
      return library.spells
        .filter(
          (spell) =>
            matches(spell.name) &&
            (!classFilter || spell.classes.includes(classFilter)) &&
            (anyLevel || spell.level <= Math.max(maxSpellLevel, 0)),
        )
        .sort((a, b) => a.level - b.level || a.name.localeCompare(b.name))
        .map((spell) => ({
          id: spell.id,
          name: spell.name,
          level: spell.level,
          meta: [
            spell.level === 0
              ? t('glossary.spell.cantripShort')
              : t('glossary.spell.levelShort', { level: spell.level }),
            suggested?.has(spell.id) ? t('creation.kit.suggestedMark') : null,
          ]
            .filter(Boolean)
            .join(' · '),
          add: () =>
            change(
              (draft) => ({
                ...draft,
                build: {
                  ...draft.build,
                  spells: [
                    ...draft.build.spells,
                    {
                      id: `lib-${spell.id.slice(6)}`.slice(0, 40),
                      ref: spell.id,
                      name: spell.name,
                      level: spell.level,
                      concentration: spell.concentration,
                      ritual: spell.ritual,
                      prepared: false,
                      notes: '',
                    },
                  ].slice(0, 100),
                },
              }),
              'panel.added',
            ),
        }))
    if (tab === 'feats') {
      const feats = origins?.feats ?? []
      const featPack = packWhenShared(
        feats.filter((feat) => !feat.hidden),
        originNames.name,
        i18n.language,
      )
      return feats
        .filter((feat) => {
          const name = originNames.name(feat)
          return (
            !feat.hidden &&
            feat.key !== 'ability-score-improvement' &&
            matches(name) &&
            (anyLevel || (feat.level ?? 1) <= level)
          )
        })
        .sort((a, b) => originNames.name(a).localeCompare(originNames.name(b)))
        .map((feat) => {
          const name = originNames.name(feat)
          const ref = featRef(feat.key)
          const parts = [
            feat.level ? t('panel.levelShort', { level: feat.level }) : null,
            featPack(feat),
          ].filter(Boolean)
          return {
            id: ref,
            name,
            meta: parts.join(' · '),
            add: () =>
              change(
                (draft) => ({
                  ...draft,
                  build: {
                    ...draft.build,
                    features: [
                      ...draft.build.features,
                      {
                        id: `lib-feat-${feat.key}`.slice(0, 90),
                        name,
                        source: 'feat' as const,
                        description: '',
                        ref,
                        level: draft.level,
                      },
                    ].slice(0, 120),
                  },
                }),
                'panel.added',
              ),
          }
        })
    }
    return library.features
      .filter(
        (feature) =>
          matches(feature.name) &&
          (!classFilter || feature.classKey === classFilter) &&
          (anyLevel || feature.level <= level),
      )
      .sort((a, b) => a.level - b.level || a.name.localeCompare(b.name))
      .map((feature) => ({
        id: feature.id,
        name: feature.name,
        meta: feature.subclass
          ? `${t('panel.levelShort', { level: feature.level })}, ${className('subclass', feature.subclass)}`
          : t('panel.levelShort', { level: feature.level }),
        add: () =>
          change(
            (draft) => ({ ...draft, build: addLibraryFeature(draft.build, feature, draft.level) }),
            'panel.added',
          ),
      }))
  }, [
    library,
    origins,
    originNames,
    i18n.language,
    deferred,
    tab,
    classFilter,
    anyLevel,
    maxSpellLevel,
    level,
    change,
    t,
    className,
    suggested,
  ])
  const shown = rows.slice(0, limit)
  // "Show more" leaves with the last page: focus moves to the first row it added.
  const list = useRef<HTMLUListElement>(null)
  const [focusRow, setFocusRow] = useState<number | null>(null)
  useEffect(() => {
    if (focusRow === null) return
    // The row's add (or choose) button.
    list.current?.children[focusRow]?.querySelector<HTMLElement>('[data-row-action]')?.focus()
  }, [focusRow, limit])
  return (
    <Stack gap="sm">
      {!choose && (
        <Tabs
          className="sheet-tabs"
          value={tab}
          onChange={(value) => {
            setLimit(pageSize)
            onTab((value as LibraryTab) ?? 'spells')
          }}
        >
          <Tabs.List grow aria-label={t('panel.library')}>
            <Tabs.Tab value="spells">{t('glossary.tab.spell')}</Tabs.Tab>
            <Tabs.Tab value="features">{t('glossary.tab.feature')}</Tabs.Tab>
            <Tabs.Tab value="feats">{t('library.kind.feat')}</Tabs.Tab>
          </Tabs.List>
        </Tabs>
      )}
      <TextInput
        label={t('panel.search')}
        leftSection={<Search size={16} aria-hidden="true" />}
        value={query}
        onChange={(event) => {
          setLimit(pageSize)
          setQuery(event.currentTarget.value)
        }}
      />
      {tab !== 'feats' && (
        <SheetSelect
          inSheet
          label={t('glossary.filter.class')}
          data={[
            { value: '', label: t('glossary.feature.allClasses') },
            ...(catalog?.classes ?? []).map((item) => ({
              value: item.key,
              label: defName(item),
            })),
          ]}
          value={classFilter}
          onChange={(value) => {
            setLimit(pageSize)
            setClassFilter(value)
          }}
        />
      )}
      <Switch
        size="md"
        label={
          tab === 'spells'
            ? t('panel.anySpellLevel')
            : tab === 'feats'
              ? t('panel.anyFeatLevel')
              : t('panel.anyFeatureLevel')
        }
        checked={anyLevel}
        onChange={(event) => {
          setLimit(pageSize)
          setAnyLevel(event.currentTarget.checked)
        }}
      />
      <Text size="sm" c="dimmed" aria-live="polite">
        {library && (tab !== 'feats' || origins)
          ? t('panel.libraryCount', { count: rows.length })
          : t('glossary.loading')}
      </Text>
      {library && rows.length === 0 && classFilter && tab !== 'feats' && (
        <div className="library-empty" role="status">
          <Text size="sm">
            {t('panel.libraryNoneInClass', { class: t(`srd.class.${classFilter as 'bard'}`) })}
          </Text>
          <Button variant="light" onClick={() => setClassFilter('')}>
            {t('panel.libraryAllClasses')}
          </Button>
        </div>
      )}
      <ul className="library-list" ref={list}>
        {shown.map((row) =>
          choose && 'level' in row && typeof row.level === 'number' ? (
            <ChoiceRow key={row.id} row={{ ...row, level: row.level }} choose={choose} />
          ) : (
            <AddRow
              key={row.id}
              row={row}
              added={has.refs.has(row.id) || has.names.has(plain(row.name))}
              pending={props.pending}
            />
          ),
        )}
      </ul>
      {rows.length > shown.length && (
        <Button
          variant="default"
          fullWidth
          onClick={() => {
            setFocusRow(shown.length)
            setLimit((value) => value + pageSize)
          }}
        >
          {t('panel.showMore', { count: Math.min(pageSize, rows.length - shown.length) })}
        </Button>
      )}
      {choose?.bar}
    </Stack>
  )
}

function RowText({
  id,
  name,
  meta,
  term = true,
}: {
  id: string
  name: string
  meta: string
  /** The name links to its glossary entry; the creation's spell picker leaves it plain. */
  term?: boolean
}) {
  return (
    <div className="feature-main">
      <Text fw={600}>{term ? <GlossaryTerm id={id}>{name}</GlossaryTerm> : name}</Text>
      <Text size="sm" c="dimmed">
        {meta}
      </Text>
    </div>
  )
}

function AddRow({
  row,
  added,
  pending,
}: {
  row: { id: string; name: string; meta: string; add: () => void }
  added: boolean
  pending: boolean
}) {
  const { t } = useTranslation()
  return (
    <li className="library-row">
      <RowText name={row.name} id={row.id} meta={row.meta} />
      <ActionIcon
        data-row-action
        size={44}
        variant={added ? 'subtle' : 'light'}
        // aria-disabled keeps focus on the row once it is added.
        aria-disabled={added || pending || undefined}
        aria-label={
          added
            ? t('panel.alreadyAdded', { name: row.name })
            : t('panel.addNamed', { name: row.name })
        }
        onClick={() => !added && !pending && row.add()}
      >
        {added ? <Check size={18} aria-hidden="true" /> : <Plus size={18} aria-hidden="true" />}
      </ActionIcon>
    </li>
  )
}

/** A spell row of the chooser: in or out of the pick and, in a Wizard's book, prepared or not. */
function ChoiceRow({
  row,
  choose,
}: {
  row: { id: string; name: string; meta: string; level: number }
  choose: SpellChoice
}) {
  const { t } = useTranslation()
  const picked = choose.picked(row.id)
  const blocked = !picked && !choose.room(row.level)
  const prepare = row.level > 0 && picked ? choose.prepare : undefined
  const prepared = prepare?.prepared(row.id) ?? false
  return (
    <li className="library-row" data-picked={picked || undefined}>
      <RowText name={row.name} id={row.id} meta={row.meta} term={false} />
      <div className="library-row-actions">
        {prepare && (
          <Button
            variant="default"
            className="select-toggle"
            aria-pressed={prepared}
            aria-disabled={(!prepared && !prepare.room) || undefined}
            aria-label={t('creation.kit.prepareNamed', { name: row.name })}
            onClick={() => (prepared || prepare.room) && prepare.toggle(row.id)}
          >
            {t(prepared ? 'creation.kit.preparedState' : 'creation.kit.prepare')}
          </Button>
        )}
        <ActionIcon
          data-row-action
          size={44}
          variant="default"
          className="select-toggle"
          aria-pressed={picked}
          // aria-disabled keeps the row reachable: the bar says when a level is full.
          aria-disabled={blocked || undefined}
          aria-label={t('creation.kit.pickNamed', { name: row.name })}
          onClick={() => !blocked && choose.toggle({ id: row.id, level: row.level })}
        >
          {picked ? <Check size={18} aria-hidden="true" /> : <Plus size={18} aria-hidden="true" />}
        </ActionIcon>
      </div>
    </li>
  )
}
