import { useState, type ReactNode } from 'react'
import { Alert, Button, Group, Loader } from '@mantine/core'
import { Check, ChevronRight, Circle } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { Item, ItemGroup } from '@/shared/ui/kit/item'
import { Drawer, Modal } from '@/shared/ui/overlays'
import { usePhone } from '@/shared/ui/use-viewport'
import type { ClassDef } from '../../domain/class-catalog'
import { claimChoice, isFinalKitError, type KitErrorReason } from '../../domain/kit-review'
import type { MissingItem } from '../../domain/missing'
import { KitEquipmentSheet } from '../creation/kit-sheets'
import { StartingKitRows } from '../creation/starting-kit-step'
import { useGold, useKitReview } from '../creation/use-kit-review'
import type { SheetKit } from './use-sheet-kit'
import type { KitLine } from '../../domain/kit-line'
import { BackpackGlyph } from '@/shared/ui/glyphs/drawings/backpack'
import '@/shared/ui/page-card.css'
import './missing-card.css'

type Actions = {
  /** Where equipping happens: the character's inventory, on its equipment view. */
  inventoryHref: string
  /** Opens the spell library from a line, which the sheet remembers to put focus back after. */
  onLibrary: (kind: MissingItem['kind']) => void
  onOrigin: (() => void) | undefined
  onLevelUp: () => void
  levelUpLocked: boolean
  onKit: () => void
  kitBusy: boolean
}

/**
 * RYT-247 (S5 A): "Te falta", right under the name and hit points. Each line leads to where the
 * thing is done and leaves once it is; the card leaves when nothing is left.
 */
export function MissingCard({ items, actions }: { items: MissingItem[]; actions: Actions }) {
  const { t } = useTranslation()
  if (items.length === 0) return null
  return (
    <section className="missing-card page-card" aria-labelledby="missing-card-title">
      <div className="missing-card-head">
        <h2 id="missing-card-title" className="missing-card-title" tabIndex={-1}>
          {t('sheet.missing.title')}
        </h2>
      </div>
      <ItemGroup className="missing-lines">
        {items.map((item) => (
          <Item key={item.kind} role="listitem" className="missing-line-item">
            <MissingLine item={item} actions={actions} />
          </Item>
        ))}
      </ItemGroup>
      {actions.levelUpLocked && items.some((item) => item.kind === 'levelUp') && (
        <p id="missing-levelup-locked" className="missing-card-note">
          {t('levelUp.promptLocked')}
        </p>
      )}
    </section>
  )
}

function MissingLine({ item, actions }: { item: MissingItem; actions: Actions }) {
  const { t } = useTranslation()
  const body = (label: string) => (
    <>
      <Circle size={16} aria-hidden="true" className="missing-line-mark" />
      <span className="missing-line-text">{label}</span>
      <ChevronRight size={18} aria-hidden="true" className="missing-line-go" />
    </>
  )
  const button = (label: string, onClick: () => void, extra: Record<string, unknown> = {}) => (
    <button
      type="button"
      className="missing-line"
      data-kind={item.kind}
      onClick={onClick}
      {...extra}
    >
      {body(label)}
    </button>
  )
  switch (item.kind) {
    case 'levelUp':
      return button(
        t('sheet.missing.levelUp', { level: item.level }),
        () => !actions.levelUpLocked && actions.onLevelUp(),
        // The level up sheet gives focus back to the control with this mark when it closes.
        actions.levelUpLocked
          ? {
              'data-levelup-prompt-cta': true,
              'aria-disabled': true,
              'aria-describedby': 'missing-levelup-locked',
            }
          : { 'data-levelup-prompt-cta': true, 'aria-haspopup': 'dialog' },
      )
    case 'cantrips':
    case 'spells':
      return button(
        t(`sheet.missing.${item.kind}`, { count: item.count }),
        () => actions.onLibrary(item.kind),
        { 'aria-haspopup': 'dialog' },
      )
    case 'weapon':
      return item.via === 'kit' ? (
        button(t('sheet.missing.kit'), () => !actions.kitBusy && actions.onKit(), {
          'aria-busy': actions.kitBusy || undefined,
        })
      ) : (
        <Link className="missing-line" data-kind={item.kind} to={actions.inventoryHref}>
          {body(t('sheet.missing.weapon'))}
        </Link>
      )
    case 'origin':
      return actions.onOrigin ? (
        button(t('sheet.missing.origin'), actions.onOrigin)
      ) : (
        // While a save is on its way the line is plain text until editing can start again.
        <span className="missing-line" data-kind={item.kind} data-waiting>
          {body(t('sheet.missing.origin'))}
        </span>
      )
  }
}

const reasonKey = (reason: KitErrorReason) =>
  reason === 'granted' || reason === 'notNew' || reason === 'limit' || reason === 'noKit'
    ? (`sheet.kit.error.${reason}` as const)
    : isFinalKitError(reason)
      ? ('sheet.kit.error.refused' as const)
      : ('sheet.kit.error.retry' as const)

/**
 * RYT-247 (S7 A): the one line under the name, drawn from `kitLineState` and nothing else: why
 * the kit did not arrive (with "Pedirlo otra vez" when asking again can help, busy while it asks),
 * that the character is ready (with its gold and its load), or how many things are left (a button
 * to the "Te falta" card).
 */
export function QuietLine({
  name,
  line,
  busy,
  burdenHref,
  onRetry,
  onMissing,
}: {
  name: string
  line: KitLine
  /** The reader's claim is on its way (the retry button shows it). */
  busy: boolean
  /** Where the load meter is, or null where the reader cannot go. */
  burdenHref: string | null
  onRetry: (reason: KitErrorReason) => void
  onMissing: () => void
}) {
  const { t } = useTranslation()
  const gold = useGold()
  if (line.kind === 'trouble')
    return (
      <div tabIndex={-1} className="quiet-line" data-tone="warn" role="status">
        <BackpackGlyph size={20} aria-hidden="true" className="quiet-line-icon" />
        <span className="quiet-line-text">{t(reasonKey(line.reason))}</span>
        {line.retry && (
          // Never disabled while it asks (that would drop focus): busy, with a loading label.
          <Button
            variant="default"
            className="quiet-line-action"
            aria-busy={line.retry === 'busy' || undefined}
            aria-disabled={line.retry === 'busy' || undefined}
            leftSection={
              line.retry === 'busy' ? <Loader size={16} aria-hidden="true" /> : undefined
            }
            onClick={() => {
              if (line.retry === 'offer' && !busy) onRetry(line.reason)
            }}
          >
            {t(line.retry === 'busy' ? 'sheet.kit.retrying' : 'sheet.kit.retry')}
          </Button>
        )}
      </div>
    )
  if (line.kind === 'missing')
    return (
      <p className="quiet-line" role="status">
        <BackpackGlyph size={20} aria-hidden="true" className="quiet-line-icon" />
        <button type="button" className="quiet-line-link" onClick={onMissing}>
          {t('sheet.readyMissing', { count: line.count })}
        </button>
      </p>
    )
  if (line.kind === 'ready')
    return (
      <p tabIndex={-1} className="quiet-line" data-tone="ok" role="status">
        <Check size={18} aria-hidden="true" className="quiet-line-icon" />
        <strong className="user-copy">{t('sheet.ready', { name })}</strong>
        {line.gold ? (
          <span className="quiet-line-meta">
            {t('sheet.readyGold', { amount: gold.amount(line.gold) })}
          </span>
        ) : null}
        {line.encumbered &&
          (burdenHref ? (
            <Link to={burdenHref} className="quiet-line-burden">
              {t('sheet.readyBurdened')}
            </Link>
          ) : (
            <span className="quiet-line-burden">{t('sheet.readyBurdened')}</span>
          ))}
      </p>
    )
  // `nothing`, `reserved` (the slot holds the height) and `unchanged` (resolved by the sheet).
  return null
}

/** The tallest lines the slot may have to hold, drawn invisibly to give it their height. */
const ghostLines: KitLine[] = [
  { kind: 'trouble', reason: 'unavailable', retry: 'offer', focus: null },
  { kind: 'trouble', reason: 'limit', retry: null, focus: null },
  { kind: 'trouble', reason: 'notNew', retry: null, focus: null },
  { kind: 'ready', gold: 999.99, encumbered: true, focus: false },
  { kind: 'missing', count: 9, focus: false },
]

/**
 * The place of the line under the name. Once a line can come in this visit it holds, in one grid
 * cell, the line shown now and invisible copies of every line that may replace it, so the cell is
 * as tall as the tallest of them at the current text size and nothing under it moves when the
 * line changes. The copies are hidden from assistive technology, inert and carry no ids. Without
 * a line to come it takes no room.
 */
export function QuietSlot({
  reserve,
  name,
  burdenHref,
  children,
}: {
  reserve: boolean
  name: string
  burdenHref: string | null
  children: ReactNode
}) {
  return (
    <div className="quiet-slot" data-reserve={reserve || undefined}>
      <div className="quiet-now">{children}</div>
      {reserve &&
        ghostLines.map((line) => (
          <div key={JSON.stringify(line)} className="quiet-ghost" aria-hidden="true" inert>
            <QuietLine
              name={name}
              line={line}
              busy={false}
              burdenHref={burdenHref}
              onRetry={() => undefined}
              onMissing={() => undefined}
            />
          </div>
        ))}
    </div>
  )
}

/**
 * RYT-247 (L7): the starting equipment for a character that has none yet, from "Te falta": the
 * same rows and option sheet as creating, then one claim.
 */
export function KitClaimSheet({
  opened,
  onClose,
  name,
  classKey,
  backgroundKey,
  classDef,
  classLabel,
  backgroundLabel,
  kit,
}: {
  opened: boolean
  onClose: () => void
  name: string
  classKey: string | null
  backgroundKey: string | null
  classDef: ClassDef | null
  classLabel: string
  backgroundLabel: string
  kit: SheetKit
}) {
  const { t } = useTranslation()
  const phone = usePhone()
  const review = useKitReview({ classKey, backgroundKey, classDef })
  const [choosing, setChoosing] = useState(false)
  // Back from the option sheet, focus returns to the "Cambiar" that opened it.
  const [returned, setReturned] = useState(false)
  const leave = () => {
    setReturned(false)
    onClose()
  }
  const choice = review.selection ? claimChoice(review.selection) : null
  const error = kit.outcome && 'error' in kit.outcome ? kit.outcome.error : null
  const title = t('sheet.kit.reviewTitle', { name })
  const close = { 'aria-label': t('panel.close'), size: 44 } as const
  const content: ReactNode = (
    <div className="kit-claim">
      <StartingKitRows
        review={{ ...review, caster: false }}
        classLabel={classLabel}
        backgroundLabel={backgroundLabel}
        onEquipment={() => setChoosing(true)}
        onSpells={() => undefined}
        focusEquipment={returned}
      />
      {error && (
        <Alert color={isFinalKitError(error) ? 'yellow' : 'red'} role="alert">
          {t(reasonKey(error))}
        </Alert>
      )}
      <Group justify="flex-end" gap="xs" className="kit-claim-actions">
        <Button variant="default" onClick={leave}>
          {t('action.cancel')}
        </Button>
        {/* Busy while the claim is on its way, never disabled, so focus stays on it. */}
        <Button
          aria-busy={kit.busy || undefined}
          aria-disabled={!choice || kit.busy || undefined}
          leftSection={kit.busy ? <Loader size={16} aria-hidden="true" /> : undefined}
          onClick={() => {
            if (!choice || kit.busy) return
            void kit.claimNew(choice).then((granted) => granted && leave())
          }}
        >
          {t(kit.busy ? 'sheet.kit.retrying' : 'sheet.kit.claim')}
        </Button>
      </Group>
    </div>
  )
  const shown = opened && !choosing
  return (
    <>
      {phone ? (
        <Drawer
          opened={shown}
          onClose={leave}
          position="bottom"
          size="auto"
          title={<span className="block-sheet-title">{title}</span>}
          className="block-sheet"
          styles={{ content: { maxHeight: '88dvh' } }}
          closeButtonProps={close}
        >
          {content}
        </Drawer>
      ) : (
        <Modal
          opened={shown}
          onClose={leave}
          title={<span className="block-sheet-title">{title}</span>}
          size="lg"
          className="block-sheet"
          closeButtonProps={close}
        >
          {content}
        </Modal>
      )}
      {review.preview.data && review.selection && (
        <KitEquipmentSheet
          opened={opened && choosing}
          onClose={() => {
            setChoosing(false)
            setReturned(true)
          }}
          preview={review.preview.data}
          selection={review.selection}
          onChange={review.setSelection}
          classLabel={classLabel}
          backgroundLabel={backgroundLabel}
        />
      )}
    </>
  )
}
