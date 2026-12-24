import { useEffect, useMemo, useRef, useState } from 'react'
import { Alert, Button, Text, TextInput } from '@mantine/core'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, Search } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/features/auth'
import { showsData } from '@/features/campaigns'
import { inventoryQuery, Stepper } from '@/features/inventory'
import { rankSearch } from '@/shared/lib/search-rank'
import { focusLost } from '@/shared/ui/focus-lost'
import { focusWhenReady } from '@/shared/ui/focus-when-ready'
import { useTouch } from '@/shared/ui/use-viewport'
import type { StashWriter } from '../api'
import { pickLots, pile, thingName, type Thing } from '../domain/things'
import { withCount } from './format'
import { ActButton, StashSheet, WriteFailure } from './parts'
import { searchFrom, ThingTile } from './thing-tile'
import { ThingPicture } from './thing-picture'
import { useKept } from './use-kept'

/** RYT-265 (G3): "Dejar algo", the loose things of one's own satchel on the same wood. */
export function LeaveSheet({
  campaignId,
  characterId,
  writer,
  onClose,
}: {
  campaignId: string
  characterId: string
  writer: StashWriter
  onClose: () => void
}) {
  const { t, i18n } = useTranslation()
  const { state } = useAuth()
  const satchel = useQuery(inventoryQuery(state.user!.id, campaignId, characterId))
  const [search, setSearch] = useState('')
  const [chosen, setChosen] = useState<Thing | null>(null)
  const [wanted, setWanted] = useState<number | null>(1)
  const [said, setSaid] = useState<string | null>(null)
  const list = useRef<HTMLDivElement>(null)
  const nothing = useRef<HTMLParagraphElement>(null)
  const language = i18n.language
  const things = useMemo(() => {
    const definitions = new Map(satchel.data?.definitions.map((entry) => [entry.id, entry]))
    return pile(
      (satchel.data?.stacks ?? []).flatMap((stack) => {
        const definition = definitions.get(stack.definition_id)
        return definition && !stack.equipped_slot ? [{ ...stack, definition }] : []
      }),
    )
  }, [satchel.data])
  // What the satchel holds now, not what it held when the thing was touched.
  const there = chosen && (things.find((entry) => entry.key === chosen.key) ?? null)
  const thing = useKept(there, writer.held)
  // It is not there any more, pressed or not: back to the list, which says so.
  if (chosen && !thing && satchel.data) {
    setChosen(null)
    setSaid(t('stash.notLoose', { name: thingName(chosen, language) }))
  }
  const step = useRef<HTMLDivElement>(null)
  const touch = useTouch()
  const picked = chosen?.key
  const stood = useRef(picked)
  useEffect(() => {
    if (stood.current === picked) return
    stood.current = picked
    // What was pressed went with the list, or with the thing. A finger does not want the keys over
    // the sheet to change an amount that has its two buttons.
    if (picked) {
      const field = step.current?.querySelector('input')
      ;(touch || !field
        ? step.current?.querySelector<HTMLElement>('.stash-act-main')
        : field
      )?.focus()
    } else if (focusLost()) (list.current ?? nothing.current)?.focus()
  }, [picked, touch])
  const found = rankSearch(things, search, (entry) => [
    thingName(entry, language),
    entry.definition.name,
  ])
  const back = (key: string) => {
    setChosen(null)
    writer.reset()
    focusWhenReady(
      () =>
        [...(list.current?.querySelectorAll<HTMLElement>('[data-thing]') ?? [])].find(
          (tile) => tile.dataset.thing === key,
        ) ??
        list.current ??
        nothing.current,
      // The sheet stays: focus inside it has moved on, it is not on its way out.
      { leaving: null },
    )
  }
  if (chosen && thing) {
    const shown = thing
    const amount = Math.min(wanted ?? 1, shown.quantity)
    const name = thingName(shown, language)
    return (
      <StashSheet
        title={<span className="user-copy">{name}</span>}
        busy={writer.pending}
        content={chosen.key}
        onClose={onClose}
      >
        {/* The same line as the list's, so that a reader hears it change. */}
        <p role="status" className="visually-hidden">
          {`${name}. ${t('stash.have', { n: shown.quantity })}`}
        </p>
        <div className="stash-plate stash-wood">
          <ThingPicture item={shown.definition} image={shown.image_path} size={132} />
          <p className="stash-plate-word">{t('stash.have', { n: shown.quantity })}</p>
        </div>
        {shown.notes && <p className="stash-line">{t('stash.noteGoes')}</p>}
        <WriteFailure writer={writer} />
        <div className="stash-act" ref={step}>
          {shown.quantity > 1 && (
            <Stepper
              label={t('stash.amount')}
              hideLabel
              min={1}
              max={shown.quantity}
              required
              longPress
              disabled={writer.held}
              value={amount}
              onChange={setWanted}
            />
          )}
          <ActButton
            writer={writer}
            kind="leave"
            busy={t('stash.leaving')}
            className="stash-act-main"
            onAct={() =>
              writer.send(
                {
                  kind: 'leave',
                  characterId,
                  lines: pickLots(shown, amount).map(({ lot_id, quantity }) => ({
                    item_id: lot_id,
                    quantity,
                  })),
                },
                (answer) => {
                  setSaid(t('stash.left', { item: withCount(name, answer.quantity ?? amount) }))
                  back(shown.key)
                },
              )
            }
          >
            {shown.quantity > 1 ? t('stash.leaveSome', { n: amount }) : t('stash.leave')}
          </ActButton>
        </div>
        <Button
          variant="subtle"
          leftSection={<ArrowLeft size={18} aria-hidden="true" />}
          aria-disabled={writer.pending || undefined}
          onClick={() => !writer.pending && back(shown.key)}
        >
          {t('stash.back')}
        </Button>
      </StashSheet>
    )
  }
  return (
    <StashSheet
      title={t('stash.leaveSomething')}
      busy={writer.pending}
      content="list"
      onClose={onClose}
    >
      <p role="status" className="stash-line" data-empty={said ? undefined : ''}>
        {said}
      </p>
      {satchel.isPending && <Text role="status">{t('common.loading')}</Text>}
      {!showsData(satchel) && (
        <Alert color="red" role="alert">
          {t('query.error')}{' '}
          <Button variant="subtle" onClick={() => void satchel.refetch()}>
            {t('common.retry')}
          </Button>
        </Alert>
      )}
      {satchel.data && things.length === 0 && (
        <Text ref={nothing} tabIndex={-1}>
          {t('stash.nothingLoose')}
        </Text>
      )}
      {things.length >= searchFrom && (
        <TextInput
          type="search"
          aria-label={t('stash.searchOwn')}
          placeholder={t('stash.searchHint')}
          leftSection={<Search size={16} aria-hidden="true" />}
          value={search}
          onChange={(event) => setSearch(event.currentTarget.value)}
        />
      )}
      {things.length > 0 && (
        // It takes the keyboard when the thing it was on has gone, and says what it holds.
        <div
          className="stash-table stash-wood"
          ref={list}
          tabIndex={-1}
          role="group"
          aria-label={t('stash.loose')}
        >
          {found.length > 0 ? (
            <ul className="stash-grid">
              {found.map((entry) => (
                <li key={entry.key}>
                  <ThingTile
                    thing={entry}
                    onOpen={() => {
                      setSaid(null)
                      setWanted(1)
                      writer.reset()
                      setChosen(entry)
                    }}
                  />
                </li>
              ))}
            </ul>
          ) : (
            <p className="stash-nothing">{t('stash.noMatches')}</p>
          )}
        </div>
      )}
    </StashSheet>
  )
}
