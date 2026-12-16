import { useEffect, useRef } from 'react'
import { ActionIcon, Checkbox, Stack, Text, UnstyledButton } from '@mantine/core'
import { Eye, EyeOff, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Drawer } from '@/shared/ui/overlays'
import { ListSteps } from '@/shared/ui/list-steps'
import { usePhone } from '@/shared/ui/use-viewport'
import type { BasicItemDescriptions } from '../domain/basic-items'
import { packItemPreview, type ChoiceRow, type RowFate } from '../domain/pack-choice'
import type { ItemDifference } from '../domain/pack-items'
import { DiffList } from './change-diff'
import { useItemDiff } from './item-diff'
import { ItemReadout } from './item-readout'
import './catalogue.css'

/** The diff fields each kind of pack change covers ("details" is the rules as a whole). */
const covers: Record<ItemDifference, readonly string[]> = {
  name: ['name'],
  description: ['description'],
  weight: ['weight'],
  details: ['category', 'slot', 'rules'],
}

/**
 * The pack item sheet of the storeroom's "In the packs" view: the pack's version of the item
 * read-only, as the storeroom's item sheet shows it, with the pack it comes from; steps through
 * the list as it is filtered; for an item already in the storeroom whose pack changed, what the
 * pack changed. Its box is the row's box (nothing applies until the bar's Apply), and the item can
 * be hidden from here. A pane beside the table when the panel is wide, otherwise a bottom sheet on
 * phones and a side sheet from 48em.
 */
export function PackItemSheet({
  row,
  order,
  placement,
  pack,
  fate,
  changing,
  updating,
  busy,
  language,
  descriptions,
  onTick,
  onHide,
  onStep,
  onClose,
  onShowChanged,
}: {
  row: ChoiceRow
  /** The rows as the list shows them, in order, for the steps. */
  order: readonly { key: string; name: string }[]
  placement: 'pane' | 'sheet'
  pack: string
  /** What Apply will do with the row, as the row says it. */
  fate: RowFate
  changing: boolean
  updating: boolean
  busy: boolean
  language: 'en' | 'es'
  descriptions: Record<'en' | 'es', BasicItemDescriptions>
  onTick: (on: boolean) => void
  onHide: (hidden: boolean) => void
  onStep: (key: string) => void
  onClose: () => void
  /** Switches the list to "With changes", where the update is ticked. */
  onShowChanged: () => void
}) {
  const { t } = useTranslation()
  const phone = usePhone()
  const diff = useItemDiff()
  const title = useRef<HTMLHeadingElement>(null)
  const box = useRef<HTMLInputElement>(null)
  const toChanged = useRef(false)
  // The link to "With changes" goes away once the list switches: focus lands on the box it led to.
  useEffect(() => {
    if (!changing || !toChanged.current) return
    toChanged.current = false
    box.current?.focus()
  }, [changing])
  const item = packItemPreview(row, language, descriptions)
  const name = order.find((entry) => entry.key === row.key)?.name ?? item.name
  const selectable = !(row.hidden && !row.held)
  // The pane takes focus on its title when it opens, so the keys and a reader start on the item.
  useEffect(() => {
    if (placement === 'pane') title.current?.focus({ preventScroll: true })
  }, [placement])

  const kinds = new Set(row.differences.flatMap((difference) => covers[difference]))
  const changes =
    row.held && row.definition
      ? diff(row.definition, item).filter((line) => kinds.has(line.key))
      : []
  const steps = (
    <ListSteps
      items={order}
      current={row.key}
      go={onStep}
      scope=".pick-sheet"
      prefix="pick-steps"
      labels={{
        previous: (entry) => t('pick.steps.previous', { name: entry }),
        next: (entry) => t('pick.steps.next', { name: entry }),
        first: t('pick.steps.first'),
        last: t('pick.steps.last'),
        count: (at, total) => t('pick.steps.count', { at, total }),
        where: (entry, at, total) => t('pick.steps.where', { name: entry, at, total }),
      }}
    />
  )
  const checked = fate === 'stays' || fate === 'add'
  // The changes lead: they are why the DM opened a changed item.
  const changed = changes.length > 0 && (
    <section className="change-diff pick-sheet-diff" aria-labelledby="pick-sheet-diff">
      <Text fw={600} size="sm" id="pick-sheet-diff">
        {t('pick.sheet.diff')}
      </Text>
      <DiffList
        lines={changes}
        before={t('pick.sheet.diffBefore')}
        after={t('pick.sheet.diffAfter')}
      />
      {!changing && (
        <UnstyledButton
          className="quiet-link pick-sheet-changed"
          onClick={() => {
            toChanged.current = true
            onShowChanged()
          }}
        >
          {t('pick.sheet.seeChanged')}
        </UnstyledButton>
      )}
    </section>
  )
  // The decision: the bottom of a sheet, or the top of the pane, where it is in view when the
  // pane opens beside a table the page has not scrolled.
  const foot = (
    <div className="pick-sheet-foot">
      {selectable && (
        // The row's own box: it ticks the row and Apply in the bar does the rest; a pending
        // change says itself beside it, as the row does.
        <span className="pick-sheet-pick">
          <Checkbox
            ref={box}
            className="pick-sheet-box"
            size="md"
            label={t(changing ? 'pick.sheet.update' : 'pick.sheet.inStore')}
            checked={changing ? updating : checked}
            disabled={busy}
            onChange={(event) => onTick(event.currentTarget.checked)}
          />
          {!changing && (fate === 'add' || fate === 'out') && (
            <span className="pick-fate" data-fate={fate}>
              {t(`pick.fate.${fate}`)}
            </span>
          )}
        </span>
      )}
      <UnstyledButton
        className="quiet-link pick-sheet-hide"
        disabled={busy}
        onClick={() => onHide(!row.hidden)}
      >
        {row.hidden ? (
          <Eye size={16} aria-hidden="true" />
        ) : (
          <EyeOff size={16} aria-hidden="true" />
        )}
        {t(row.hidden ? 'pick.unhide' : row.held ? 'pick.sheet.hideHeld' : 'pick.hide')}
      </UnstyledButton>
    </div>
  )
  const body = (
    <Stack gap="md">
      {placement === 'pane' && foot}
      <ItemReadout
        item={item}
        size={placement === 'pane' || !phone ? 132 : 96}
        origin={pack}
        lead={changed}
      />
      {placement !== 'pane' && foot}
    </Stack>
  )

  if (placement === 'pane')
    return (
      <aside
        className="pick-sheet pick-pane"
        aria-labelledby="pick-pane-title"
        onKeyDown={(event) => {
          if (event.key !== 'Escape' || event.defaultPrevented) return
          event.preventDefault()
          onClose()
        }}
      >
        <div className="pick-pane-head">
          <h3
            ref={title}
            id="pick-pane-title"
            tabIndex={-1}
            className="item-sheet-title pick-pane-title user-copy"
          >
            {name}
          </h3>
          <ActionIcon variant="subtle" size={44} aria-label={t('common.close')} onClick={onClose}>
            <X size={20} aria-hidden="true" />
          </ActionIcon>
        </div>
        {steps}
        {body}
      </aside>
    )
  const props = {
    opened: true,
    onClose,
    returnFocus: false,
    title: name,
    closeButtonProps: { 'aria-label': t('common.close'), size: 44 },
    classNames: {
      content: 'pick-sheet',
      title: 'item-sheet-title user-copy',
      body: 'item-sheet-body',
    },
  } as const
  const content = (
    <>
      {steps}
      {body}
    </>
  )
  return phone ? (
    <Drawer {...props} position="bottom" size="auto">
      {content}
    </Drawer>
  ) : (
    <Drawer {...props} position="right" size={420}>
      {content}
    </Drawer>
  )
}
