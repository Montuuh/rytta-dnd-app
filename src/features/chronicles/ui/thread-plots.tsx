import { useId, useRef, useState } from 'react'
import { Button, Text, TextInput } from '@mantine/core'
import { Check, Lock, Search } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { focusWhenReady } from '@/shared/ui/focus-when-ready'
import { plotsByReach } from '../domain/around'
import { fold } from '../domain/chronicle'
import type { Plot } from '../domain/threads'
import { useMapView } from './thread-context'

const isClosed = (plot: Plot, episode: number) =>
  plot.closed_episode !== null && plot.closed_episode <= episode

/**
 * H2 A: the loose ends beside the map (a column on the tablet, a sheet on the phone) and in the
 * list. RYT-274: by whom they touch, each settled from its own row. Picking one rings its people on
 * the map and opens it.
 */
export function PlotList({
  plots,
  party,
  active,
  onPick,
  onResolve,
  searchable = false,
}: {
  plots: Plot[]
  /** The table's own people. */
  party: ReadonlySet<string>
  active: string | null
  onPick: (plot: Plot) => void
  onResolve: (plot: Plot) => Promise<void>
  /** With a search of its own; in the list, the toolbar's search filters them. */
  searchable?: boolean
}) {
  const { t } = useTranslation()
  const view = useMapView()
  const [search, setSearch] = useState('')
  const root = useRef<HTMLDivElement>(null)
  const base = useId()
  if (plots.length === 0)
    return (
      <Text c="dimmed" size="sm">
        {t('threads.plots.empty')}
      </Text>
    )
  const needle = fold(search.trim())
  const names = (plot: Plot) => plot.people.flatMap((id) => view.people.get(id)?.name ?? [])
  const shown = plots.filter(
    (plot) => !needle || [plot.body, ...names(plot)].some((text) => fold(text).includes(needle)),
  )
  const reach = plotsByReach(
    shown.filter((plot) => !isClosed(plot, view.episode)),
    party,
  )
  const groups = [
    { key: 'party', plots: reach.party },
    { key: 'world', plots: reach.world },
    { key: 'nobody', plots: reach.nobody },
    { key: 'resolved', plots: shown.filter((plot) => isClosed(plot, view.episode)) },
  ] as const
  // The episode tells them apart only when they do not all start at the same one.
  const dated = new Set(plots.map((plot) => plot.from_episode)).size > 1
  const resolve = async (plot: Plot, pressed: HTMLElement) => {
    const ticks = [...(root.current?.querySelectorAll<HTMLElement>('.thr-plot-resolve') ?? [])]
    const at = ticks.indexOf(pressed)
    const next = (ticks[at + 1] ?? ticks[at - 1])?.dataset.plot
    await onResolve(plot)
    // Its row goes to the settled ones once the map is read again: the keyboard goes to the next one
    // still open, else to the list.
    focusWhenReady(
      () =>
        (next &&
          root.current?.querySelector<HTMLElement>(
            `.thr-plot-resolve[data-plot="${CSS.escape(next)}"]`,
          )) ||
        root.current,
      { from: pressed, preventScroll: true },
    )
  }
  return (
    <div ref={root} className="thr-plots-groups" tabIndex={-1}>
      {searchable && (
        <TextInput
          type="search"
          className="thr-plots-search"
          aria-label={t('threads.plots.search')}
          placeholder={t('threads.plots.search')}
          leftSection={<Search size={16} aria-hidden="true" />}
          value={search}
          onChange={(event) => setSearch(event.currentTarget.value)}
        />
      )}
      {shown.length === 0 && (
        <Text c="dimmed" size="sm" role="status">
          {t('threads.list.none')}
        </Text>
      )}
      {groups.map(
        (group) =>
          group.plots.length > 0 && (
            <section key={group.key} aria-labelledby={`${base}-${group.key}`}>
              <h3 id={`${base}-${group.key}`} className="thr-plots-group">
                {t(`threads.plots.${group.key}`)}
                <span className="chr-meta">{group.plots.length}</span>
              </h3>
              <ul className="thr-plots">
                {group.plots.map((plot) => {
                  const people = names(plot)
                  const closed = group.key === 'resolved'
                  const some = people.slice(0, 3).join(', ')
                  const who =
                    people.length > 3
                      ? t('threads.plot.whoMore', { names: some, count: people.length - 3 })
                      : some
                  const words = [
                    closed ? t('threads.plot.closedAt', { number: plot.closed_episode }) : who,
                    !closed && dated && t('chronicles.ep', { number: plot.from_episode }),
                  ].filter(Boolean)
                  return (
                    <li key={plot.id} className="thr-plot-item" data-closed={closed || undefined}>
                      <button
                        type="button"
                        id={`${base}-${plot.id}`}
                        className="thr-plot-row"
                        aria-current={active === plot.id || undefined}
                        onClick={() => onPick(plot)}
                      >
                        <span className="thr-plot-row-body user-copy">
                          {plot.dm_only && <Lock size={12} aria-label={t('chronicles.dmOnly')} />}
                          {plot.body}
                        </span>
                      </button>
                      <span className="thr-plot-row-who user-copy">{words.join(' · ')}</span>
                      {!closed && (
                        <Button
                          variant="subtle"
                          size="sm"
                          className="thr-plot-resolve"
                          data-plot={plot.id}
                          title={t('threads.plot.resolve')}
                          aria-describedby={`${base}-${plot.id}`}
                          leftSection={<Check size={18} aria-hidden="true" />}
                          onClick={(event) => void resolve(plot, event.currentTarget)}
                        >
                          {t('threads.plot.resolve')}
                        </Button>
                      )}
                    </li>
                  )
                })}
              </ul>
            </section>
          ),
      )}
    </div>
  )
}
