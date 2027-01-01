import { useEffect, useId, useLayoutEffect, useRef, useState, type ComponentProps } from 'react'
import { UnstyledButton } from '@mantine/core'
import { ChevronDown } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useCampaign } from '@/features/campaigns'
import { Stepper, type InventoryPage } from '@/features/inventory'
import { holdSecondTap } from '@/shared/ui/use-second-tap'
import { useStashAction } from '../api'
import { thingName } from '../domain/things'
import { withCount } from './format'
import { Waiting } from '@/shared/ui/waiting'
import { ActButton, WriteFailure } from './parts'
import { SackGlyph } from '@/shared/ui/glyphs/drawings/sack'
import './stash.css'

type Props = ComponentProps<NonNullable<ComponentProps<typeof InventoryPage>['stash']>['Leave']>

/**
 * RYT-265 (G1): "Dejar en el alijo" in the sheet of something of yours. One unit goes at once; with
 * more, or with a note the group will read, the row opens and asks first.
 */
export function LeaveRow({
  stack,
  definition,
  characterId,
  disabled,
  open,
  onOpenChange,
  onHeld,
  onGone,
  onLeft,
}: Props) {
  const { t, i18n } = useTranslation()
  const campaign = useCampaign()
  const writer = useStashAction(campaign.id)
  const id = useId()
  const body = useRef<HTMLDivElement>(null)
  const [wanted, setWanted] = useState<number | null>(1)
  const amount = Math.min(wanted ?? 1, stack.quantity)
  const asks = stack.quantity > 1 || stack.notes.trim() !== ''
  const name = thingName({ definition, custom_name: stack.custom_name }, i18n.language)
  const leave = (quantity: number) =>
    writer.send(
      { kind: 'leave', characterId, lines: [{ item_id: stack.id, quantity }] },
      (answer) =>
        onLeft(
          t('stash.left', { item: withCount(name, answer.quantity ?? quantity) }),
          quantity >= stack.quantity,
        ),
    )
  // It left the satchel some other way: its card goes too, and says it.
  const gone = useRef(onGone)
  useLayoutEffect(() => {
    gone.current = onGone
  })
  const missing = writer.reason === 'gone' ? t('stash.notLoose', { name }) : null
  useEffect(() => {
    if (missing) gone.current(missing)
  }, [missing])
  // The card holds what it shows while this is on its way or not known.
  const held = writer.pending ? 'sent' : writer.held ? 'lost' : null
  const tell = useRef(onHeld)
  useLayoutEffect(() => {
    tell.current = onHeld
  })
  useLayoutEffect(() => {
    tell.current(held)
    return () => tell.current(null)
  }, [held])
  // The card holds the second tap as it opens. This row only as it opens itself, and as it goes: it
  // may load later than the card, under a finger that is already on something else.
  const shown = useRef(open)
  useLayoutEffect(() => {
    if (shown.current === open) return
    shown.current = open
    holdSecondTap()
  }, [open])
  useLayoutEffect(() => holdSecondTap, [])
  useEffect(() => {
    if (!open) return
    const first =
      body.current?.querySelector<HTMLElement>('input') ?? body.current?.querySelector('button')
    first?.focus()
    body.current?.scrollIntoView({ block: 'nearest' })
  }, [open])
  const lost = writer.reason === 'lost'
  const busy = writer.pending || (disabled && !lost)
  return (
    <div className="item-card-discard stash-leave">
      <UnstyledButton
        className="item-card-disclosure"
        aria-expanded={asks ? open : undefined}
        aria-controls={asks ? id : undefined}
        aria-disabled={busy || (asks && lost) || undefined}
        onClick={() => {
          if (busy) return
          if (asks) {
            if (!lost) onOpenChange(!open)
          } else if (lost) writer.retry()
          else leave(1)
        }}
      >
        <SackGlyph size={22} aria-hidden="true" />
        <span className="item-card-disclosure-word">
          {!asks && writer.pending
            ? t('stash.leaving')
            : !asks && lost
              ? t('common.retry')
              : t('stash.leave')}
        </span>
        {asks && <ChevronDown size={18} aria-hidden="true" className="item-card-chevron" />}
      </UnstyledButton>
      {asks && (
        <div id={id} ref={body} hidden={!open} className="item-card-discard-body">
          {stack.quantity > 1 && (
            <Stepper
              label={t('stash.amount')}
              min={1}
              max={stack.quantity}
              required
              longPress
              disabled={writer.held}
              value={amount}
              maxMessage={t('stash.haveOnly', { count: stack.quantity })}
              onChange={setWanted}
            />
          )}
          {stack.notes.trim() !== '' && <p className="stash-line">{t('stash.noteGoes')}</p>}
          <ActButton
            writer={writer}
            kind="leave"
            busy={t('stash.leaving')}
            blocked={disabled}
            variant="default"
            onAct={() => leave(amount)}
          >
            {stack.quantity > 1 ? t('stash.leaveSome', { n: amount }) : t('stash.leave')}
          </ActButton>
        </div>
      )}
      <WriteFailure writer={writer} />
      {writer.pending && <Waiting />}
    </div>
  )
}
