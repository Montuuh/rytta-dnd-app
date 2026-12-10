import { useState, type ReactNode } from 'react'
import { Accordion, Button, Group, NumberInput, Select, Stack, Text } from '@mantine/core'
import { useReducedMotion } from '@mantine/hooks'
import { useTranslation } from 'react-i18next'
import { Drawer, Modal } from '@/shared/ui/overlays'
import { usePhone } from '@/shared/ui/use-viewport'
import { useThreadWrites } from '../threads-api'
import { groupChanges, type WorldChange } from '../domain/book-world'
import type { Chronicle, Person } from '../domain/chronicle'
import type { Plot, Thread, ThreadKind } from '../domain/threads'
import { useSaveFailed, useUndoNotice } from './feedback'
import { KindMark } from './thread-look'
import { useFulfil } from './use-world-writes'
import { factText } from './words'

/** RYT-217: what the book can change in the world, and the trace it leaves (B12, B13, B14 A).
 * The whole table may change the world from the book; every change has a history and Undo. */

export type WorldAction = { kind: 'thread'; person: Person } | { kind: 'fulfil'; plot: Plot } | null

/** A dialog of the book: a bottom sheet on the phone, like the notes (review m8), a modal elsewhere. */
function BookDialog({
  title,
  onClose,
  children,
}: {
  title: string
  onClose: () => void
  children: ReactNode
}) {
  const { t } = useTranslation()
  const phone = usePhone()
  const close = { 'aria-label': t('common.close'), size: 44 }
  return phone ? (
    <Drawer
      opened
      onClose={onClose}
      position="bottom"
      size="auto"
      title={title}
      closeButtonProps={close}
      classNames={{ content: 'chr-sheet', body: 'chr-book-drawer' }}
    >
      {children}
    </Drawer>
  ) : (
    <Modal opened onClose={onClose} title={title} centered closeButtonProps={close}>
      {children}
    </Modal>
  )
}

/** The dialogs a chapter opens from its blocks and mentions. A status or a milestone is written in
 * the person card's own composer (see PersonCard `compose`). */
export function WorldDialogs({
  action,
  chronicle,
  episode,
  kinds,
  onClose,
}: {
  action: WorldAction
  chronicle: Chronicle
  episode: number
  kinds: readonly ThreadKind[]
  onClose: () => void
}) {
  if (!action) return null
  if (action.kind === 'fulfil')
    return <FulfilDialog plot={action.plot} episode={episode} onClose={onClose} />
  return (
    <ThreadDialog
      from={action.person}
      chronicle={chronicle}
      episode={episode}
      kinds={kinds}
      onClose={onClose}
    />
  )
}

/** Marking a prophecy fulfilled asks the episode, the chapter's by default (B3 A). */
function FulfilDialog({
  plot,
  episode,
  onClose,
}: {
  plot: Plot
  episode: number
  onClose: () => void
}) {
  const { t } = useTranslation()
  const fulfil = useFulfil()
  const [at, setAt] = useState<number | string>(Math.max(episode, plot.from_episode))
  const value = typeof at === 'number' ? at : Number.parseInt(at, 10)
  const valid = Number.isInteger(value) && value >= plot.from_episode
  const [busy, setBusy] = useState(false)
  return (
    <BookDialog title={t('book.prophecy.fulfilTitle')} onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault()
          if (!valid) return
          setBusy(true)
          void fulfil(plot, value)
            .then((done) => done && onClose())
            .finally(() => setBusy(false))
        }}
      >
        <Stack gap="md">
          <Text className="user-copy">{plot.body}</Text>
          <NumberInput
            label={t('book.prophecy.fulfilEpisode')}
            min={plot.from_episode}
            max={9999}
            value={at}
            onChange={setAt}
            allowDecimal={false}
            data-autofocus
            error={valid ? undefined : t('book.prophecy.fulfilTooEarly', { n: plot.from_episode })}
          />
          <Group justify="flex-end">
            <Button type="submit" mih={44} loading={busy} disabled={!valid}>
              {t('book.prophecy.fulfil')}
            </Button>
          </Group>
        </Stack>
      </form>
    </BookDialog>
  )
}

/** A new thread from someone, valid from the chapter's episode (B12 A). */
function ThreadDialog({
  from,
  chronicle,
  episode,
  kinds,
  onClose,
}: {
  from: Person
  chronicle: Chronicle
  episode: number
  kinds: readonly ThreadKind[]
  onClose: () => void
}) {
  const { t } = useTranslation()
  const phone = usePhone()
  const writes = useThreadWrites()
  const failed = useSaveFailed()
  const undo = useUndoNotice()
  const [to, setTo] = useState<string | null>(null)
  const [kind, setKind] = useState<string | null>(kinds[0]?.id ?? null)
  const [busy, setBusy] = useState(false)
  const people = chronicle.people
    .filter((person) => !person.archived && person.id !== from.id)
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((person) => ({ value: person.id, label: person.name }))
  const create = async () => {
    if (!to || !kind) return
    const id = crypto.randomUUID()
    setBusy(true)
    try {
      const saved = await writes.thread.mutateAsync({
        id,
        revision: null,
        draft: {
          from_person: from.id,
          to_person: to,
          kind_id: kind,
          motive: '',
          certainty: 'confirmed',
          from_episode: episode,
          until_episode: null,
          picture_id: null,
          dm_only: false,
        },
      })
      onClose()
      undo(t('book.world.threadMade', { n: episode }), async () => {
        try {
          await writes.removeThread.mutateAsync({ id, revision: saved.revision })
        } catch (error) {
          failed(error)
        }
      })
    } catch (error) {
      failed(error)
    } finally {
      setBusy(false)
    }
  }
  return (
    <BookDialog title={t('threads.connect.title', { name: from.name })} onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault()
          void create()
        }}
      >
        <Stack gap="md">
          <Select
            label={t('threads.connect.person')}
            placeholder={t('threads.connect.personPlaceholder')}
            data={people}
            value={to}
            onChange={setTo}
            searchable
            // Focus without opening the list: one Escape closes the dialog (review n2). The phone
            // starts on the sheet, so its keyboard does not cover the choices.
            openOnFocus={false}
            data-autofocus={phone ? undefined : true}
            nothingFoundMessage={t('threads.searchNone')}
          />
          <div className="thr-field" role="radiogroup" aria-label={t('threads.connect.kind')}>
            <Text component="span" className="thr-field-label" aria-hidden="true">
              {t('threads.connect.kind')}
            </Text>
            <div className="thr-kind-choices">
              {kinds.map((k) => (
                <button
                  key={k.id}
                  type="button"
                  role="radio"
                  aria-checked={kind === k.id}
                  className="thr-kind-choice"
                  onClick={() => setKind(k.id)}
                >
                  <KindMark kind={k} />
                  <span className="user-copy">{k.name}</span>
                </button>
              ))}
            </div>
          </div>
          <Text size="sm" c="dimmed">
            {t('book.world.fromEpisode', { n: episode })}
          </Text>
          <Group justify="flex-end">
            <Button type="submit" mih={44} loading={busy} disabled={!to || !kind}>
              {t('threads.connect.create')}
            </Button>
          </Group>
        </Stack>
      </form>
    </BookDialog>
  )
}

/**
 * "What changed in this chapter", at the end of the chapter (B13 A), gathered for reading (round
 * ten, L1 A): each person once with all of theirs, the threads together by kind, and the plot
 * threads with their count. People start open; the rest opens on a tap.
 */
export function WorldChangesList({
  changes,
  people,
  kinds,
}: {
  changes: readonly WorldChange[]
  people: ReadonlyMap<string, Person>
  kinds: readonly ThreadKind[]
}) {
  const { t } = useTranslation()
  const still = useReducedMotion()
  if (changes.length === 0) return null
  const groups = groupChanges(changes)
  const name = (id: string) => people.get(id)?.name ?? t('book.someone')
  // Threads of one kind on one line: "Compañeros: Lilia y Bío, Mauro y Lilia".
  const byKind = (threads: readonly Thread[]) => {
    const lines = new Map<string, string[]>()
    for (const thread of threads) {
      const kind = kinds.find((k) => k.id === thread.kind_id)?.name ?? ''
      const pair = t('book.world.pair', {
        from: name(thread.from_person),
        to: name(thread.to_person),
      })
      lines.set(kind, [...(lines.get(kind) ?? []), pair])
    }
    return [...lines.entries()].map(([kind, pairs]) => ({ lead: kind, text: pairs.join(' · ') }))
  }
  const sections = [
    {
      key: 'people',
      title: t('book.world.people'),
      count: groups.people.length,
      lines: groups.people.map(({ person, first, facts }) => ({
        lead: person.name,
        text: [
          first ? t('book.world.first') : null,
          // A first appearance already says they are there; "alive" adds nothing to it.
          ...facts
            .filter((fact) => !(first && fact.kind === 'status' && fact.status === 'alive'))
            .map((fact) => (fact.kind === 'status' ? factText(t, fact) : fact.body)),
        ]
          .filter(Boolean)
          .join(' · '),
      })),
    },
    {
      key: 'started',
      title: t('book.world.threadsStarted', { count: groups.started.length }),
      lines: byKind(groups.started),
    },
    {
      key: 'ended',
      title: t('book.world.threadsEnded', { count: groups.ended.length }),
      lines: byKind(groups.ended),
    },
    {
      key: 'opened',
      title: t('book.world.plotsOpened', { count: groups.opened.length }),
      lines: groups.opened.map((plot) => ({ lead: '', text: plot.body })),
    },
    {
      key: 'closed',
      title: t('book.world.plotsClosed', { count: groups.closed.length }),
      lines: groups.closed.map((plot) => ({ lead: '', text: plot.body })),
    },
  ].filter((section) => section.lines.length > 0)
  return (
    <section className="chr-book-changes" aria-labelledby="chr-book-changes-title">
      <h3 id="chr-book-changes-title">{t('book.world.title')}</h3>
      <Accordion
        multiple
        order={4}
        transitionDuration={still ? 0 : undefined}
        chevronPosition="right"
        defaultValue={groups.people.length > 0 ? ['people'] : []}
        classNames={{
          item: 'chr-book-changes-item',
          control: 'chr-book-changes-control',
          panel: 'chr-book-changes-panel',
        }}
      >
        {sections.map((section) => (
          <Accordion.Item key={section.key} value={section.key}>
            <Accordion.Control>
              {section.title}
              {section.count !== undefined && (
                <span className="chr-book-changes-count">{section.count}</span>
              )}
            </Accordion.Control>
            <Accordion.Panel>
              <ul>
                {section.lines.map(({ lead, text }, i) => (
                  <li key={i} className="user-copy">
                    {lead && <span className="chr-book-changes-lead">{lead}: </span>}
                    {text}
                  </li>
                ))}
              </ul>
            </Accordion.Panel>
          </Accordion.Item>
        ))}
      </Accordion>
    </section>
  )
}
