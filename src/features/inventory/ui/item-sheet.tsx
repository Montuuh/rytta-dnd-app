import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ActionIcon, Alert, Button, Menu, Stack, Text } from '@mantine/core'
import { useQuery } from '@tanstack/react-query'
import {
  ArrowLeft,
  Bookmark,
  BookmarkCheck,
  Ellipsis,
  GitMerge,
  Pencil,
  SmartphoneNfc,
  Trash2,
  Users,
  X,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/features/auth'
import { Drawer } from '@/shared/ui/overlays'
import { ignoreSecondTap } from '@/shared/ui/second-tap'
import { packImageOptions } from '@/shared/api/pack-images'
import { itemPaintingUrl } from '@/shared/ui/art-url'
import { usePackImagePath } from '@/shared/ui/pack-images-context'
import { PinSlot } from '@/shared/ui/pin-slot'
import { paintingSource, useShow, type ShowSource } from '@/shared/ui/show-context'
import { usePhone } from '@/shared/ui/use-viewport'
import { itemImageQuery, lootPeopleQuery, useLootDelivery } from '../api'
import type { ItemDefinition } from '../domain/item'
import { lootFailures, mostUnits } from '../domain/loot-lines'
import { OneDestination, toStash } from './destinations'
import { ItemReadout } from './item-readout'
import { NoCharacters } from './no-characters'
import { useBaseChoice } from './use-base-choice'
import { SeemsLine } from './seems-line'
import { useSecretChoice } from './use-secret-choice'
import { useItemText } from './item-text'
import { Stepper } from './stepper'
import { GiftGlyph } from '@/shared/ui/glyphs/drawings/gift'
import { ShopGlyph } from '@/shared/ui/glyphs/drawings/shop'
import { LoadError } from '@/shared/ui/load-error'
import './item-sheet.css'

/**
 * The item sheet of the storeroom: the item read-only, then in one row Give, Edit and a ⋯ menu
 * with the rest. Give swaps the sheet to a short step (quantity, then the stash or one character)
 * and sends the existing distribute operation for that one item; the page says the result.
 * RYT-206: a pane beside the list when the panel is wide enough (`placement="pane"`), otherwise a
 * bottom sheet on phones and a side sheet from 48em. Either way it shows the picture large, both
 * names, the rarity, the description, the properties, the weight and the price.
 */
export function ItemSheet({
  campaignId,
  item,
  placement = 'sheet',
  onClose,
  onEdit,
  onShop,
  onMerge,
  onDelete,
  onTemplate,
  onShare,
  onGiven,
  reference,
}: {
  campaignId: string
  item: ItemDefinition
  placement?: 'pane' | 'sheet'
  onClose: () => void
  onEdit: () => void
  onShop: () => void
  onMerge: () => void
  onDelete: () => void
  onTemplate: () => void
  /** "Share among several": the loot view opens with this item already in it. */
  onShare: () => void
  /** The item reached the character or the stash, by its name: the page leaves its status line and
   * the sheet closes, unless another item took its place meanwhile. */
  onGiven: (receiver: string, quantity: number, onScreen: boolean) => void
  /** RYT-209: the DM's reference price and rarity check, composed by the page (shown after the figures). */
  reference?: ReactNode
}) {
  const { t } = useTranslation()
  const { state } = useAuth()
  const phone = usePhone()
  const text = useItemText()
  const roster = useQuery(lootPeopleQuery(state.user!.id, campaignId))
  const delivery = useLootDelivery<{ quantity: number; target: string; receiver: string }>(
    campaignId,
    `gift:${item.id}`,
  )
  const { held } = delivery
  const [step, setStep] = useState<'read' | 'give'>(held ? 'give' : 'read')
  const [quantity, setQuantity] = useState<number | null>(held?.quantity ?? 1)
  const [chosen, setChosen] = useState<string | null>(held?.target ?? null)
  const onScreen = useRef(false)
  useEffect(() => {
    onScreen.current = true
    ignoreSecondTap()
    return () => {
      onScreen.current = false
    }
  }, [])
  const goTo = (next: 'read' | 'give') => {
    ignoreSecondTap()
    setStep(next)
  }
  const focused = useRef(false)
  const failureLine = useRef<HTMLDivElement>(null)
  // The pressed button went busy and dropped focus: the failure is where the keyboard is, and
  // Retry is the next stop.
  const { failedAt } = delivery
  useEffect(() => {
    if (failedAt) failureLine.current?.focus()
  }, [failedAt])
  // RYT-291: what is given of a magic weapon without a type is the one it is.
  const base = useBaseChoice(campaignId)
  const [made, setMade] = useState<ItemDefinition | null>(null)
  const gift = made ?? item
  const secret = useSecretChoice(campaignId, gift)
  const [disguised, setDisguised] = useState<{ face: string; item: ItemDefinition } | null>(null)
  const [unmade, setUnmade] = useState<'addItem.error' | 'secret.error.curseText' | null>(null)
  const name = text.nameOf(step === 'give' ? gift : item)
  const characters = roster.data ?? []
  // Exactly one character: nothing to choose, so it is already chosen.
  const target = chosen ?? (characters.length === 1 ? characters[0]!.id : null)
  const character = characters.find((entry) => entry.id === target)
  const receiver = held?.receiver ?? (target === toStash ? t('loot.theStash') : character?.name)

  // The give step puts focus on the chosen character, else on the first one, once they are there.
  useEffect(() => {
    if (step !== 'give' || focused.current || !roster.data?.length) return
    focused.current = true
    requestAnimationFrame(() =>
      document
        .querySelector<HTMLElement>('.give-chars input:checked, .give-chars input')
        ?.focus({ preventScroll: true }),
    )
  }, [step, roster.data])
  // Nobody to give to: the Give button that had focus is gone, so Back takes it and focus stays in
  // the sheet.
  const nobody = roster.data?.length === 0
  useEffect(() => {
    if (step !== 'give' || !nobody) return
    const frame = requestAnimationFrame(() =>
      document.querySelector<HTMLElement>('.item-sheet-back')?.focus({ preventScroll: true }),
    )
    return () => cancelAnimationFrame(frame)
  }, [step, nobody])

  const give = async () => {
    if (!receiver || !target) return
    // RYT-293: what goes unidentified is given as what it seems. A retry gives the same one.
    const face = `${gift.id} ${JSON.stringify(secret.face)}`
    let sent = disguised?.face === face ? disguised.item : null
    setUnmade(null)
    if (!sent)
      try {
        sent = await secret.resolve(gift)
        setDisguised({ face, item: sent })
      } catch (error) {
        return setUnmade(
          (error as Error).message === 'curseText' ? 'secret.error.curseText' : 'addItem.error',
        )
      }
    const units = { definition_id: sent.id, quantity: quantity ?? 1, revision: sent.revision }
    const allocations = [
      character ? { character_id: character.id, ...units } : { stash: true as const, ...units },
    ]
    const screen = { quantity: quantity ?? 1, target, receiver }
    if (!(await delivery.send({ allocations, name: null }, screen))) return
    if (onScreen.current) ignoreSecondTap()
    onGiven(receiver, quantity ?? 1, onScreen.current)
  }
  const failure = delivery.failure ? lootFailures[delivery.failure] : null
  // On its way, or without an answer: what was sent is what there is until it is known.
  const locked = delivery.pending || delivery.failure === 'lost'
  const close = () => {
    if (!delivery.busy()) onClose()
  }
  const backToItem = () => {
    delivery.edited()
    goTo('read')
    // The Give button is where the user was: focus returns to it once the item is back.
    requestAnimationFrame(() => document.querySelector<HTMLElement>('.item-sheet-give')?.focus())
  }

  const show = useItemShow(item, name)
  // In the pane, Give, Edit and ··· lead, so they are in view without scrolling (RYT-206 m3). Give has
  // a row of its own; the rest share the one under it.
  const actions = (
    <div className="item-sheet-actions">
      {base.dialog}
      <Button
        size="md"
        className="item-sheet-give"
        leftSection={<GiftGlyph size={20} aria-hidden="true" />}
        onClick={() =>
          void base.resolve(item).then((chosenItem) => {
            if (!chosenItem) return
            setMade(chosenItem)
            goTo('give')
          })
        }
      >
        {t('store.give')}
      </Button>
      <div className="item-sheet-more">
        {show && (
          <Button
            size="md"
            variant="default"
            leftSection={<SmartphoneNfc size={18} aria-hidden="true" />}
            onClick={show}
          >
            {t('showing.show')}
          </Button>
        )}
        <Button
          size="md"
          variant="default"
          leftSection={<Pencil size={18} aria-hidden="true" />}
          onClick={onEdit}
        >
          {t('catalogue.edit')}
        </Button>
        <PinSlot kind="item" id={item.id} name={name} look="mark" />
        <Menu position="top-end" withinPortal zIndex={400}>
          <Menu.Target>
            <ActionIcon
              variant="default"
              size={44}
              aria-label={t('store.moreFor', { name })}
              title={t('common.moreActions')}
            >
              <Ellipsis size={20} aria-hidden="true" />
            </ActionIcon>
          </Menu.Target>
          <Menu.Dropdown>
            {(item.origin !== 'player' || item.value_gp !== null) && (
              <Menu.Item leftSection={<ShopGlyph size={20} aria-hidden="true" />} onClick={onShop}>
                {t('catalogue.addToShop')}
              </Menu.Item>
            )}
            <Menu.Item
              leftSection={
                item.is_template ? (
                  <BookmarkCheck size={18} aria-hidden="true" />
                ) : (
                  <Bookmark size={18} aria-hidden="true" />
                )
              }
              onClick={onTemplate}
            >
              {t(item.is_template ? 'items.template.remove' : 'items.template.add')}
            </Menu.Item>
            <Menu.Item leftSection={<GitMerge size={18} aria-hidden="true" />} onClick={onMerge}>
              {t('items.merge.open')}
            </Menu.Item>
            <Menu.Divider />
            <Menu.Item
              color="var(--danger)"
              leftSection={<Trash2 size={18} aria-hidden="true" />}
              onClick={onDelete}
            >
              {t('store.delete')}
            </Menu.Item>
          </Menu.Dropdown>
        </Menu>
      </div>
    </div>
  )
  const read = (
    <Stack gap="md">
      {placement === 'pane' && actions}
      <ItemReadout item={item} />
      <SeemsLine campaignId={campaignId} item={item} />
      {reference}
      {placement !== 'pane' && actions}
    </Stack>
  )

  const giving =
    roster.data?.length === 0 && !locked ? (
      <Stack gap="md">
        <BackToItem onBack={backToItem} />
        <NoCharacters campaignId={campaignId} />
      </Stack>
    ) : (
      <Stack gap="md">
        <BackToItem onBack={backToItem} disabled={locked} />
        <Stepper
          label={t('inventory.card.amount')}
          value={quantity}
          min={1}
          max={mostUnits}
          required
          disabled={locked}
          onChange={(next) => {
            delivery.edited()
            setQuantity(next)
          }}
        />
        {roster.isPending && <Text role="status">{t('common.loading')}</Text>}
        {roster.isError && (
          <LoadError look="line" error={roster.error} onRetry={() => void roster.refetch()} />
        )}
        {characters.length > 0 && (
          <div className="give-chars">
            <OneDestination
              campaignId={campaignId}
              people={characters}
              value={target}
              label={t('store.giveWho')}
              disabled={locked}
              onChange={(next) => {
                delivery.edited()
                setChosen(next)
              }}
            />
          </div>
        )}
        {!locked && secret.node}
        {unmade && (
          <Alert color="red" role="alert">
            {t(unmade)}
          </Alert>
        )}
        {failure && (
          <Alert ref={failureLine} tabIndex={-1} color="red" role="alert">
            {t(failure.text)}
          </Alert>
        )}
        <Button
          size="md"
          fullWidth
          loading={delivery.pending}
          disabled={!receiver || Boolean(failure?.blocks)}
          onClick={() => void give()}
        >
          {failure && !failure.blocks
            ? t('common.retry')
            : target === toStash
              ? t('store.giveStash')
              : character
                ? t('store.giveTo', { name: character.name })
                : t('store.giveChoose')}
        </Button>
        <Button
          variant="subtle"
          className="item-sheet-share"
          leftSection={<Users size={16} aria-hidden="true" />}
          disabled={locked}
          onClick={onShare}
        >
          {t('store.giveSeveral')}
        </Button>
      </Stack>
    )

  const title = step === 'give' ? t('store.giveTitle', { name }) : name
  const body = step === 'give' ? giving : read
  if (placement === 'pane')
    return (
      <aside
        id="store-pane"
        className="item-sheet-pane"
        aria-labelledby="store-pane-title"
        onKeyDown={(event) => {
          // The ⋯ menu is portalled but its keys bubble here: Escape there closes the menu only.
          const target = event.target as HTMLElement
          if (event.key !== 'Escape' || event.defaultPrevented || target.closest('[role="menu"]'))
            return
          event.preventDefault()
          close()
        }}
      >
        <div className="item-sheet-pane-head">
          <h3 id="store-pane-title" className="item-sheet-title user-copy">
            {title}
          </h3>
          <ActionIcon
            variant="subtle"
            size={44}
            aria-label={t('common.close')}
            disabled={delivery.pending}
            onClick={close}
          >
            <X size={20} aria-hidden="true" />
          </ActionIcon>
        </div>
        {body}
      </aside>
    )
  const props = {
    opened: true,
    onClose: close,
    returnFocus: false,
    title,
    closeOnEscape: !delivery.pending,
    closeOnClickOutside: !delivery.pending,
    closeButtonProps: { 'aria-label': t('common.close'), size: 44 },
    classNames: { title: 'item-sheet-title user-copy', body: 'item-sheet-body' },
  } as const
  return phone ? (
    <Drawer {...props} position="bottom" size="auto">
      {body}
    </Drawer>
  ) : (
    <Drawer {...props} position="right" size={420}>
      {body}
    </Drawer>
  )
}

/** RYT-266: the picture the DM can show: the item's own, its pack's or its painting. The one of its
 * category is not of the item. */
function useItemShow(item: ItemDefinition, name: string) {
  const tools = useShow()
  const { state } = useAuth()
  const userId = tools ? state.user?.id : undefined
  const packPath = usePackImagePath('item', item.image_path ? null : item.basic_key)
  const own = useQuery(itemImageQuery(userId, item.image_path))
  const pack = useQuery(packImageOptions(userId, packPath))
  if (!tools) return null
  const uploaded: ShowSource | null = item.image_path
    ? { bucket: 'item-images', full: item.image_path }
    : packPath
      ? { bucket: 'pack-images', full: packPath }
      : null
  const painting = itemPaintingUrl(item.basic_key, 'full')
  const source = uploaded ?? paintingSource(painting)
  if (!source) return null
  const src = uploaded ? (own.data ?? pack.data ?? null) : painting
  return () => tools.show({ source, src, title: '', alt: '', label: name })
}

/** The give step's way back to the item, as the loot picker has it. */
function BackToItem({ onBack, disabled }: { onBack: () => void; disabled?: boolean }) {
  const { t } = useTranslation()
  return (
    <Button
      variant="subtle"
      className="item-sheet-back"
      w="fit-content"
      leftSection={<ArrowLeft size={16} aria-hidden="true" />}
      disabled={disabled}
      onClick={onBack}
    >
      {t('common.back')}
    </Button>
  )
}
