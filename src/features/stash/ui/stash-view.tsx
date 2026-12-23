import { useMemo, useRef, useState, type ComponentProps } from 'react'
import { Alert, Button, TextInput, UnstyledButton } from '@mantine/core'
import { useQuery } from '@tanstack/react-query'
import { Plus, Search } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/features/auth'
import {
  keepsStaleData,
  QueryFeedback,
  StaleLine,
  useCampaign,
  useCampaignView,
} from '@/features/campaigns'
import { catalogueQuery, LootDrawer, type InventoryPage } from '@/features/inventory'
import { rankSearch } from '@/shared/lib/search-rank'
import { focusWhenReady } from '@/shared/ui/focus-when-ready'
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
import { PursePicture } from './thing-picture'
import { ThingSheet } from './thing-sheet'
import { searchFrom, ThingTile } from './thing-tile'
import { useNow } from './use-now'
import './stash.css'

type Props = ComponentProps<NonNullable<ComponentProps<typeof InventoryPage>['stash']>['View']>
type Open = { kind: 'thing'; thing: StashThing } | { kind: 'purse' } | { kind: 'leave' } | null

/** RYT-265 (G1, G3): the group's things on the table, their gold, and who moved what. */
export function StashView({ canAct, noCharacter, Readout }: Props) {
  const { t, i18n } = useTranslation()
  const { state } = useAuth()
  const language = i18n.language
  const campaign = useCampaign()
  const { playerPreview, previewUserId } = useCampaignView()
  const query = useStash(campaign.id)
  const writer = useStashAction(campaign.id)
  const giver = useStashAction(campaign.id)
  const reasonText = useStashReasonText()
  const gp = useGp()
  const now = useNow()
  const [open, setOpen] = useState<Open>(null)
  const [looting, setLooting] = useState(false)
  const [search, setSearch] = useState('')
  const [notice, setNotice] = useState<Notice | null>(null)
  const title = useRef<HTMLHeadingElement>(null)
  const movesTitle = useRef<HTMLHeadingElement>(null)
  const tiles = useRef(new Map<string, HTMLButtonElement>())
  const purseButton = useRef<HTMLButtonElement>(null)
  const leaveButton = useRef<HTMLButtonElement>(null)
  const catalogue = useQuery({
    ...catalogueQuery(state.user!.id, campaign.id),
    enabled: looting,
  })
  const stash = useMemo(
    () => query.data && (playerPreview ? asPlayer(query.data, previewUserId) : query.data),
    [query.data, playerPreview, previewUserId],
  )
  const things = useMemo(() => groupLots(stash?.lots ?? [], language), [stash?.lots, language])

  const usable = stash && (!query.isError || keepsStaleData(query.data, query.error))
  if (!usable)
    return (
      <div className="stash-view">
        {query.isError ? (
          <>
            {noCharacter}
            <Alert color="red" role="alert">
              {t('stash.loadError')}{' '}
              <Button variant="subtle" onClick={() => void query.refetch()}>
                {t('common.retry')}
              </Button>
            </Alert>
          </>
        ) : (
          <TableWaiting />
        )}
      </div>
    )

  const { me } = stash
  const acts = canAct && (stash.dm || Boolean(me?.here))
  const away = me && !me.here ? t('stash.awayMe', { name: me.name }) : null
  const why = away ?? (!stash.dm && !me ? t('stash.needsCharacter') : null)
  const keys = things.map((thing) => thing.key)
  const found = rankSearch(things, things.length >= searchFrom ? search : '', (thing) => [
    thingName(thing, language),
    thing.definition.name,
  ])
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
  ) => {
    const lines = pickLots(thing, amount)
    writer.send(
      characterId ? { kind: 'take', characterId, lines } : { kind: 'remove', lines },
      (answer) => {
        const item = withCount(thingName(thing, language), answer.quantity ?? amount)
        setNotice({ ...said(item), groupId: canGiveBack ? answer.group_id : undefined })
        closeThing(thing.key)
      },
    )
  }
  /** The button that asked goes away: `then` keeps the keyboard near, without moving the page. */
  const giveBack = (groupId: string, item: string | null, then: HTMLElement | null) => {
    if (!me) return
    giver.send({ kind: 'return', characterId: me.character_id, groupId }, () => {
      setNotice({ text: t('stash.givenBack', { item: item ?? t('inventory.ledger.unknownItem') }) })
      focusWhenReady(() => then, { preventScroll: true })
    })
  }
  const recentOf = (thing: StashThing) => recentBy(stash.moves, thing, now)
  const takenBy = (thing: StashThing) => {
    const last = stash.moves.find(
      (move) =>
        move.kind === 'took' &&
        move.item?.definition_id === thing.definition.id &&
        (move.item.custom_name?.trim() || null) === thing.custom_name,
    )
    return last?.who && !last.who.me ? last.who.name : null
  }
  const failed: Notice | null =
    giver.reason && !giver.pending
      ? { text: reasonText(giver.reason), failed: true, groupId: notice?.groupId }
      : null
  const shown = failed ?? notice
  const leaving = acts && (
    <UnstyledButton
      ref={leaveButton}
      className="stash-thing stash-thing-add"
      onClick={() => {
        setNotice(null)
        if (stash.dm) setLooting(true)
        else show({ kind: 'leave' })
      }}
    >
      <span className="stash-add-place" aria-hidden="true">
        <Plus size={28} />
      </span>
      <span className="stash-thing-name">{t('stash.leaveSomething')}</span>
    </UnstyledButton>
  )
  return (
    <div className="stash-view">
      {!me && noCharacter}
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
            <PursePicture size={72} />
            <span className="stash-purse-gold">{gp(stash.gold)}</span>
          </UnstyledButton>
        }
      >
        {things.length >= searchFrom && (
          <TextInput
            type="search"
            className="stash-search"
            aria-label={t('stash.search')}
            placeholder={t('stash.search')}
            leftSection={<Search size={16} aria-hidden="true" />}
            value={search}
            onChange={(event) => setSearch(event.currentTarget.value)}
          />
        )}
        {things.length === 0 && stash.gold === 0 && (
          <p className="stash-nothing">{t('stash.empty')}</p>
        )}
        {things.length > 0 && found.length === 0 && (
          <p className="stash-nothing" role="status">
            {t('stash.noMatches')}
          </p>
        )}
        {(found.length > 0 || leaving) && (
          <ul className="stash-grid" aria-label={t('stash.title')}>
            {found.map((thing) => {
              const recent = recentOf(thing)
              return (
                <li key={thing.key}>
                  <ThingTile
                    thing={thing}
                    ref={(tile) => {
                      if (!tile) return
                      tiles.current.set(thing.key, tile)
                      return () => void tiles.current.delete(thing.key)
                    }}
                    recent={
                      recent?.who
                        ? t('stash.recent', { name: recent.who.name, n: recent.quantity ?? 1 })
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
                    onOpen={() => show({ kind: 'thing', thing })}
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
          <h2 id="stash-moves" ref={movesTitle} tabIndex={-1}>
            {t('stash.moves')}
          </h2>
          <MovesList
            campaignId={campaign.id}
            of="things"
            stash={stash}
            givingBack={giver.action?.kind === 'return' ? giver.action.groupId : null}
            onGiveBack={
              acts
                ? (move: StashMove, item) => giveBack(move.group_id, item, movesTitle.current)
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
          takenBy={live ? null : takenBy(open.thing)}
          stash={stash}
          acts={acts}
          why={why}
          writer={writer}
          Readout={Readout}
          onTake={(amount) =>
            moveLots(
              live ?? open.thing,
              amount,
              me!.character_id,
              (item) => ({ text: t('stash.taken', { item }) }),
              true,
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
      {looting && !catalogue.data && (
        <QueryFeedback
          pending={catalogue.isPending}
          error={catalogue.isError}
          cause={catalogue.error}
          retry={() => void catalogue.refetch()}
        />
      )}
      {looting && catalogue.data && stash.dm && (
        <LootDrawer
          campaignId={campaign.id}
          items={catalogue.data.filter((item) => !item.archived)}
          onDelivered={(text) => setNotice({ text })}
          onClose={() => {
            setLooting(false)
            focusWhenReady(() => leaveButton.current)
          }}
        />
      )}
      {shown && !open && !looting && (
        <FootNotice
          key={shown.text}
          notice={shown}
          busy={giver.pending}
          onGiveBack={(groupId) => {
            const taken = stash.moves.find((move) => move.group_id === groupId)
            giveBack(
              groupId,
              taken?.item
                ? withCount(
                    movedName(taken.item, language),
                    taken.returnable || (taken.quantity ?? 1),
                  )
                : null,
              title.current,
            )
          }}
          onClose={() => {
            giver.reset()
            setNotice(null)
          }}
        />
      )}
    </div>
  )
}
