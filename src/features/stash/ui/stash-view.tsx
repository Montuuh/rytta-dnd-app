import { useMemo, useRef, useState, type ComponentProps } from 'react'
import { Button, TextInput, UnstyledButton } from '@mantine/core'
import { Plus, Search, Undo2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { keepsStaleData, StaleLine, useCampaign, useCampaignView } from '@/features/campaigns'
import { useWearTaken, type InventoryPage } from '@/features/inventory'
import { localizedName } from '@/shared/lib/translations'
import { rankSearch } from '@/shared/lib/search-rank'
import { focusLost } from '@/shared/ui/focus-lost'
import { focusWhenReady } from '@/shared/ui/focus-when-ready'
import { GiftGlyph } from '@/shared/ui/glyphs/drawings/gift'
import { LoadError } from '@/shared/ui/load-error'
import { useCartWaiting, useLootTools } from '@/shared/ui/loot-context'
import { useStash, useStashAction } from '../api'
import { movedName } from '../domain/moves'
import type { StashMove } from '../domain/stash'
import {
  asPlayer,
  groupLots,
  nextKey,
  pickLots,
  recentBy,
  thingName,
  type StashThing,
} from '../domain/things'
import { Face } from './face'
import { FootNotice, type Notice } from './foot-notice'
import { LeaveSheet } from './leave-sheet'
import { useGp, withCount } from './format'
import { MovesList } from './moves-list'
import { PurseSheet } from './purse-sheet'
import { useStashReasonText } from './reason-text'
import { StashTable, TableWaiting } from './stash-table'
import { PursePicture } from './purse-picture'
import { ThingSheet } from './thing-sheet'
import { searchFrom, ThingTile } from './thing-tile'
import { useNow } from './use-now'
import { usePlaces } from './use-places'
import './stash.css'

type Props = ComponentProps<NonNullable<ComponentProps<typeof InventoryPage>['stash']>['View']>
type Open = { kind: 'thing'; thing: StashThing } | { kind: 'purse' } | { kind: 'leave' } | null

/** RYT-265 (G1, G3): the group's things on the table, their gold, and who moved what. */
export function StashView({ canAct, noCharacter, Readout }: Props) {
  const { t, i18n } = useTranslation()
  const language = i18n.language
  const campaign = useCampaign()
  const { playerPreview, previewUserId } = useCampaignView()
  const query = useStash(campaign.id)
  const writer = useStashAction(campaign.id)
  const giver = useStashAction(campaign.id)
  const taken = useWearTaken(campaign.id)
  const reasonText = useStashReasonText()
  const gp = useGp()
  const now = useNow()
  const [open, setOpen] = useState<Open>(null)
  const [search, setSearch] = useState('')
  const [notice, setNotice] = useState<Notice | null>(null)
  const title = useRef<HTMLHeadingElement>(null)
  const movesTitle = useRef<HTMLHeadingElement>(null)
  const tiles = useRef(new Map<string, HTMLButtonElement>())
  const before = useRef<HTMLElement | null>(null)
  const purseButton = useRef<HTMLButtonElement>(null)
  const leaveButton = useRef<HTMLButtonElement>(null)
  const loot = useLootTools()
  const cartWaiting = useCartWaiting()
  const stash = useMemo(
    () => query.data && (playerPreview ? asPlayer(query.data, previewUserId) : query.data),
    [query.data, playerPreview, previewUserId],
  )
  const things = useMemo(() => groupLots(stash?.lots ?? [], language), [stash?.lots, language])
  const places = usePlaces(things)

  const usable = stash && (!query.isError || keepsStaleData(query.data, query.error))
  if (!usable)
    return (
      <div className="stash-view">
        {query.isError ? (
          <>
            {noCharacter?.(false)}
            <LoadError
              error={query.error}
              title={t('stash.loadError')}
              onRetry={() => void query.refetch()}
            />
          </>
        ) : (
          <TableWaiting />
        )}
      </div>
    )

  const { me } = stash
  const returning = giver.asked?.kind === 'return' ? giver.asked.groupId : null
  const acts = canAct && (stash.dm || Boolean(me?.here))
  const away = me && !me.here ? t('stash.awayMe', { name: me.name }) : null
  const why = away ?? (!stash.dm && !me ? t('stash.needsCharacter') : null)
  const keys = things.map((thing) => thing.key)
  const bare = things.length === 0 && places.length === 0 && stash.gold === 0
  const many = things.length >= searchFrom
  const found =
    many && search.trim()
      ? rankSearch(things, search, (thing) => [
          thingName(thing, language),
          thing.definition.name,
        ]).map((thing) => ({ thing, gone: false }))
      : places
  const live =
    open?.kind === 'thing' ? things.find((thing) => thing.key === open.thing.key) : undefined
  // The sheet keeps the last it saw, to say what became of the thing.
  if (open?.kind === 'thing' && live && live !== open.thing) setOpen({ kind: 'thing', thing: live })

  /** To the thing that was open, to the next one when it is gone, or to the title. */
  const toTile = (before: readonly string[], key: string) =>
    focusWhenReady(() => {
      const next = nextKey(before, [...tiles.current.keys()], key)
      return (next ? tiles.current.get(next) : null) ?? title.current
    })
  const show = (next: NonNullable<Open>) => {
    writer.reset()
    giver.reset()
    setNotice(null)
    setOpen(next)
  }
  const closeThing = (key: string) => {
    setOpen((now) => (now?.kind === 'thing' && now.thing.key === key ? null : now))
    toTile(keys, key)
  }
  const moveLots = (
    thing: StashThing,
    amount: number,
    characterId: string | null,
    said: (item: string) => Omit<Notice, 'groupId'>,
    canGiveBack: boolean,
    then?: (item: string) => void,
  ) => {
    const lines = pickLots(thing, amount)
    writer.send(
      characterId ? { kind: 'take', characterId, lines } : { kind: 'remove', lines },
      (answer) => {
        const item = withCount(thingName(thing, language), answer.quantity ?? amount)
        setNotice({ ...said(item), groupId: canGiveBack ? answer.group_id : undefined })
        closeThing(thing.key)
        then?.(item)
      },
    )
  }
  /** RYT-292 (L1): what was taken goes on; when it cannot, it is in the satchel and it is said. */
  const wearIt = async (thing: StashThing, item: string) => {
    try {
      const away = await taken.wear(me!.character_id, thing.definition.id, thing.custom_name)
      if (!away) return
      setNotice({
        text:
          away.length > 0
            ? t('stash.wornAway', {
                item,
                names: new Intl.ListFormat(language).format(
                  away.map((one) => localizedName(one, language)),
                ),
              })
            : t('stash.worn', { item }),
      })
    } catch {
      setNotice({ text: t('stash.notWorn', { item }), failed: true })
    }
  }
  /** The button that asked goes away: `then` keeps the keyboard near, without moving the page. */
  const giveBack = (groupId: string, name: string | null, then: HTMLElement | null) => {
    if (!me) return
    if (giver.reason === 'lost' && returning === groupId) return giver.retry()
    const pressed = document.activeElement
    giver.send({ kind: 'return', characterId: me.character_id, groupId }, (answer) => {
      const item = withCount(name ?? t('inventory.ledger.unknownItem'), answer.quantity ?? 1)
      setNotice({ text: t('stash.givenBack', { item }) })
      // Whoever has gone on to something else is not pulled back.
      if (focusLost('.stash-notice') || document.activeElement === pressed)
        focusWhenReady(() => then, { preventScroll: true })
    })
  }
  /** To the other end of a long page, keyboard and all. */
  const goTo = (heading: HTMLElement | null) => {
    heading?.scrollIntoView({ block: 'start' })
    heading?.focus({ preventScroll: true })
  }
  const recentOf = (thing: StashThing) => recentBy(stash.moves, thing, now)
  /** What became of a thing that is not on the table any more. */
  const wentTo = (thing: StashThing) => {
    const last = stash.moves.find(
      (move) =>
        move.kind === 'took' &&
        move.item?.definition_id === thing.definition.id &&
        (move.item.custom_name?.trim() || null) === thing.custom_name,
    )
    if (!last?.who || last.who.me) return t('stash.gone')
    return t(last.by_dm === false ? 'stash.goneBy' : 'stash.goneTo', { name: last.who.name })
  }
  const failed: Notice | null = giver.reason
    ? {
        text: reasonText(giver.reason),
        failed: true,
        unknown: giver.reason === 'lost',
        // Nothing is left to give back of it: there is no button to press again.
        groupId: giver.reason === 'nothing' ? undefined : (returning ?? undefined),
      }
    : null
  const shown = failed ?? notice
  const back = shown?.groupId
  const leave = () => {
    setNotice(null)
    giver.reset()
    if (stash.dm) loot?.open()
    else show({ kind: 'leave' })
  }
  const leaveWord = t('stash.leaveSomething')
  // RYT-273 (A3): the DM hands out several things, and the gold, at once.
  const handsOut = acts && stash.dm && loot && !bare
  const leaving = acts && !many && (
    <UnstyledButton ref={leaveButton} className="lying stash-thing stash-thing-add" onClick={leave}>
      <span className="lying-place" aria-hidden="true">
        <Plus size={28} />
      </span>
      <span className="lying-name">{leaveWord}</span>
    </UnstyledButton>
  )
  return (
    <div
      className="stash-view"
      onFocus={({ target, currentTarget }) => {
        // A sheet's focus comes up here too, from outside.
        if (currentTarget.contains(target) && !target.closest('.stash-notice'))
          before.current = target
      }}
    >
      {!me && noCharacter?.(bare)}
      <StaleLine queries={[query]} />
      {away && canAct && <p className="stash-line user-copy">{away}</p>}
      <div aria-live="polite" className="visually-hidden-live">
        {notice?.text}
      </div>
      <StashTable
        titleRef={title}
        purse={
          <UnstyledButton
            ref={purseButton}
            className="stash-purse"
            aria-label={t('stash.purseLabel', { amount: gp(stash.gold) })}
            onClick={() => show({ kind: 'purse' })}
          >
            <PursePicture />
            <span className="stash-purse-gold">{gp(stash.gold)}</span>
          </UnstyledButton>
        }
      >
        {(many || handsOut) && (
          <div className="stash-tools">
            {many && (
              <TextInput
                type="search"
                className="stash-search"
                aria-label={t('stash.search')}
                placeholder={t('stash.searchHint')}
                leftSection={<Search size={16} aria-hidden="true" />}
                value={search}
                onChange={(event) => setSearch(event.currentTarget.value)}
              />
            )}
            {handsOut && (
              <Button
                variant="default"
                leftSection={<GiftGlyph size={20} aria-hidden="true" />}
                onClick={() => {
                  setNotice(null)
                  loot.open({ from: 'stash' })
                }}
              >
                <span className="stash-hand-words">
                  {t('stash.handOut')}
                  {cartWaiting && <small>{cartWaiting}</small>}
                </span>
              </Button>
            )}
            {/* The end of so many things is far away. */}
            {acts && many && (
              <Button
                ref={leaveButton}
                variant="default"
                className="stash-leave-top"
                leftSection={<Plus size={18} aria-hidden="true" />}
                onClick={leave}
              >
                {leaveWord}
              </Button>
            )}
            {many && stash.moves.length > 0 && (
              <Button variant="subtle" onClick={() => goTo(movesTitle.current)}>
                {t('stash.moves')}
              </Button>
            )}
          </div>
        )}
        {bare && <p className="stash-nothing">{t('stash.empty')}</p>}
        {things.length > 0 && found.length === 0 && (
          <p className="stash-nothing" role="status">
            {t('stash.noMatches')}
          </p>
        )}
        {(found.length > 0 || leaving) && (
          <ul className="lying-grid" aria-label={t('stash.title')}>
            {found.map(({ thing, gone }) => {
              const recent = recentOf(thing)
              return (
                <li key={thing.key} aria-hidden={gone || undefined}>
                  <ThingTile
                    thing={thing}
                    ref={(tile) => {
                      if (!tile) return
                      tiles.current.set(thing.key, tile)
                      return () => void tiles.current.delete(thing.key)
                    }}
                    recent={
                      recent?.who
                        ? t(recent.by_dm === false ? 'stash.recent' : 'stash.recentFor', {
                            name: recent.who.name,
                            n: recent.quantity ?? 1,
                          })
                        : undefined
                    }
                    face={
                      recent?.who && (
                        <Face
                          campaignId={campaign.id}
                          person={{
                            ...recent.who,
                            class_key: stash.people.find(
                              (person) => person.character_id === recent.who!.character_id,
                            )?.class_key,
                          }}
                          size={32}
                        />
                      )
                    }
                    onOpen={gone ? undefined : () => show({ kind: 'thing', thing })}
                  />
                </li>
              )
            })}
            {leaving && <li>{leaving}</li>}
          </ul>
        )}
      </StashTable>
      {stash.moves.length > 0 && (
        <section className="stash-journal" aria-labelledby="stash-moves">
          <div className="stash-journal-head">
            <h2 id="stash-moves" ref={movesTitle} tabIndex={-1}>
              {t('stash.moves')}
            </h2>
            {many && (
              <Button variant="subtle" onClick={() => goTo(title.current)}>
                {t('stash.toThings')}
              </Button>
            )}
          </div>
          <MovesList
            campaignId={campaign.id}
            of="things"
            stash={stash}
            givingBack={giver.pending ? returning : null}
            unknown={giver.reason === 'lost' ? returning : null}
            onGiveBack={
              acts
                ? (move: StashMove, name) => giveBack(move.group_id, name, movesTitle.current)
                : undefined
            }
          />
        </section>
      )}
      {open?.kind === 'thing' && (
        <ThingSheet
          key={open.thing.key}
          campaignId={campaign.id}
          thing={live ?? open.thing}
          gone={!live}
          went={live ? '' : wentTo(open.thing)}
          stash={stash}
          acts={acts}
          why={why}
          writer={writer}
          Readout={Readout}
          onTake={(amount, wear) =>
            moveLots(
              live ?? open.thing,
              amount,
              me!.character_id,
              (item) => ({ text: t('stash.taken', { item }) }),
              true,
              wear ? (item) => void wearIt(open.thing, item) : undefined,
            )
          }
          onGive={(amount, person) =>
            moveLots(
              live ?? open.thing,
              amount,
              person.character_id,
              (item) => ({ text: t('stash.given', { name: person.name, item }) }),
              false,
            )
          }
          onRemove={(amount) =>
            moveLots(
              live ?? open.thing,
              amount,
              null,
              (item) => ({ text: t('stash.removed', { item }) }),
              false,
            )
          }
          onClose={() => closeThing(open.thing.key)}
        />
      )}
      {open?.kind === 'purse' && (
        <PurseSheet
          campaignId={campaign.id}
          stash={stash}
          acts={acts}
          writer={writer}
          onShared={(text) => {
            setOpen(null)
            setNotice({ text })
            focusWhenReady(() => purseButton.current)
          }}
          onClose={() => {
            setOpen(null)
            focusWhenReady(() => purseButton.current)
          }}
        />
      )}
      {open?.kind === 'leave' && me && (
        <LeaveSheet
          campaignId={campaign.id}
          characterId={me.character_id}
          writer={writer}
          onClose={() => {
            setOpen(null)
            focusWhenReady(() => leaveButton.current)
          }}
        />
      )}
      {shown && !open && (
        <FootNotice
          text={shown.text}
          failed={shown.failed}
          busy={giver.pending}
          action={
            back
              ? {
                  icon: <Undo2 size={18} aria-hidden="true" />,
                  label: t(
                    giver.pending
                      ? 'stash.givingBack'
                      : shown.unknown
                        ? 'common.retry'
                        : 'stash.giveBack',
                  ),
                  onPress: () => {
                    const taken = stash.moves.find((move) => move.group_id === back)
                    giveBack(
                      back,
                      taken?.item ? movedName(taken.item, language) : null,
                      title.current,
                    )
                  },
                }
              : undefined
          }
          onClose={(pressed) => {
            giver.reset()
            setNotice(null)
            // The cross goes with the notice: back to where the keyboard was before it.
            if (pressed)
              focusWhenReady(() => (before.current?.isConnected ? before.current : title.current), {
                preventScroll: true,
              })
          }}
        />
      )}
    </div>
  )
}
