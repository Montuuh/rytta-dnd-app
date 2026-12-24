import {
  QueryClient,
  type InvalidateOptions,
  type InvalidateQueryFilters,
  type Query,
  type QueryKey,
} from '@tanstack/react-query'

/** It is on its way and nothing is on screen yet. One that waits for the connection has not left. */
const isFirstReading = ({ state }: Query) =>
  state.data === undefined && state.fetchStatus === 'fetching'

type Reach = NonNullable<InvalidateQueryFilters['refetchType']>
/** Which screens read again after two signals: two different sets of them are everything. */
const both = (one: Reach, other: Reach): Reach =>
  one === 'none' ? other : other === 'none' || other === one ? one : 'all'

/**
 * RYT-267. Whatever says that something changed (a live signal, an operation) asks for it to be read
 * again. The library leaves the reading in flight for a new one, except while there is nothing on
 * screen: then it keeps that first reading, which may have left before the change, and the screen
 * learned of it at its next poll. Here a first reading that was told of a change is followed by one more.
 */
export class LiveQueryClient extends QueryClient {
  /** The first readings that were told of a change, and which screens have to read again. */
  readonly #told = new Map<Query, { reach: Reach; again: Promise<void> }>()

  override invalidateQueries<TTaggedQueryKey extends QueryKey = QueryKey>(
    filters?: InvalidateQueryFilters<TTaggedQueryKey>,
    options?: InvalidateOptions,
  ): Promise<void> {
    const first = this.getQueryCache().findAll(filters).filter(isFirstReading)
    const asked = super.invalidateQueries(filters, options)
    if (first.length === 0) return asked
    const reach = filters?.refetchType ?? 'active'
    const again = first.map((query) => ({ query, done: this.#follow(query, reach, options) }))
    // Whoever waits, waits for what the library would have read for them.
    const waited = again.filter(
      ({ query }) => reach !== 'none' && (reach === 'all' || query.isActive()),
    )
    return Promise.all([asked, ...waited.map(({ done }) => done)]).then(() => {})
  }

  /** Several signals during one reading ask for one more, not for one each. */
  #follow(query: Query, reach: Reach, options?: InvalidateOptions): Promise<void> {
    const told = this.#told.get(query)
    if (told) {
      told.reach = both(told.reach, reach)
      return told.again
    }
    const entry = { reach, again: Promise.resolve() }
    entry.again = this.#ended(query).then((stale) => {
      if (!stale) return
      return super.invalidateQueries(
        { queryKey: query.queryKey, exact: true, refetchType: entry.reach },
        options,
      )
    })
    this.#told.set(query, entry)
    return entry.again
  }

  /**
   * How the reading in flight ends: true when its answer, a refusal included, may be from before the
   * change. A new try or another reading leaves after it; one that was cancelled brings nothing.
   */
  #ended(query: Query): Promise<boolean> {
    return new Promise((resolve) => {
      const stop = this.getQueryCache().subscribe((event) => {
        if (event.query !== query) return
        // Something written by hand meanwhile: the reading goes on, and would write over it.
        if (event.type === 'updated' && event.action.type === 'success' && event.action.manual)
          return
        const kind = event.type === 'updated' ? event.action.type : event.type
        const answered = kind === 'success' || kind === 'error'
        if (!answered && !['failed', 'fetch', 'setState', 'removed'].includes(kind)) return
        stop()
        this.#told.delete(query)
        resolve(answered)
      })
    })
  }
}
