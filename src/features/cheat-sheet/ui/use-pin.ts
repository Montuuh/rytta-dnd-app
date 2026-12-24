import { useCallback } from 'react'
import { notifications } from '@mantine/notifications'
import { useTranslation } from 'react-i18next'
import type { CheatPin } from '@/shared/api/cheat-functions'
import { useSetPin } from '../api'
import type { PaperPlace } from '../data/papers'
import { reasonOf } from '../data/repository'
import { mostPins } from '../domain/pins'

/** Pins or unpins. What fails is said over whatever screen the DM is on by then. */
export function usePin(place: PaperPlace) {
  const { t } = useTranslation()
  const { mutate } = useSetPin(place, (error, { pin: { name }, pinned }) =>
    notifications.show({
      id: 'cheat-pin',
      color: 'red',
      autoClose: 8000,
      message:
        reasonOf(error) === 'full'
          ? t('cheat.pin.full', { most: mostPins })
          : t(pinned ? 'cheat.pin.addFailed' : 'cheat.pin.removeFailed', { name }),
    }),
  )
  return useCallback((pin: CheatPin, pinned: boolean) => mutate({ pin, pinned }), [mutate])
}
