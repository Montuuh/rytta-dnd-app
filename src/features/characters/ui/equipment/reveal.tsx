import { useEffect, useMemo, useRef, useState } from 'react'
import { Button, Modal } from '@mantine/core'
import { useReducedMotion } from '@mantine/hooks'
import { useQuery } from '@tanstack/react-query'
import { Skull } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/features/auth'
import {
  BrokenSeal,
  CurseNote,
  inventoryQuery,
  ItemThing,
  useInventoryAction,
  withoutCurse,
  type ItemStack,
  type Reveal,
} from '@/features/inventory'
import { localizedDescription, localizedName } from '@/shared/lib/translations'
import { focusWhenReady } from '@/shared/ui/focus-when-ready'
import { ModalRoot } from '@/shared/ui/overlays'
import { sheetQuery } from '../../api'
import { numberChanges, wornNumbers } from '../../domain/equipment-numbers'
import { attunementOf } from '../../domain/worn'
import { Changes } from './changes'
import { useWornText } from './worn-text'
import './reveal.css'

/**
 * RYT-293 (I4, C1): the moment something is found out, for its Player alone: the seal breaks, what it is and what it
 * changes, or the curse that has begun to act. It comes by itself and is told once.
 */
export function RevealDialog({
  campaignId,
  reveal,
  onDone,
}: {
  campaignId: string
  reveal: Reveal
  onDone: () => void
}) {
  const { t, i18n } = useTranslation()
  const { state } = useAuth()
  const reduce = useReducedMotion()
  const userId = state.user!.id
  const inventory = useQuery(inventoryQuery(userId, campaignId, reveal.character_id))
  const sheet = useQuery(sheetQuery(userId, campaignId, reveal.character_id))
  const action = useInventoryAction(campaignId)
  const { gives } = useWornText()
  const [asked, setAsked] = useState(false)
  // It came over something: the keyboard goes back there, or to what is open in its place.
  const [from] = useState(() => document.activeElement)
  const close = () => {
    onDone()
    focusWhenReady(() =>
      from instanceof HTMLElement && from.isConnected && from !== document.body
        ? from
        : [...document.querySelectorAll<HTMLElement>('[role="dialog"]:not(.reveal)')]
            .at(-1)
            ?.querySelector<HTMLElement>('button'),
    )
  }
  const first = useRef<HTMLButtonElement>(null)
  const stacks = inventory.data?.stacks
  const definitions = useMemo(
    () => new Map((inventory.data?.definitions ?? []).map((one) => [one.id, one])),
    [inventory.data?.definitions],
  )
  const stack = stacks?.find((one) => one.id === reveal.item_id)
  // What it was found to be, whatever it has become since.
  const item = definitions.get(reveal.now_id)
  const row = sheet.data?.sheet
  // With it on, as what it seemed and as what it is.
  const changes = useMemo(() => {
    if (!stacks || !stack?.equipped_slot || !item || !row?.build) return []
    const wearer = {
      build: row.build,
      level: row.level,
      maxHp: row.max_hp,
      equipmentHp: row.equipment_hp,
    }
    const as = (definition: string) =>
      stacks.map((one): ItemStack =>
        one.id === stack.id ? { ...one, definition_id: definition } : one,
      )
    return numberChanges(
      wornNumbers(wearer, as(reveal.was.id), definitions),
      wornNumbers(wearer, as(item.id), definitions),
    )
  }, [definitions, item, reveal.was.id, row, stack, stacks])
  // The satchel at hand may be from before. Read again and still without it, there is nothing to tell.
  const { refetch } = inventory
  const missing = !item && inventory.isSuccess
  const again = useRef(false)
  useEffect(() => {
    if (!missing || again.current) return
    again.current = true
    void refetch().then(({ data }) => {
      if (!data?.definitions.some((one) => one.id === reveal.now_id)) onDone()
    })
  }, [missing, refetch, reveal.now_id, onDone])
  useEffect(() => {
    if (item) first.current?.focus({ preventScroll: true })
  }, [item, asked])
  if (!item) return null
  const was = localizedName(reveal.was, i18n.language)
  const name = localizedName(item, i18n.language)
  const cursed = reveal.layer === 'curse'
  const given = gives({ definition: item })
  const text = withoutCurse(localizedDescription(item, i18n.language))
  const asks =
    !cursed &&
    !asked &&
    stack?.definition_id === item.id &&
    item.properties.attunement &&
    attunementOf(stacks!, item.id) === null
  const wrong =
    action.isError &&
    t(
      action.error.message === 'attunementFull'
        ? 'worn.error.full'
        : action.error.message === 'stale'
          ? 'inventory.error.stale'
          : 'inventory.error.unavailable',
    )
  return (
    <ModalRoot
      opened
      onClose={close}
      // It is told once: a press that was for something else must not take it away.
      closeOnClickOutside={false}
      centered
      size="sm"
      transitionProps={reduce ? { duration: 0 } : { transition: 'pop' }}
      returnFocus={false}
      classNames={{ content: 'reveal', body: 'reveal-body' }}
    >
      <Modal.Overlay />
      <Modal.Content>
        <Modal.Body>
          {cursed ? (
            <Skull className="reveal-skull" strokeWidth={1.6} aria-hidden="true" />
          ) : (
            <span className="reveal-thing">
              <ItemThing item={item} print />
              <BrokenSeal />
            </span>
          )}
          {/* What does not fit is read here: the way out stays in sight. */}
          <div className="reveal-words" role="group" aria-label={name} tabIndex={0}>
            <Modal.Title className="reveal-title user-copy">{name}</Modal.Title>
            <p className="reveal-was user-copy">
              {cursed ? t('secret.reveal.cursed') : t('secret.reveal.now', { was })}
            </p>
            {cursed ? (
              <CurseNote item={item} titled={false} />
            ) : given.length > 0 ? (
              <p className="reveal-gives">{given.join(' · ')}</p>
            ) : (
              text && <p className="reveal-text user-copy preserve-lines">{text}</p>
            )}
            {!cursed && <Changes changes={changes} />}
          </div>
          <p role="status" className="reveal-was">
            {asked && t('worn.attune.asked', { name })}
          </p>
          <p role="alert" className="reveal-wrong">
            {wrong}
          </p>
          <div className="reveal-acts">
            {asks && (
              <Button
                size="md"
                fullWidth
                data-autofocus
                ref={first}
                aria-disabled={action.isPending || undefined}
                onClick={() =>
                  !action.isPending &&
                  action.mutate(
                    {
                      kind: 'attune',
                      itemId: stack!.id,
                      expectedRevision: stack!.revision,
                      step: 'ask',
                    },
                    { onSuccess: () => setAsked(true) },
                  )
                }
              >
                {t('worn.attune.ask')}
              </Button>
            )}
            <Button
              size="md"
              fullWidth
              variant={asks ? 'default' : 'filled'}
              data-autofocus={asks ? undefined : true}
              ref={asks ? undefined : first}
              onClick={close}
            >
              {t(asks ? 'secret.reveal.keep' : 'common.close')}
            </Button>
          </div>
        </Modal.Body>
      </Modal.Content>
    </ModalRoot>
  )
}
