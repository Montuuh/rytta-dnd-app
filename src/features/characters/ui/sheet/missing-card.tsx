import { useState, type ReactNode } from 'react'
import { Alert, Button, Group } from '@mantine/core'
import { Check, ChevronRight, Circle, Backpack } from 'lucide-react'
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
import { kitTrouble, retryOffered, type Created, type SheetKit } from './use-sheet-kit'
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
    <section className="missing-card" aria-labelledby="missing-card-title">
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
 * RYT-247 (S7 A): one quiet line under the name. When the kit did not arrive it says why and, if
 * asking again can help, offers that; this shows on every visit until it is settled. Otherwise,
 * once after creating (or after a claim from the sheet): "<name> está listo" with the gold it
 * brought (and that it goes slowed by its load, when it does), or how many things are left, as a
 * button that takes the reader to the "Te falta" card.
 */
export function QuietLine({
  name,
  created,
  missing,
  kit,
  burdened,
  onMissing,
}: {
  name: string
  /** What the creation left in the router state; null on any later visit. */
  created: Created
  missing: number
  kit: SheetKit
  /** Load slows the character: where its load meter is, or null where the reader cannot go. */
  burdened: { href: string | null } | null
  onMissing: () => void
}) {
  const { t } = useTranslation()
  const gold = useGold()
  const trouble = kitTrouble(kit, created)
  if (trouble)
    return (
      <div tabIndex={-1} className="quiet-line" data-tone="warn" role="status">
        <Backpack size={18} aria-hidden="true" className="quiet-line-icon" />
        <span className="quiet-line-text">{t(reasonKey(trouble))}</span>
        {retryOffered(kit, created) && (
          <Button
            variant="default"
            className="quiet-line-action"
            loading={kit.busy}
            onClick={() => void kit.retry()}
          >
            {t('sheet.kit.retry')}
          </Button>
        )}
      </div>
    )
  const outcome = kit.outcome
  const arrived = outcome && 'kit' in outcome ? outcome.kit.gold : null
  if (!created && arrived === null) return null
  if (missing > 0)
    return (
      <p className="quiet-line" role="status">
        <Backpack size={18} aria-hidden="true" className="quiet-line-icon" />
        <button type="button" className="quiet-line-link" onClick={onMissing}>
          {t('sheet.readyMissing', { count: missing })}
        </button>
      </p>
    )
  const coins = arrived ?? created?.gold ?? null
  return (
    <p tabIndex={-1} className="quiet-line" data-tone="ok" role="status">
      <Check size={18} aria-hidden="true" className="quiet-line-icon" />
      <strong className="user-copy">{t('sheet.ready', { name })}</strong>
      {coins ? (
        <span className="quiet-line-meta">
          {t('sheet.readyGold', { amount: gold.amount(coins) })}
        </span>
      ) : null}
      {burdened &&
        (burdened.href ? (
          <Link to={burdened.href} className="quiet-line-burden">
            {t('sheet.readyBurdened')}
          </Link>
        ) : (
          <span className="quiet-line-burden">{t('sheet.readyBurdened')}</span>
        ))}
    </p>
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
        <Button
          loading={kit.busy}
          aria-disabled={!choice || undefined}
          onClick={() => {
            if (!choice || kit.busy) return
            void kit.claimNew(choice).then((granted) => granted && leave())
          }}
        >
          {t('sheet.kit.claim')}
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
