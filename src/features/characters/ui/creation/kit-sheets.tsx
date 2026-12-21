import { useId, useMemo, useState, type ReactNode } from 'react'
import { Button, Text } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import { Drawer, Modal } from '@/shared/ui/overlays'
import { usePhone } from '@/shared/ui/use-viewport'
import {
  chooseOption,
  choosePick,
  isChoiceLine,
  spellRoom,
  toggleSpell,
  togglePrepared,
  type KitPreview,
  type KitSelection,
  type KitSide,
  type PreviewKit,
  type PreviewOption,
  type SpellPick,
  type SpellTargets,
} from '../../domain/kit-review'
import type { Build } from '../../domain/sheet'
import { LibraryContent, type LibraryTab } from '../sheet/library'
import { SheetLayer } from '../sheet/sheet-layer'
import { SheetSelect } from '../sheet/sheet-select'
import { useGold, useItemLine, useKitItemNames, useShortList } from './use-kit-review'
import './starting-kit.css'

/** A bottom sheet on a phone, a modal from tablet width, with Back and Escape closing it. */
function KitOverlay({
  opened,
  onClose,
  title,
  children,
}: {
  opened: boolean
  onClose: () => void
  title: string
  children: ReactNode
}) {
  const { t } = useTranslation()
  const phone = usePhone()
  const heading = <span className="block-sheet-title">{title}</span>
  const close = { 'aria-label': t('panel.close'), size: 44 } as const
  const body = <SheetLayer.Provider value={true}>{children}</SheetLayer.Provider>
  return phone ? (
    <Drawer
      opened={opened}
      onClose={onClose}
      position="bottom"
      size="auto"
      title={heading}
      className="block-sheet"
      styles={{ content: { maxHeight: '88dvh' } }}
      closeButtonProps={close}
    >
      {body}
    </Drawer>
  ) : (
    <Modal
      opened={opened}
      onClose={onClose}
      title={heading}
      size="lg"
      className="block-sheet"
      closeButtonProps={close}
    >
      {body}
    </Modal>
  )
}

const lineLabels = ['instrument', 'holySymbol', 'tool', 'gamingSet'] as const
const lineLabel = (id: string) =>
  (lineLabels as readonly string[]).includes(id)
    ? (`creation.kit.line.${id as (typeof lineLabels)[number]}` as const)
    : ('creation.kit.line.other' as const)

/** RYT-247: the options of the class's and the background's kits, and the open picks. */
export function KitEquipmentSheet({
  opened,
  onClose,
  preview,
  selection,
  onChange,
  classLabel,
  backgroundLabel,
}: {
  opened: boolean
  onClose: () => void
  preview: KitPreview
  selection: KitSelection
  onChange: (selection: KitSelection) => void
  classLabel: string
  backgroundLabel: string
}) {
  const { t } = useTranslation()
  return (
    <KitOverlay opened={opened} onClose={onClose} title={t('creation.kit.sheetEquipment')}>
      <SideOptions
        side="class"
        title={t('creation.kit.classSide', { name: classLabel })}
        kit={preview.class}
        empty={t('creation.kit.noClassKit')}
        preview={preview}
        selection={selection}
        onChange={onChange}
      />
      <SideOptions
        side="background"
        title={t('creation.kit.backgroundSide', { name: backgroundLabel })}
        kit={preview.background}
        empty={t('creation.kit.noKit')}
        preview={preview}
        selection={selection}
        onChange={onChange}
      />
      <Button fullWidth className="kit-sheet-done" onClick={onClose}>
        {t('creation.kit.done')}
      </Button>
    </KitOverlay>
  )
}

function SideOptions({
  side,
  title,
  kit,
  empty,
  preview,
  selection,
  onChange,
}: {
  side: KitSide
  title: string
  kit: PreviewKit | null
  empty: string
  preview: KitPreview
  selection: KitSelection
  onChange: (selection: KitSelection) => void
}) {
  const { t } = useTranslation()
  const group = useId()
  const names = useKitItemNames(preview)
  const chosen = selection[side]
  const option = kit?.options.find((item) => item.id === chosen?.option)
  const withItems = kit?.options.filter((item) => item.items.length > 0).length ?? 0
  const gold = useGold()
  return (
    <section className="kit-side" aria-labelledby={`${group}-title`}>
      <h3 id={`${group}-title`} className="kit-side-title">
        {title}
      </h3>
      {!kit ? (
        <Text c="dimmed">{empty}</Text>
      ) : (
        <div className="kit-cards" role="radiogroup" aria-labelledby={`${group}-title`}>
          {kit.options.map((item) => (
            <KitCard
              key={item.id}
              name={`${group}-${side}`}
              preview={preview}
              option={item}
              // Titled by what it holds; the letter stays only to tell two equipment options apart.
              title={
                item.items.length === 0
                  ? t('creation.kit.optionGold', { amount: gold(item.gold) })
                  : t(
                      side === 'class'
                        ? 'creation.kit.optionClass'
                        : 'creation.kit.optionBackground',
                    )
              }
              mark={item.items.length > 0 && withItems > 1 ? item.id : null}
              picks={chosen?.option === item.id ? chosen.picks : {}}
              checked={chosen?.option === item.id}
              onSelect={() => onChange(chooseOption(preview, selection, side, item.id))}
            />
          ))}
        </div>
      )}
      {option?.items.filter(isChoiceLine).map((line) => (
        <SheetSelect
          key={line.id}
          label={t(lineLabel(line.id))}
          value={chosen?.picks[line.id] ?? line.default}
          data={line.choose.map((ref) => ({
            value: ref,
            label: line.available_refs.includes(ref)
              ? names.name(ref)
              : t('creation.kit.notHere', { name: names.name(ref) }),
          }))}
          onChange={(ref) => onChange(choosePick(preview, selection, side, line.id, ref))}
        />
      ))}
    </section>
  )
}

function KitCard({
  name,
  preview,
  option,
  title,
  mark,
  picks,
  checked,
  onSelect,
}: {
  name: string
  preview: KitPreview
  option: PreviewOption
  title: string
  mark: string | null
  picks: Readonly<Record<string, string>>
  checked: boolean
  onSelect: () => void
}) {
  const { t } = useTranslation()
  const gold = useGold()
  const itemLine = useItemLine(preview)
  const shortList = useShortList()
  const names = useKitItemNames(preview)
  const items = option.items.map((line) => {
    const ref = isChoiceLine(line) ? (picks[line.id] ?? line.default) : line.ref
    const available = isChoiceLine(line) ? line.available_refs.includes(ref) : line.available
    return { ref, qty: line.qty, available }
  })
  const missing = items.filter((item) => !item.available)
  const id = useId()
  return (
    <label className="kit-card" data-checked={checked || undefined}>
      <input
        type="radio"
        name={name}
        className="creation-door-input"
        checked={checked}
        onChange={onSelect}
        aria-labelledby={`${id}-title`}
        aria-describedby={missing.length ? `${id}-meta ${id}-missing` : `${id}-meta`}
      />
      <span className="kit-radio" aria-hidden="true" />
      <span className="kit-card-text">
        <span id={`${id}-title`} className="kit-card-title">
          {title}
          {mark && <span className="kit-card-mark"> {mark}</span>}
        </span>
        <span id={`${id}-meta`} className="kit-card-meta">
          {items.length === 0 ? t('creation.kit.goldToSpend') : items.map(itemLine).join(', ')}
        </span>
        {items.length > 0 && (
          <span className="kit-card-gold">
            {t('creation.kit.plusGold', { amount: gold(option.gold) })}
          </span>
        )}
        {missing.length > 0 && (
          <span id={`${id}-missing`} className="kit-card-meta">
            {t('creation.kit.missing', {
              count: missing.length,
              list: shortList(missing.map((item) => names.name(item.ref))),
            })}
          </span>
        )}
      </span>
    </label>
  )
}

/** RYT-247: the class's spells to swap the suggested ones, counted against what level 1 allows. */
export function KitSpellSheet({
  opened,
  onClose,
  build,
  pick,
  targets,
  suggested,
  onChange,
}: {
  opened: boolean
  onClose: () => void
  build: Build
  pick: SpellPick
  targets: SpellTargets
  suggested: ReadonlySet<string>
  onChange: (pick: SpellPick) => void
}) {
  const { t } = useTranslation()
  const [tab, setTab] = useState<LibraryTab>('spells')
  const props = useMemo(
    () => ({ build, level: 1, change: () => undefined, pending: false }),
    [build],
  )
  const book = targets.spellbook > 0
  const counts = [
    targets.cantrips === null
      ? t('creation.kit.counter.cantripsAny', { count: pick.cantrips.length })
      : targets.cantrips > 0
        ? t('creation.kit.counter.cantrips', {
            count: pick.cantrips.length,
            total: targets.cantrips,
          })
        : null,
    book
      ? t('creation.kit.counter.book', { count: pick.spells.length, total: targets.spellbook })
      : targets.prepared > 0
        ? t('creation.kit.counter.spells', { count: pick.spells.length, total: targets.prepared })
        : null,
    book
      ? t('creation.kit.counter.prepared', {
          count: pick.prepared.length,
          total: targets.prepared,
        })
      : null,
  ].filter(Boolean)
  // The hint only when nothing more fits anywhere: every counted list is full (the book's prepared
  // spells too), so it never shows while a slot is still free.
  const lists = [
    targets.cantrips !== 0 ? !spellRoom(pick, 0, targets) : null,
    targets.prepared > 0 ? !spellRoom(pick, 1, targets) : null,
    book ? pick.prepared.length >= targets.prepared : null,
  ].filter((value): value is boolean => value !== null)
  const full = lists.length > 0 && lists.every(Boolean)
  return (
    <KitOverlay opened={opened} onClose={onClose} title={t('creation.kit.sheetSpells')}>
      <LibraryContent
        tab={tab}
        onTab={setTab}
        props={props}
        choose={{
          picked: (id) => pick.cantrips.includes(id) || pick.spells.includes(id),
          room: (level) => spellRoom(pick, level, targets),
          toggle: (spell) => onChange(toggleSpell(pick, spell, targets)),
          suggested,
          prepare: book
            ? {
                prepared: (id) => pick.prepared.includes(id),
                room: pick.prepared.length < targets.prepared,
                toggle: (id) => onChange(togglePrepared(pick, id, targets)),
              }
            : undefined,
          bar: (
            <div className="kit-spell-bar">
              <div className="kit-spell-count" aria-live="polite">
                <strong>{counts.join(' · ')}</strong>
                {full && <span className="kit-spell-hint">{t('creation.kit.fullHint')}</span>}
              </div>
              <Button onClick={onClose}>{t('creation.kit.done')}</Button>
            </div>
          ),
        }}
      />
    </KitOverlay>
  )
}
