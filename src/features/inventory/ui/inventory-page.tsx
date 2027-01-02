import {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
} from 'react'
import { Alert, Button, SegmentedControl, Stack, Text, Title, UnstyledButton } from '@mantine/core'
import { useQuery } from '@tanstack/react-query'
import { Link, useLocation, useSearchParams } from 'react-router'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/features/auth'
import {
  membersQuery,
  showsData,
  StaleLine,
  useCampaign,
  useCampaignView,
  useIsRealDm,
} from '@/features/campaigns'
import { NoteSlot } from '@/shared/ui/note-slot'
import { EmptyPage } from '@/shared/ui/empty-page'
import { WhenGone } from '@/shared/ui/when-gone'
import { PageHead } from '@/shared/ui/page-head'
import { useClassEmblemsFor } from '@/shared/ui/use-class-emblems'
import { inventoryQuery, proposalsQuery, rosterQuery, useInventoryAction } from '../api'
import { isPersonal, stackName } from '../domain/copy'
import { bestSlot, displacedBy, equippedBySlot, needsBase, wornStrength } from '../domain/equipment'
import type { InventoryEvent, ItemDefinition, ItemStack, Supplies } from '../domain/item'
import { AddItemChooser } from './add-item-chooser'
import { DefinitionEditor } from './definition-editor'
import { PlayerAddItem } from './player-add-item'
import { ProposalShelf } from './proposal-shelf'
import { ProposalForm } from './proposal-form'
import { CopyEditor } from './copy-editor'
import { ItemCard } from './item-card'
import { ItemReadout } from './item-readout'
import { Ledger } from './ledger'
import { Sack } from './destinations'
import { CharacterPortrait } from './portrait'
import { PurseBar } from './purse-bar'
import { BackpackGlyph } from '@/shared/ui/glyphs/drawings/backpack'
import { LeatherArmorGlyph } from '@/shared/ui/glyphs/drawings/leather-armor'
import { OpenBookGlyph } from '@/shared/ui/glyphs/drawings/open-book'
import { tabRow } from '@/shared/ui/tab-row'
import { LoadError } from '@/shared/ui/load-error'
import './inventory-page.css'
import { Satchel } from './satchel'
import { UndoFuse, type FuseEntry } from './undo-fuse'
import { isSealed, layersOf, truthOf } from '../domain/secrets'
import { SecretLayers } from './secret-parts'
import { useBaseChoice } from './use-base-choice'
import { localizedName } from '@/shared/lib/translations'

type View = 'satchel' | 'equipment' | 'stash' | 'ledger' | 'party'
const viewIcons = { satchel: BackpackGlyph, equipment: LeatherArmorGlyph, ledger: OpenBookGlyph }
const viewOf = (asked: string | null, stash: boolean): View | null =>
  asked === 'equipment' || asked === 'ledger' ? asked : asked === 'stash' && stash ? 'stash' : null

/** RYT-291: what characters wear, which the app places here: it reads the sheet, and this feature does not. */
export type EquipmentSlotPart = {
  View: ComponentType<{
    campaignId: string
    characterId: string
    canEdit: boolean
    dm: boolean
    onPlaceOpen?: (open: boolean) => void
  }>
  /** RYT-292 (D1): what the whole table wears, for the DM; a line opens its character. */
  Party: ComponentType<{ campaignId: string; onOpen: (characterId: string) => void }>
}

/** RYT-265: the group's stash, which the app places here: this feature does not know it. */
export type StashSlot = {
  Icon: ComponentType<{ size?: number; 'aria-hidden'?: 'true' }>
  /** The fourth view. */
  View: ComponentType<{
    canAct: boolean
    /** What the page says to somebody without a character, with their way to get one: a page of its
     * own when there is nothing else in it, one line over the things of the group. */
    noCharacter?: (nothingElse: boolean) => ReactNode
    Readout: typeof ItemReadout
  }>
  /** The row in the card of a loose stack that leaves it in the stash. */
  Leave: ComponentType<{
    stack: ItemStack
    definition: ItemDefinition
    characterId: string
    disabled: boolean
    open: boolean
    onOpenChange: (open: boolean) => void
    /** A write on its way (`sent`) or without an answer (`lost`): the card stays as it is until then. */
    onHeld: (state: 'sent' | 'lost' | null) => void
    /** It was not in the satchel any more, in words. */
    onGone: (text: string) => void
    /** What was done, in words; `all` when the whole stack went. */
    onLeft: (text: string, all: boolean) => void
  }>
  /** What was just left, over the bar, with the way to the stash. */
  Left: ComponentType<{
    text: string
    failed: boolean
    onSee: () => void
    onClose: (pressed: boolean) => void
  }>
}

export function InventoryPage({
  stash,
  equipment,
}: {
  stash?: StashSlot
  equipment?: EquipmentSlotPart
}) {
  const { t, i18n } = useTranslation()
  const { state } = useAuth()
  const userId = state.user!.id
  const { ofFace } = useClassEmblemsFor(userId)
  const campaign = useCampaign()
  const { playerPreview, previewUserId } = useCampaignView()
  const dm = campaign.role === 'dm'
  const realDm = useIsRealDm()
  const enabled = (campaign.player_modules ?? []).includes('inventory')
  const roster = useQuery(rosterQuery(userId, campaign.id))
  const members = useQuery({ ...membersQuery(userId, campaign.id), enabled: dm })
  const ownerId = playerPreview ? previewUserId : userId
  const visibleRoster = useMemo(
    () => (roster.data ?? []).filter((c) => dm || c.user_id === ownerId),
    [roster.data, dm, ownerId],
  )
  const [params] = useSearchParams()
  const [selected, setSelected] = useState<string | null>(params.get('character'))
  const characterId =
    selected && visibleRoster.some((c) => c.id === selected)
      ? selected
      : (visibleRoster[0]?.id ?? null)
  const character = visibleRoster.find((c) => c.id === characterId)
  const inventory = useQuery({
    ...inventoryQuery(userId, campaign.id, characterId ?? ''),
    enabled: Boolean(characterId),
  })
  const action = useInventoryAction(campaign.id)
  const base = useBaseChoice(campaign.id)
  const askedView = viewOf(params.get('view'), Boolean(stash))
  // RYT-273 (A2): the DM looks at the group's things first, unless a link asks for somebody's.
  const [view, setView] = useState<View>(
    askedView ??
      (dm && stash && !params.get('character') && !params.get('item') ? 'stash' : 'satchel'),
  )
  // RYT-265: a link to a view also works when the page is already open on another one.
  const { key: visit } = useLocation()
  const [visited, setVisited] = useState(visit)
  if (visit !== visited) {
    setVisited(visit)
    if (askedView) setView(askedView)
    else if (dm && params.get('character')) {
      setSelected(params.get('character'))
      if (view === 'stash' || view === 'party') setView('satchel')
    }
  }
  // RYT-161: the shelf's own query, read here (same cache entry) so one line covers the screen.
  const proposals = useQuery({
    ...proposalsQuery(userId, campaign.id, characterId),
    enabled: Boolean(characterId && inventory.data) && view === 'satchel',
  })
  // RYT-254: a news row opens one item (`item`), also when the satchel is already on screen.
  const askedItem = params.get('item')
  const askedCharacter = params.get('character')
  const [card, setCard] = useState<string | null>(askedItem)
  const [asked, setAsked] = useState(askedItem)
  if (askedItem !== asked) {
    setAsked(askedItem)
    if (askedItem) {
      setCard(askedItem)
      if (askedCharacter) setSelected(askedCharacter)
      setView('satchel')
    }
  }
  const [forge, setForge] = useState<{ definition: ItemDefinition | null } | null>(null)
  const [adding, setAdding] = useState(false)
  const [searching, setSearching] = useState(false)
  const [copying, setCopying] = useState<ItemStack | null>(null)
  const [proposing, setProposing] = useState<{
    name: string
    change?: { stack: ItemStack; definition: ItemDefinition }
  } | null>(null)
  const [fuse, setFuse] = useState<
    (FuseEntry & { characterId: string; usedStack?: string }) | null
  >(null)
  const [notice, setNotice] = useState<string | null>(null)
  // What was just left in the stash, with the way to it.
  const [left, setLeft] = useState<{ text: string; failed: boolean } | null>(null)
  // What is being left there, as it was when it was pressed.
  const [held, setHeld] = useState<{ stack: ItemStack; state: 'sent' | 'lost' } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const opener = useRef<HTMLElement | null>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  // The opener can vanish (an equipped or emptied stack leaves the satchel); fall back
  // to the page heading so focus never drops to the document body.
  const restoreFocus = (openerLeaves = false, preventScroll = false) =>
    requestAnimationFrame(() =>
      opener.current?.isConnected && !openerLeaves
        ? opener.current.focus({ preventScroll })
        : heading.current?.focus({ preventScroll }),
    )
  const dismissFuse = useCallback(() => setFuse(null), [setFuse])
  // J3-18: a result line belongs to the moment it happened; it fades on its own.
  useEffect(() => {
    if (!notice) return
    const id = window.setTimeout(() => setNotice(null), 8000)
    return () => window.clearTimeout(id)
  }, [notice])

  if (!dm && !enabled)
    return (
      <Stack>
        <PageHead title={t('module.inventory')} />
        <Text>{t('inventory.hidden')}</Text>
      </Stack>
    )
  if (roster.isPending) return <Text role="status">{t('common.loading')}</Text>
  if (!showsData(roster))
    return <LoadError error={roster.error} onRetry={() => void roster.refetch()} />
  if (!character) {
    const title = t(
      dm
        ? 'inventory.noCharactersTitle'
        : realDm
          ? 'inventory.noCharacterPreview'
          : 'inventory.noCharacterOwn',
    )
    const text = dm ? t('inventory.noCharacters') : undefined
    const goes = dm || (!realDm && (campaign.player_modules ?? []).includes('party'))
    const action = goes && (
      <Button component={Link} to={`/campaign/${campaign.id}/party`} variant="default">
        {t('inventory.goToParty')}
      </Button>
    )
    const noCharacter = (nothingElse: boolean) =>
      nothingElse ? (
        <EmptyPage painting="empty/satchel" title={title} text={text}>
          {action}
        </EmptyPage>
      ) : (
        <div className="inventory-nobody">
          <div>
            <h2>{title}</h2>
            {text && <p>{text}</p>}
          </div>
          {action}
        </div>
      )
    return (
      <Stack className="inventory-page">
        <PageHead title={t('module.inventory')} />
        {stash ? (
          <stash.View canAct={!playerPreview} noCharacter={noCharacter} Readout={ItemReadout} />
        ) : (
          noCharacter(true)
        )}
      </Stack>
    )
  }

  const canEdit = realDm || character.user_id === userId
  const data = inventory.data
  const definitions = new Map((data?.definitions ?? []).map((d) => [d.id, d]))
  const stacks = data?.stacks ?? []
  const stackById = new Map(stacks.map((s) => [s.id, s]))
  const portrait = (size: number, editable = false) => (
    <CharacterPortrait
      campaignId={campaign.id}
      characterId={character.id}
      name={character.name}
      path={data?.holder.portraitPath ?? character.portraitPath}
      size={size}
      emblem={ofFace(character.classKey)}
      editable={editable}
      viewable
    />
  )
  const errorText = (code: string) =>
    t(
      (
        {
          stale: 'inventory.error.stale',
          conflict: 'inventory.error.conflict',
          occupied: 'inventory.error.occupied',
          insufficient: 'inventory.error.insufficient',
          forbidden: 'inventory.error.forbidden',
          attunementFull: 'worn.error.full',
          cursed: 'secret.error.cursed',
          nothingFound: 'secret.error.nothingFound',
          curseText: 'secret.error.curseText',
          tooMany: 'items.propose.tooMany',
          cents: 'inventory.error.cents',
        } as const
      )[code as 'stale'] ?? 'inventory.error.unavailable',
    )
  const run = (
    request: Parameters<typeof action.mutate>[0],
    done?: (result: Awaited<ReturnType<typeof action.mutateAsync>>) => void,
  ) => {
    setNotice(null)
    setLeft(null)
    setError(null)
    action.mutate(request, {
      onSuccess: done,
      onError: (failure) => setError(errorText(failure.message)),
    })
  }
  const withFuse =
    (message: string, usedStack?: string) =>
    (result: { event_id?: string | null } | { definitionId: string }) => {
      if ('event_id' in result && result.event_id)
        setFuse({
          eventId: result.event_id,
          message,
          startedAt: Date.now(),
          characterId: character.id,
          usedStack,
        })
    }
  const openForge = (definition: ItemDefinition | null) => {
    action.reset()
    setError(null)
    setForge({ definition })
  }
  const nameOf = (stack: ItemStack) => {
    const definition = definitions.get(stack.definition_id)
    return definition ? stackName(stack, definition, i18n.language) : ''
  }
  // RYT-104: food and drink report what they added to the character's supplies.
  const suppliesText = (supplies: Supplies | undefined) =>
    supplies && (supplies.rations > 0 || supplies.water > 0)
      ? [
          supplies.rations > 0
            ? t('items.supplies.gainedRations', { count: supplies.rations })
            : '',
          supplies.water > 0 ? t('items.supplies.gainedWater', { count: supplies.water }) : '',
        ]
          .filter(Boolean)
          .join(' ')
      : ''
  // RYT-291: what was in its place goes back to the satchel in the same step.
  const equip = (stack: ItemStack) => {
    const definition = definitions.get(stack.definition_id)
    const equipped = equippedBySlot(stacks, definitions)
    const slot = definition && bestSlot(definition.slot_kind, equipped)
    if (!definition || !slot) return
    const away = displacedBy(definition.slot_kind, slot, equipped)
    run({ kind: 'wear', itemId: stack.id, expectedRevision: stack.revision, slot }, () => {
      setCard(null)
      setNotice(
        away.length > 0
          ? t('worn.doneAway', {
              name: nameOf(stack),
              names: new Intl.ListFormat(i18n.language).format(
                away.map((entry) => nameOf(entry.stack)),
              ),
            })
          : t('inventory.equipped', { name: nameOf(stack), slot: t(`inventory.slot.${slot}`) }),
      )
      restoreFocus(stack.quantity === 1)
    })
  }
  // RYT-115: deleting an account sets its audit actor to null; inventory writes always have an actor.
  const actorName = (id: string | null) =>
    id === null
      ? t('account.deletedUser')
      : id === userId
        ? t('inventory.ledger.you')
        : (members.data?.find((m) => m.user_id === id)?.display_name ??
          t('inventory.ledger.someone'))
  const openStack = held && held.stack.id === card ? held.stack : card && stackById.get(card)
  // For the DM the stash stands beside the characters, not among what one of them has.
  const views: View[] =
    stash && !dm ? ['satchel', 'equipment', 'stash', 'ledger'] : ['satchel', 'equipment', 'ledger']
  // The stash is the group's: for the DM no character stands over it.
  const nobodys = (view === 'stash' || view === 'party') && dm

  return (
    <Stack
      gap="md"
      className="inventory-page"
      data-undo={(fuse && fuse.characterId === character.id && canEdit) || undefined}
    >
      <header className="inventory-head">
        {!nobodys && portrait(72, canEdit)}
        <div className="inventory-who">
          <Title order={1} ref={heading} tabIndex={-1}>
            {t('module.inventory')}
          </Title>
          {!nobodys && (
            <div className="inventory-whose">
              <span className="user-copy">{character.name}</span>
              {data && <PurseBar name={character.name} gold={data.gold} />}
            </div>
          )}
        </div>
        <NoteSlot place="head" />
      </header>
      {dm && (stash || visibleRoster.length > 1) && (
        <div ref={tabRow} className="key-strip" role="group" aria-label={t('inventory.roster')}>
          {stash && (
            <UnstyledButton
              aria-pressed={view === 'stash'}
              className="inventory-roster-key"
              onClick={() => {
                setView('stash')
                setNotice(null)
                setLeft(null)
              }}
            >
              <span className="inventory-roster-sack">
                <Sack />
              </span>
              <span>{t('stash.title')}</span>
            </UnstyledButton>
          )}
          {equipment && (
            <UnstyledButton
              aria-pressed={view === 'party'}
              className="inventory-roster-key"
              onClick={() => {
                setView('party')
                setNotice(null)
                setLeft(null)
              }}
            >
              <LeatherArmorGlyph size={26} aria-hidden="true" />
              <span>{t('worn.party.short')}</span>
            </UnstyledButton>
          )}
          {visibleRoster.map((c) => (
            <UnstyledButton
              key={c.id}
              aria-pressed={!nobodys && c.id === character.id}
              className="inventory-roster-key"
              onClick={() => {
                setSelected(c.id)
                if (nobodys) setView('satchel')
              }}
            >
              <CharacterPortrait
                campaignId={campaign.id}
                characterId={c.id}
                name={c.name}
                path={c.portraitPath}
                size={36}
                emblem={ofFace(c.classKey)}
              />
              <span className="user-copy">{c.name}</span>
            </UnstyledButton>
          ))}
        </div>
      )}
      {dm && !enabled && (
        <Text size="sm" c="dimmed">
          {t('inventory.hiddenForPlayers')}
        </Text>
      )}
      {!nobodys && (
        <SegmentedControl
          fullWidth
          className="view-switch"
          ref={tabRow}
          aria-label={t('inventory.views')}
          value={view}
          onChange={(value) => {
            setView(value as View)
            setNotice(null)
            setLeft(null)
          }}
          data={views.map((value) => {
            const Icon = value === 'stash' ? stash!.Icon : viewIcons[value as 'satchel']
            return {
              value,
              label: (
                <span className="view-switch-label">
                  <Icon size={18} aria-hidden="true" />
                  <span>
                    {t(value === 'stash' ? 'stash.title' : `inventory.view.${value as 'satchel'}`)}
                  </span>
                </span>
              ),
            }
          })}
        />
      )}
      {/* Announce through an out-of-flow live region; show the text only when present. */}
      <div aria-live="polite" className="visually-hidden-live">
        {notice ?? (left?.failed ? null : left?.text)}
      </div>
      {notice && (
        <Text size="sm" aria-hidden="true" className="inventory-notice">
          {notice}
        </Text>
      )}
      <StaleLine queries={[roster, members, inventory, proposals]} />
      {error && !openStack && !forge && !proposing && !copying && (
        <Alert color="red" role="alert">
          {error}
        </Alert>
      )}
      {stash && view === 'stash' && <stash.View canAct={!playerPreview} Readout={ItemReadout} />}
      {equipment && view === 'party' && dm && (
        <equipment.Party
          campaignId={campaign.id}
          onOpen={(id) => {
            setSelected(id)
            setView('equipment')
            restoreFocus(true, true)
          }}
        />
      )}
      {!nobodys && view !== 'stash' && inventory.isPending && (
        <Text role="status">{t('common.loading')}</Text>
      )}
      {!nobodys && view !== 'stash' && !showsData(inventory) && (
        <LoadError error={inventory.error} onRetry={() => void inventory.refetch()} />
      )}
      {data && view === 'satchel' && (
        <Satchel
          stacks={stacks}
          definitions={definitions}
          strength={wornStrength(data.holder.str, data.stacks, definitions)}
          canAdd={canEdit}
          onOpen={(stack, target) => {
            opener.current = target
            setCard(stack.id)
          }}
          onAdd={(target) => {
            opener.current = target
            action.reset()
            setError(null)
            // DMs choose between an existing storeroom item and a new one (RYT-032); Players
            // search the catalogue first and propose what is missing (RYT-105).
            if (dm && !playerPreview) setAdding(true)
            else setSearching(true)
          }}
        />
      )}
      {data && view === 'satchel' && (
        <ProposalShelf
          campaignId={campaign.id}
          characterId={character.id}
          canCancel={canEdit && !(dm && !playerPreview)}
        />
      )}
      {equipment && view === 'equipment' && (
        <equipment.View
          key={character.id}
          campaignId={campaign.id}
          characterId={character.id}
          canEdit={canEdit}
          dm={dm && !playerPreview}
        />
      )}
      {data && view === 'ledger' && (
        <Ledger
          stacks={stackById}
          definitions={definitions}
          dm={dm && !playerPreview}
          userId={userId}
          actorName={actorName}
          ordersHref={`/campaign/${campaign.id}/shops?tab=orders`}
          pending={action.isPending || !canEdit}
          onUndo={(event: InventoryEvent) =>
            run({ kind: 'undo', eventId: event.id }, () => setNotice(t('inventory.undo.done')))
          }
          character={{ campaignId: campaign.id, id: character.id, name: character.name }}
        />
      )}
      <WhenGone
        id={card}
        name={openStack ? nameOf(openStack) : null}
        busy={action.isPending || held !== null || !data}
        onGone={(name) => {
          setCard(null)
          setNotice(t('inventory.gone', { name }))
          restoreFocus(true)
        }}
      />
      {openStack && definitions.get(openStack.definition_id) && (
        <ItemCard
          stack={openStack}
          total={
            isPersonal(openStack)
              ? openStack.quantity
              : stacks
                  .filter(
                    (s) =>
                      s.definition_id === openStack.definition_id &&
                      !s.equipped_slot &&
                      !isPersonal(s),
                  )
                  .reduce((sum, s) => sum + s.quantity, 0)
          }
          definition={definitions.get(openStack.definition_id)!}
          canEdit={canEdit}
          dm={dm && !playerPreview}
          pending={action.isPending || held !== null}
          held={held !== null}
          waiting={held?.state === 'sent'}
          error={error}
          undo={
            fuse && fuse.characterId === character.id && canEdit
              ? {
                  message: fuse.message,
                  used: fuse.usedStack === openStack.id,
                  startedAt: fuse.startedAt,
                  onExpire: dismissFuse,
                  onUndo: () =>
                    run({ kind: 'undo', eventId: fuse.eventId }, () => {
                      setFuse(null)
                      setNotice(t('inventory.undo.done'))
                    }),
                }
              : null
          }
          leave={
            stash && canEdit && !playerPreview && !openStack.equipped_slot
              ? (panel) => (
                  <stash.Leave
                    {...panel}
                    stack={openStack}
                    definition={definitions.get(openStack.definition_id)!}
                    characterId={character.id}
                    disabled={action.isPending}
                    onHeld={(state) => setHeld(state && { stack: openStack, state })}
                    onGone={(text) => {
                      setCard(null)
                      setError(null)
                      setNotice(null)
                      setLeft({ text, failed: true })
                      restoreFocus(true, true)
                    }}
                    onLeft={(text, all) => {
                      setCard(null)
                      setError(null)
                      setNotice(null)
                      setLeft({ text, failed: false })
                      restoreFocus(all, true)
                    }}
                  />
                )
              : undefined
          }
          onClose={() => {
            if (held?.state === 'sent') return
            setCard(null)
            setError(null)
            restoreFocus()
          }}
          secret={
            dm && !playerPreview ? (
              <Suspense fallback={null}>
                <SecretLayers
                  key={openStack.id}
                  campaignId={campaign.id}
                  definition={definitions.get(openStack.definition_id)!}
                  definitions={definitions}
                  attuned={openStack.attunement === 'attuned'}
                  worn={openStack.equipped_slot !== null}
                  pending={action.isPending || held !== null}
                  error={error}
                  onStep={(step) => {
                    const after = layersOf(definitions.get(openStack.definition_id)!, definitions)
                    const told = localizedName(after[1] ?? after[0]!, i18n.language)
                    run(
                      {
                        kind: 'unveil',
                        itemId: openStack.id,
                        expectedRevision: openStack.revision,
                        step,
                      },
                      () =>
                        setNotice(
                          t(step === 'tell' ? 'secret.dm.told' : 'secret.dm.lifted', {
                            name: told,
                          }),
                        ),
                    )
                  }}
                  onHide={(face, done) =>
                    run(
                      {
                        kind: 'hide',
                        itemId: openStack.id,
                        expectedRevision: openStack.revision,
                        face,
                      },
                      () => {
                        done()
                        setNotice(
                          t('secret.dm.hidden', { name: localizedName(face, i18n.language) }),
                        )
                      },
                    )
                  }
                />
              </Suspense>
            ) : undefined
          }
          actions={{
            study: (step) =>
              run(
                {
                  kind: 'unveil',
                  itemId: openStack.id,
                  expectedRevision: openStack.revision,
                  step,
                },
                () => {
                  if (step !== 'sip')
                    setNotice(
                      t(step === 'study' ? 'secret.studyAsked' : 'worn.attune.cancelled', {
                        name: nameOf(openStack),
                      }),
                    )
                },
              ),
            use: () =>
              run(
                {
                  kind: 'use',
                  itemId: openStack.id,
                  expectedRevision: openStack.revision,
                  amount: 1,
                },
                (result) => {
                  const gained = 'supplies' in result ? suppliesText(result.supplies) : ''
                  withFuse(
                    [t('inventory.fuse.used', { name: nameOf(openStack) }), gained]
                      .filter(Boolean)
                      .join(' '),
                    openStack.id,
                  )(result)
                  if (gained) setNotice(gained)
                  // The last unit leaves the satchel with its card; keep focus on the page.
                  if (openStack.quantity === 1) {
                    setCard(null)
                    restoreFocus(true)
                  }
                },
              ),
            remove: (amount) =>
              run(
                {
                  kind: 'remove',
                  itemId: openStack.id,
                  expectedRevision: openStack.revision,
                  amount,
                },
                (result) => {
                  withFuse(t('inventory.fuse.removed', { name: nameOf(openStack), amount }))(result)
                  if (amount >= openStack.quantity) {
                    setCard(null)
                    restoreFocus(true)
                  }
                },
              ),
            equip: () => equip(openStack),
            ...(dm && !playerPreview && needsBase(definitions.get(openStack.definition_id)!)
              ? {
                  chooseBase: () => {
                    const generic = openStack
                    void base.resolve(definitions.get(generic.definition_id)!).then((made) => {
                      if (!made) return
                      run(
                        {
                          kind: 'grant',
                          characterId: character.id,
                          definitionId: made.id,
                          amount: 1,
                        },
                        () =>
                          run(
                            {
                              kind: 'remove',
                              itemId: generic.id,
                              expectedRevision: generic.revision,
                              amount: 1,
                            },
                            () => {
                              setCard(null)
                              setNotice(
                                t('worn.base.made', { name: localizedName(made, i18n.language) }),
                              )
                              restoreFocus(true)
                            },
                          ),
                      )
                    })
                  },
                }
              : {}),
            unequip: () =>
              run(
                {
                  kind: 'unequip',
                  itemId: openStack.id,
                  expectedRevision: openStack.revision,
                },
                () => {
                  setCard(null)
                  setNotice(t('inventory.unequipped', { name: nameOf(openStack) }))
                  restoreFocus(true)
                },
              ),
            grant: (amount) =>
              run(
                {
                  kind: 'grant',
                  characterId: character.id,
                  definitionId: openStack.definition_id,
                  amount,
                },
                withFuse(t('inventory.fuse.granted', { name: nameOf(openStack), amount })),
              ),
            edit: () => {
              setCard(null)
              openForge(definitions.get(openStack.definition_id)!)
            },
            ...(!dm && canEdit
              ? {
                  personalize: () => {
                    setCard(null)
                    setError(null)
                    setCopying(openStack)
                  },
                  // What nobody knows what it is has nothing to be changed yet.
                  proposeChange: isSealed(definitions.get(openStack.definition_id)!)
                    ? undefined
                    : () => {
                        setCard(null)
                        setError(null)
                        setProposing({
                          name: '',
                          change: {
                            stack: openStack,
                            definition: definitions.get(openStack.definition_id)!,
                          },
                        })
                      },
                }
              : {}),
          }}
        />
      )}
      {base.dialog}
      {adding && dm && !playerPreview && (
        <AddItemChooser
          campaignId={campaign.id}
          character={{ id: character.id, name: character.name }}
          onClose={() => {
            setAdding(false)
            restoreFocus()
          }}
          onDone={(message) => {
            setAdding(false)
            setNotice(message)
            restoreFocus()
          }}
        />
      )}
      {forge && dm && !playerPreview && (
        <DefinitionEditor
          campaignId={campaign.id}
          // RYT-293: what it is, not what it seems: that is changed where the DM reads both.
          definition={forge.definition && truthOf(forge.definition, definitions)}
          onClose={() => {
            setForge(null)
            restoreFocus()
          }}
          onSaved={(item) => {
            setForge(null)
            setNotice(t('catalogue.savedName', { name: item.name }))
            restoreFocus()
          }}
        />
      )}
      {searching && (
        <PlayerAddItem
          campaignId={campaign.id}
          character={{ id: character.id, name: character.name }}
          onClose={() => {
            setSearching(false)
            restoreFocus()
          }}
          onDone={(message) => {
            setSearching(false)
            setNotice(message)
            restoreFocus()
          }}
          onPropose={(name) => {
            setSearching(false)
            setError(null)
            setProposing({ name })
          }}
        />
      )}
      {copying && definitions.get(copying.definition_id) && (
        <CopyEditor
          campaignId={campaign.id}
          stack={copying}
          current={stackById.get(copying.id)}
          definition={definitions.get(copying.definition_id)!}
          onSaved={(message) => {
            setCopying(null)
            setNotice(message)
            restoreFocus()
          }}
          onClose={() => {
            setCopying(null)
            restoreFocus()
          }}
        />
      )}
      {proposing && (
        <ProposalForm
          campaignId={campaign.id}
          character={character}
          initialName={proposing.name}
          change={proposing.change}
          onSent={(message) => {
            setProposing(null)
            setNotice(message)
            restoreFocus()
          }}
          onClose={() => {
            setProposing(null)
            setError(null)
            restoreFocus()
          }}
        />
      )}
      {left && stash && !openStack && (
        <stash.Left
          text={left.text}
          failed={left.failed}
          onSee={() => {
            setLeft(null)
            setView('stash')
            // The notice goes with its button: the page's title takes the keyboard, and the page.
            requestAnimationFrame(() => heading.current?.focus())
          }}
          onClose={(pressed) => {
            setLeft(null)
            if (pressed) restoreFocus(false, true)
          }}
        />
      )}
      {fuse &&
        !left &&
        view !== 'stash' &&
        fuse.characterId === character.id &&
        canEdit &&
        !openStack &&
        !forge &&
        !adding &&
        !searching &&
        !proposing &&
        !copying && (
          <UndoFuse
            entry={fuse}
            pending={action.isPending}
            onDismiss={dismissFuse}
            onUndo={() =>
              run({ kind: 'undo', eventId: fuse.eventId }, () => {
                setFuse(null)
                setNotice(t('inventory.undo.done'))
              })
            }
          />
        )}
    </Stack>
  )
}
