import { Stack, Switch, Text } from '@mantine/core'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/features/auth'
import { takeablePackItemsQuery, useSetPlayersTakePackItems } from '../api'
import './catalogue.css'

/**
 * RYT-222 (P6 A): the DM's switch letting Players take common items of the campaign's packs on
 * their own. Off by default; off, Players take only the basic items already in the storeroom.
 * RYT-228 moved it to the storeroom's ··· menu and the item pack's page in Content.
 */
export function TakePackItemsSwitch({
  campaignId,
  onChanged,
}: {
  campaignId: string
  onChanged?: () => void
}) {
  const { t } = useTranslation()
  const { state } = useAuth()
  const setting = useQuery(takeablePackItemsQuery(state.user!.id, campaignId, ''))
  const save = useSetPlayersTakePackItems(campaignId)
  const enabled = save.isPending ? save.variables === true : setting.data?.enabled === true
  return (
    <Stack gap={4}>
      <Switch
        className="take-switch"
        size="md"
        checked={enabled}
        disabled={!setting.data}
        aria-busy={save.isPending || undefined}
        label={t('items.take.switch')}
        description={t(enabled ? 'items.take.switchOn' : 'items.take.switchOff')}
        onChange={(event) => {
          if (save.isPending) return
          onChanged?.()
          save.mutate(event.currentTarget.checked)
        }}
      />
      {save.isError && (
        <Text size="sm" c="red" role="alert">
          {t('items.take.switchError')}
        </Text>
      )}
    </Stack>
  )
}
