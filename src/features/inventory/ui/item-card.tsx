import {
  Fragment,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { GlossaryTerm, GlossaryText, glossaryIds } from '@/features/glossary'
import { ActionIcon, Alert, Button, Drawer, Group, Menu, Text, UnstyledButton } from '@mantine/core'
import { signedChange } from '@/shared/lib/signed'
import { useDistanceFormat } from '@/shared/lib/use-distance'
import { DrawerRoot } from '@/shared/ui/overlays'
import { ignoreSecondTap } from '@/shared/ui/second-tap'
import { usePhone } from '@/shared/ui/use-viewport'
import {
  ArrowLeftRight,
  ChevronDown,
  Ellipsis,
  Hand,
  MessageSquarePlus,
  Palette,
  Pencil,
  Trash2,
  Undo2,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useItemOffer } from '@/shared/lib/item-offer'
import { formatGp } from '@/shared/lib/money'
import { localizedDescription, localizedName } from '@/shared/lib/translations'
import { stackImage, stackName } from '../domain/copy'
import { needsBase, slotsFor } from '../domain/equipment'
import {
  isUsable,
  unitPounds,
  UNDO_WINDOW_MS,
  type ItemDefinition,
  type ItemStack,
} from '../domain/item'
import { isSealed, withoutCurse } from '../domain/secrets'
import { useEffectText } from './effect-text'
import { CurseNote } from './seal'
import { Study, type StudyStep } from './study'
import { useWeightFormat } from './use-weight'
import { HoldSeal } from './hold-seal'
import { ItemPlate } from './item-readout'
import { ItemGlyph } from './item-glyph'
import { Stepper } from './stepper'
import { useFuseLeft } from './use-fuse-left'
import { GiftGlyph } from '@/shared/ui/glyphs/drawings/gift'
import { damageGlyphs } from '@/shared/ui/glyphs/damage-types'
import { WordGlyph } from '@/shared/ui/glyphs/word-glyph'
import { RarityMark } from '@/shared/ui/rarity-mark'
import '@/shared/ui/rows.css'
import './catalogue.css'
import './item-card.css'

export type CardActions = {
  use: () => void
  remove: (amount: number) => void
  equip: () => void
  unequip: () => void
  /** RYT-291: the DM says which weapon or armour a magic one without a type is. */
  chooseBase?: () => void
  grant: (amount: number) => void
  edit: () => void
  /** RYT-224, Players: their own name, notes and picture for this copy. */
  personalize?: () => void
  /** RYT-224, Players: propose a change of the item to the DM. */
  proposeChange?: () => void
  /** RYT-293: what its Player does about something unidentified. */
  study: (step: StudyStep) => void
}

/** One stack, read and acted on. What it says is one level deep; its one filled action uses or wears it. */
export function ItemCard({
  stack,
  total,
  definition,
  canEdit,
  dm,
  pending,
  held = false,
  waiting = false,
  actions,
  error,
  undo,
  leave,
  secret,
  onClose,
}: {
  stack: ItemStack
  /** Units of this item in the satchel, across stacks (the tile shows them as one). */
  total: number
  definition: ItemDefinition
  canEdit: boolean
  dm: boolean
  pending: boolean
  /** The panel that is open waits for an answer: no other opens and it does not fold. */
  held?: boolean
  /** What was sent has no answer yet: the card does not close until then. */
  waiting?: boolean
  actions: CardActions
  error: string | null
  /** The latest undoable change; `used` marks a use of this very stack. */
  undo: {
    message: string
    used: boolean
    startedAt: number
    onUndo: () => void
    onExpire: () => void
  } | null
  /** RYT-265: the row that leaves it in the group's stash, over "Discard"; one panel open at a time. */
  leave?: (panel: { open: boolean; onOpenChange: (open: boolean) => void }) => ReactNode
  /** RYT-293, the DM: what it hides, layer by layer. */
  secret?: ReactNode
  onClose: () => void
}) {
  const { t, i18n } = useTranslation()
  // Some of its rows act at once: the second tap on the tile that opened it does not press them.
  useLayoutEffect(() => ignoreSecondTap(), [])
  const { format } = useWeightFormat()
  const distance = useDistanceFormat()
  const effects = useEffectText()
  const phone = usePhone()
  const [amount, setAmount] = useState<number | null>(1)
  // RYT-149: discarding and sharing open under the seal, one at a time.
  const [panel, setPanel] = useState<'discard' | 'offer' | 'give' | 'leave' | null>(null)
  const [shareAmount, setShareAmount] = useState<number | null>(1)
  const discardId = useId()
  const discardBody = useRef<HTMLDivElement>(null)
  const shareHeading = useRef<HTMLHeadingElement>(null)
  const offers = useItemOffer()
  const usedRevision = useRef<number | null>(null)
  const menuTrigger = useRef<HTMLButtonElement>(null)
  // A failed request leaves the stack unchanged, so the same revision may be used again.
  useEffect(() => {
    if (error) usedRevision.current = null
  }, [error])
  // The DM's field also grants, so it only stops at 1000; a Player can only discard what the stack holds.
  const limit = dm ? 1000 : stack.quantity
  const count = Math.min(amount ?? 1, limit)
  // What "Discard" will take is never more than the stack, so the button says exactly that.
  const discard = Math.min(count, stack.quantity)
  const props = definition.properties
  const original = localizedName(definition, i18n.language)
  const name = stackName(stack, definition, i18n.language)
  const image = stackImage(stack, definition)
  const whole = localizedDescription(definition, i18n.language)
  // RYT-293: a curse is read apart, in its own ink.
  const description = props.curse ? withoutCurse(whole) : whole
  const sealed = isSealed(definition)
  const nothing = error === t('secret.error.nothingFound')
  const facts: [string, ReactNode][] = [
    [t('inventory.card.weight'), format(unitPounds(definition), 3)],
    [t('inventory.card.category'), t(`inventory.category.${definition.category}`)],
  ]
  // RYT-104: what one unit gives when used, and what a container holds. Units a Player added
  // by themselves never feed supplies or lighten the load, so their card does not promise it.
  if (stack.source !== 'player' && (props.rations || props.water))
    facts.push([
      t('items.supplies.perUnit'),
      [
        props.rations ? t('items.supplies.rationsEach', { count: props.rations }) : null,
        props.water ? t('items.supplies.waterEach', { count: props.water }) : null,
      ]
        .filter(Boolean)
        .join(' · '),
    ])
  if (props.container)
    facts.push([
      t('items.container.holds'),
      props.container.loadReductionPercent
        ? t(
            stack.source === 'player'
              ? 'items.container.holdsUnearned'
              : 'items.container.holdsReduced',
            {
              weight: format(props.container.capacityLb, 1),
              percent: props.container.loadReductionPercent,
            },
          )
        : format(props.container.capacityLb, 1),
    ])
  if (props.base !== undefined)
    facts.push([
      t('inventory.card.armor'),
      props.dexCap === 0
        ? String(props.base)
        : typeof props.dexCap === 'number'
          ? t('inventory.card.armorCapped', { base: props.base, cap: props.dexCap })
          : t('inventory.card.armorDex', { base: props.base }),
    ])
  if (props.acBonus && (definition.category === 'shield' || definition.category === 'armor'))
    facts.push([
      definition.category === 'shield' ? t('inventory.card.shield') : t('inventory.forge.acBonus'),
      signedChange(props.acBonus),
    ])
  if (props.strReq) facts.push([t('inventory.card.strength'), String(props.strReq)])
  if (props.dice || props.flatDamage)
    facts.push([
      t('inventory.card.damage'),
      <>
        {props.dice ?? props.flatDamage}
        {props.versatileDice ? ` (${props.versatileDice})` : ''}
        {props.damageType && (
          <>
            {' '}
            <WordGlyph icon={damageGlyphs[props.damageType]} />
            <GlossaryTerm id={glossaryIds.damage(props.damageType)}>
              {t(`inventory.damage.${props.damageType}`)}
            </GlossaryTerm>
          </>
        )}
      </>,
    ])
  // RYT-008: weapon properties link to their SRD rules.
  const properties: [string, string][] = []
  if (props.finesse) properties.push(['finesse', t('inventory.forge.finesse')])
  if (props.thrown) properties.push(['thrown', t('glossary.property.thrown')])
  if (props.versatileDice) properties.push(['versatile', t('glossary.property.versatile')])
  if (definition.slot_kind === 'two_hands' && props.dice)
    properties.push(['two-handed', t('glossary.property.twoHanded')])
  for (const key of ['light', 'heavy', 'reach', 'loading'] as const)
    if (props[key]) properties.push([key, t(`worn.property.${key}`)])
  if (properties.length)
    facts.push([
      t('glossary.weaponProperties'),
      properties.map(([key, label], index) => (
        <Fragment key={key}>
          {index > 0 && ' '}
          <GlossaryTerm
            id={glossaryIds.property(key)}
            after={index < properties.length - 1 ? ',' : undefined}
          >
            {label}
          </GlossaryTerm>
        </Fragment>
      )),
    ])
  if (props.range) facts.push([t('inventory.card.range'), distance.range(props.range)])
  // RYT-291: what it does to who wears it, and what it asks for.
  const given = effects.lines(definition)
  if (given.length > 0) facts.push([t('inventory.card.gives'), given.join(', ')])
  if (props.attunement)
    facts.push([
      t('worn.attune.name'),
      <GlossaryTerm key="attunement" id="rule.attunement">
        {t(
          stack.attunement === 'attuned'
            ? 'worn.attune.is'
            : stack.attunement === 'pending'
              ? 'worn.attune.waits'
              : 'worn.attune.needs',
        )}
      </GlossaryTerm>,
    ])
  if (props.stealthDisadvantage)
    facts.push([
      t('inventory.card.stealth'),
      <GlossaryTerm key="stealth" id="rule.disadvantage">
        {t('inventory.card.disadvantage')}
      </GlossaryTerm>,
    ])
  if (dm && definition.value_gp !== null)
    facts.push([
      t('inventory.card.value'),
      `${formatGp(definition.value_gp, i18n.language)} ${t('inventory.card.gp')}`,
    ])
  const equippable = slotsFor(definition.slot_kind).length > 0 && !stack.equipped_slot
  const usable = isUsable(definition.category)
  // What one unit gives, when the item says so in numbers; the seal spends exactly one.
  const effect =
    usable && stack.source !== 'player' && (props.rations || props.water)
      ? [
          props.rations ? t('items.supplies.rationsEach', { count: props.rations }) : null,
          props.water ? t('items.supplies.waterEach', { count: props.water }) : null,
        ]
          .filter(Boolean)
          .join(' · ')
      : null
  // Offer and Give need someone to trade with, so they only exist where the viewer acts as the
  // card's character; an equipped stack is not tradeable.
  const sharing =
    canEdit && !dm && offers !== null && offers.partners.length > 0 && !stack.equipped_slot
  const shareLimit = stack.quantity
  const shareCount = Math.min(shareAmount ?? 1, shareLimit)
  // Focus moves once the panel is on screen and the menu has handed focus back to its trigger.
  const focusTarget = useRef<'discard' | 'share' | 'menu' | null>(null)
  useEffect(() => {
    const target = focusTarget.current
    if (!target) return
    focusTarget.current = null
    const id = window.setTimeout(() => {
      const element =
        target === 'discard'
          ? (discardBody.current?.querySelector<HTMLElement>('input') ??
            discardBody.current?.querySelector<HTMLElement>('button'))
          : target === 'share'
            ? shareHeading.current
            : menuTrigger.current
      element?.focus()
      element?.scrollIntoView({ block: 'nearest' })
    }, 0)
    return () => window.clearTimeout(id)
  }, [panel])
  // A chosen menu item hands focus to its panel instead of back to the menu button.
  const [handOff, setHandOff] = useState(false)
  // Escape inside the menu closes only the menu, never the card under it.
  const [menuOpen, setMenuOpen] = useState(false)
  const open = (next: typeof panel) => {
    if (held) return
    setHandOff(true)
    focusTarget.current = next === 'discard' ? 'discard' : next ? 'share' : null
    setPanel(next)
  }
  const closeShare = () => {
    focusTarget.current = 'menu'
    setPanel(null)
  }
  const waitingFor =
    offers?.waiting?.itemId === stack.id
      ? offers.partners.find((p) => p.id === offers.waiting?.partnerId)?.name
      : undefined
  const discardControls = (
    <>
      {(dm || stack.quantity > 1) && (
        <div className="item-card-amount">
          <Stepper
            label={t(dm ? 'inventory.card.amount' : 'inventory.card.discardCount')}
            min={1}
            max={limit}
            required
            longPress
            value={Math.min(amount ?? 1, limit)}
            maxMessage={
              dm
                ? undefined
                : t(
                    total > stack.quantity
                      ? 'inventory.card.onlyInStack'
                      : 'inventory.card.onlyHave',
                    { count: stack.quantity },
                  )
            }
            onChange={setAmount}
          />
          {stack.quantity > 1 && (
            <Button
              variant="subtle"
              className="item-card-all"
              aria-disabled={pending || undefined}
              onClick={() => setAmount(stack.quantity)}
            >
              {t('inventory.card.all', { count: stack.quantity })}
            </Button>
          )}
        </div>
      )}
    </>
  )
  return (
    <DrawerRoot
      opened
      onClose={onClose}
      closeOnEscape={!menuOpen}
      position={phone ? 'bottom' : 'right'}
      size={phone ? 'auto' : 420}
      classNames={{ content: 'item-card-drawer' }}
    >
      <Drawer.Overlay />
      <Drawer.Content>
        <Drawer.Header>
          <Drawer.Title>
            <span className="user-copy">{name}</span>
          </Drawer.Title>
          <Group gap={4} wrap="nowrap" className="item-card-tools">
            {sharing && (
              <Menu
                position="bottom-end"
                withinPortal
                shadow="md"
                withInitialFocusPlaceholder={false}
                returnFocus={!handOff}
                opened={menuOpen}
                onChange={setMenuOpen}
                onOpen={() => setHandOff(false)}
              >
                <Menu.Target>
                  <ActionIcon
                    ref={menuTrigger}
                    // Focus can still be on the button while the menu is open.
                    onKeyDown={(event) => {
                      if (event.key === 'Escape' && menuOpen) setMenuOpen(false)
                    }}
                    variant="subtle"
                    color="gray"
                    size={44}
                    aria-label={t('inventory.card.more')}
                  >
                    <Ellipsis size={22} aria-hidden="true" />
                  </ActionIcon>
                </Menu.Target>
                <Menu.Dropdown className="item-card-menu" aria-label={t('inventory.card.more')}>
                  <Menu.Item
                    className="item-card-menu-danger"
                    leftSection={<Trash2 size={18} aria-hidden="true" />}
                    onClick={() => open('discard')}
                  >
                    {t('inventory.card.discardOpen')}
                  </Menu.Item>
                  {sharing && (
                    <Menu.Item
                      leftSection={<ArrowLeftRight size={18} aria-hidden="true" />}
                      onClick={() => open('offer')}
                    >
                      {t('inventory.card.offerTo')}
                    </Menu.Item>
                  )}
                  {sharing && (
                    <Menu.Item
                      leftSection={<GiftGlyph size={20} aria-hidden="true" />}
                      onClick={() => open('give')}
                    >
                      {t('inventory.card.giveTo')}
                    </Menu.Item>
                  )}
                </Menu.Dropdown>
              </Menu>
            )}
            <Drawer.CloseButton
              aria-label={t('common.close')}
              aria-disabled={waiting || undefined}
              size={44}
            />
          </Group>
        </Drawer.Header>
        <Drawer.Body>
          <article className="item-card" aria-labelledby="item-card-name">
            {/* The drawer's title shows the name; this heading names the article for readers. */}
            <h3 id="item-card-name" className="visually-hidden user-copy">
              {name}
            </h3>
            <ItemPlate item={definition} image={image} name={name}>
              <p className="item-card-count">
                ×{stack.quantity}
                {total > stack.quantity && (
                  <small> · {t('inventory.card.inTotal', { count: total })}</small>
                )}
              </p>
              <p className="item-card-rarity">
                <RarityMark rarity={definition.rarity} sealed={sealed} />
              </p>
              {name !== original && (
                <p className="item-card-original user-copy">
                  {t('items.copy.of', { name: original })}
                </p>
              )}
              <FactLines facts={facts.slice(0, 2)} />
            </ItemPlate>
            <FactLines facts={facts.slice(2)} />
            {description && (
              <Text className="item-card-description user-copy preserve-lines">
                <GlossaryText text={description} />
              </Text>
            )}
            <CurseNote item={definition} />
            {stack.notes && (
              <div className="item-card-notes">
                <Text size="sm" fw={600}>
                  {t('items.copy.notes')}
                </Text>
                <Text size="sm" className="user-copy preserve-lines">
                  {stack.notes}
                </Text>
              </div>
            )}
            {error && !nothing && (
              <Alert color="red" role="alert" mb="sm">
                {error}
              </Alert>
            )}
            {canEdit && (
              <div className="item-card-actions">
                <Study
                  dm={dm}
                  item={definition}
                  stack={stack}
                  name={name}
                  pending={pending}
                  nothing={nothing}
                  onStep={actions.study}
                />
                {usable && (
                  <p className="item-card-effect">
                    {effect && <span className="user-copy">{effect}</span>}
                    <small>{t('inventory.card.spends', { count: stack.quantity })}</small>
                  </p>
                )}
                {usable && (
                  <HoldSeal
                    quiet={sealed}
                    label={t('inventory.card.useLabel', {
                      name,
                      left: stack.quantity - 1,
                    })}
                    hint={t('inventory.card.holdToUse')}
                    confirmLabel={t('inventory.card.useNow')}
                    disabled={pending}
                    onConfirm={() => {
                      // A double tap (two activations before the stack reloads) spends one
                      // unit, not two: the second would only repeat the same revision.
                      if (pending || usedRevision.current === stack.revision) return
                      usedRevision.current = stack.revision
                      actions.use()
                    }}
                  >
                    <ItemGlyph icon={definition.icon} category={definition.category} size={28} />
                    <span>{t('inventory.card.use')}</span>
                  </HoldSeal>
                )}
                {equippable && (
                  <Button
                    size="md"
                    fullWidth
                    // One main action: with something to use, wearing it comes second.
                    variant={usable || sealed ? 'default' : 'filled'}
                    leftSection={<Hand size={20} aria-hidden="true" />}
                    aria-disabled={pending || undefined}
                    onClick={() => !pending && actions.equip()}
                  >
                    {t('inventory.card.equip')}
                  </Button>
                )}
                {needsBase(definition) && (
                  <p className="item-card-worn">
                    {t(actions.chooseBase ? 'worn.base.pending' : 'worn.base.waits')}
                  </p>
                )}
                {needsBase(definition) && actions.chooseBase && (
                  <Button
                    size="md"
                    fullWidth
                    aria-disabled={pending || undefined}
                    onClick={() => !pending && actions.chooseBase?.()}
                  >
                    {t('worn.base.choose')}
                  </Button>
                )}
                {stack.equipped_slot && (
                  <>
                    <p className="item-card-worn">
                      {t('satchel.wornIn', { slot: t(`inventory.slot.${stack.equipped_slot}`) })}
                    </p>
                    <Button
                      size="md"
                      fullWidth
                      variant="default"
                      aria-disabled={pending || undefined}
                      onClick={() => !pending && actions.unequip()}
                    >
                      {t('inventory.card.unequip')}
                    </Button>
                  </>
                )}
                <div aria-live="polite" className="item-card-live">
                  {undo && !error && (
                    <CardResult
                      text={
                        undo.used
                          ? t('inventory.card.usedLeft', { count: stack.quantity })
                          : undo.message
                      }
                      startedAt={undo.startedAt}
                      pending={pending}
                      onUndo={undo.onUndo}
                      onExpire={undo.onExpire}
                    />
                  )}
                  {waitingFor && (
                    <Text size="sm" className="item-card-waiting user-copy">
                      {t('inventory.share.waiting', { name: waitingFor })}
                    </Text>
                  )}
                </div>
                {(panel === 'offer' || panel === 'give') && offers && (
                  <section className="item-card-share" aria-labelledby={`${discardId}-share`}>
                    <h4
                      id={`${discardId}-share`}
                      ref={shareHeading}
                      tabIndex={-1}
                      className="item-card-share-title user-copy"
                    >
                      {t(
                        panel === 'give'
                          ? 'inventory.share.giveTitle'
                          : 'inventory.share.offerTitle',
                        { name },
                      )}
                    </h4>
                    {panel === 'give' && (
                      <Text size="sm" c="dimmed">
                        {t('inventory.share.giveNote')}
                      </Text>
                    )}
                    {shareLimit > 1 && (
                      <Stepper
                        label={t('inventory.share.count')}
                        min={1}
                        max={shareLimit}
                        required
                        longPress
                        value={shareCount}
                        maxMessage={t('inventory.card.onlyInStack', { count: shareLimit })}
                        onChange={setShareAmount}
                      />
                    )}
                    <div role="group" aria-label={t('inventory.share.to')} className="rows">
                      {offers.partners.map((partner) => {
                        const reason =
                          offers.waiting?.partnerId === partner.id
                            ? t('inventory.share.waitingShort')
                            : offers.waiting
                              ? t('trade.otherOpen')
                              : offers.tradingWith && offers.tradingWith !== partner.id
                                ? t('trade.otherOpen')
                                : partner.busy && offers.tradingWith !== partner.id
                                  ? t('trade.partnerIsBusy', { name: partner.name })
                                  : null
                        const blocked = Boolean(reason) || pending
                        return (
                          <div key={partner.id} className="rows-line">
                            <UnstyledButton
                              className="rows-press"
                              aria-disabled={blocked || undefined}
                              aria-describedby={reason ? `${discardId}-${partner.id}` : undefined}
                              onClick={() => {
                                if (blocked) return
                                offers.offer({
                                  partnerId: partner.id,
                                  partnerName: partner.name,
                                  itemId: stack.id,
                                  quantity: shareCount,
                                  give: panel === 'give',
                                })
                                closeShare()
                              }}
                            >
                              <span className="rows-words">
                                <span className="rows-name user-copy">{partner.name}</span>
                                {reason && (
                                  <small className="rows-note" id={`${discardId}-${partner.id}`}>
                                    {reason}
                                  </small>
                                )}
                              </span>
                            </UnstyledButton>
                          </div>
                        )
                      })}
                    </div>
                    <Button variant="subtle" onClick={closeShare}>
                      {t('common.cancel')}
                    </Button>
                  </section>
                )}
                {secret}
                {dm && (
                  <>
                    {discardControls}
                    <div className="item-card-pair">
                      <Button
                        variant="default"
                        leftSection={<GiftGlyph size={18} aria-hidden="true" />}
                        aria-disabled={pending || undefined}
                        onClick={() => !pending && actions.grant(count)}
                      >
                        {t('inventory.card.giveMore', { amount: count })}
                      </Button>
                      {/* What only seems something is written in its own place, above. */}
                      {!definition.hidden && (
                        <Button
                          variant="default"
                          leftSection={<Pencil size={16} aria-hidden="true" />}
                          onClick={actions.edit}
                        >
                          {t('inventory.card.edit')}
                        </Button>
                      )}
                    </div>
                  </>
                )}
                {leave?.({
                  open: panel === 'leave',
                  onOpenChange: (opened) => setPanel(opened ? 'leave' : null),
                })}
                <div className="item-card-discard">
                  <UnstyledButton
                    className="item-card-disclosure"
                    aria-expanded={panel === 'discard'}
                    aria-controls={`${discardId}-discard`}
                    onClick={() => (panel === 'discard' ? setPanel(null) : open('discard'))}
                  >
                    <Trash2 size={18} aria-hidden="true" />
                    <span className="item-card-disclosure-word">
                      {t('inventory.card.discardOpen')}
                    </span>
                    <ChevronDown size={18} aria-hidden="true" className="item-card-chevron" />
                  </UnstyledButton>
                  <div
                    id={`${discardId}-discard`}
                    ref={discardBody}
                    hidden={panel !== 'discard'}
                    className="item-card-discard-body"
                  >
                    {!dm && discardControls}
                    <Button
                      color="red"
                      variant="light"
                      className="item-card-discard-button"
                      leftSection={<Trash2 size={18} aria-hidden="true" />}
                      aria-disabled={pending || undefined}
                      onClick={() => !pending && actions.remove(discard)}
                    >
                      {t('inventory.card.discard', { amount: discard })}
                    </Button>
                  </div>
                </div>
                {!dm && (actions.personalize || actions.proposeChange) && (
                  <div className="item-card-pair">
                    {actions.personalize && (
                      <Button
                        variant="subtle"
                        leftSection={<Palette size={16} aria-hidden="true" />}
                        aria-disabled={pending || undefined}
                        onClick={() => !pending && actions.personalize?.()}
                      >
                        {t('items.copy.open')}
                      </Button>
                    )}
                    {actions.proposeChange && (
                      <Button
                        variant="subtle"
                        leftSection={<MessageSquarePlus size={16} aria-hidden="true" />}
                        aria-disabled={pending || undefined}
                        onClick={() => !pending && actions.proposeChange?.()}
                      >
                        {t('items.change.open')}
                      </Button>
                    )}
                  </div>
                )}
              </div>
            )}
          </article>
        </Drawer.Body>
      </Drawer.Content>
    </DrawerRoot>
  )
}

/** The figures of an item, a ruled line each. */
function FactLines({ facts }: { facts: readonly [string, ReactNode][] }) {
  if (facts.length === 0) return null
  return (
    <dl className="fact-lines item-card-facts">
      {facts.map(([label, value]) => (
        // RYT-108: a value as long as a sentence starts under its name instead of at the far side.
        <div
          key={label}
          className={typeof value === 'string' && value.length > 28 ? 'is-wide' : undefined}
        >
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  )
}

/** RYT-149: what the last change did, right under the seal, with undo and the fuse burning down. */
function CardResult({
  text,
  startedAt,
  pending,
  onUndo,
  onExpire,
}: {
  text: string
  startedAt: number
  pending: boolean
  onUndo: () => void
  onExpire: () => void
}) {
  const { t } = useTranslation()
  const left = useFuseLeft(startedAt, onExpire)
  return (
    <div className="card-result">
      <div className="card-result-row">
        <Text size="sm" className="user-copy card-result-text">
          {text}
        </Text>
        <UnstyledButton
          className="btn btn-leather undo-button"
          aria-disabled={pending || undefined}
          onClick={() => !pending && onUndo()}
        >
          <Undo2 size={16} aria-hidden="true" />
          {t('inventory.undo.action')}
          <span className="visually-hidden">
            {t('inventory.undo.left', { minutes: Math.ceil(left / 60_000) })}
          </span>
        </UnstyledButton>
      </div>
      <span className="card-result-fuse" aria-hidden="true">
        <span style={{ transform: `scaleX(${left / UNDO_WINDOW_MS})` }} />
      </span>
    </div>
  )
}
