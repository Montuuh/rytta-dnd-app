import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query'
import type { CheatPin } from '@/shared/api/cheat-functions'
import { ownSheetKey, type PaperPlace } from './data/papers'
import { loadOwnSheet, reasonOf, setPin, type OwnSheet } from './data/repository'
import { withPin } from './domain/pins'

export const ownSheetQuery = (place: PaperPlace) =>
  queryOptions({
    queryKey: ownSheetKey(place),
    queryFn: ({ signal }) => loadOwnSheet(place.campaignId, signal),
    retry: (count, error) => count < 1 && reasonOf(error) !== 'forbidden',
  })

type PinChange = { pin: CheatPin; pinned: boolean }

/** Pins or unpins, at once on the screen and after on the server, one at a time. */
export function useSetPin(
  place: PaperPlace,
  onFailure: (error: unknown, change: PinChange) => void,
) {
  const cache = useQueryClient()
  const { queryKey } = ownSheetQuery(place)
  const mutationKey = [...queryKey, 'pin']
  const change = (next: (pins: readonly CheatPin[]) => CheatPin[]) =>
    cache.setQueryData<OwnSheet | null>(
      queryKey,
      (sheet) => sheet && { ...sheet, pins: next(sheet.pins) },
    )
  return useMutation({
    mutationKey,
    scope: { id: mutationKey.join('/') },
    mutationFn: ({ pin, pinned }: PinChange) => setPin(place.campaignId, pin, pinned),
    onMutate: async ({ pin, pinned }) => {
      await cache.cancelQueries({ queryKey, exact: true })
      change((pins) => withPin(pins, pin, pinned))
    },
    onSuccess(pins) {
      // With another change behind this one, that one has the last word.
      if (cache.isMutating({ mutationKey }) === 1) change(() => pins)
    },
    onError(error, wanted) {
      change((pins) => withPin(pins, wanted.pin, !wanted.pinned))
      onFailure(error, wanted)
    },
    // The reading that was stopped, or what a failure left unknown.
    onSettled: () => {
      if (cache.isMutating({ mutationKey }) === 1)
        void cache.invalidateQueries({ queryKey, exact: true })
    },
  })
}
