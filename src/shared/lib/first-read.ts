/**
 * Whether a query is on its very first try. A reader that has to choose what to draw waits for it;
 * after a failure, or without a connection, it goes on with what it has, and asking again (which
 * counts its failures from zero) does not make it wait again.
 */
export const firstRead = (query: {
  isLoading: boolean
  isFetched: boolean
  failureCount: number
}) => query.isLoading && !query.isFetched && query.failureCount === 0
