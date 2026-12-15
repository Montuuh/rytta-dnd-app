import { useState } from 'react'
import {
  Alert,
  Autocomplete,
  Button,
  Group,
  NumberInput,
  Stack,
  Switch,
  TextInput,
} from '@mantine/core'
import { Lock } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Modal } from '@/shared/ui/overlays'
import { useCachedCast, useChronicleWrites, useGroupNames } from '../api'
import { fold, limits, newPerson, snapGroup, type GroupField } from '../domain/chronicle'
import { useSaveFailed } from './feedback'
import { useSecretDefault } from './secret-default'

/**
 * N1 A: names a new person with what the screen already knows: the place or faction of the
 * person open beside the list, and the episode being read as their first appearance.
 */
export function NewPerson({
  initial,
  episode,
  preset,
  onClose,
  onCreated,
  onOpen,
}: {
  initial: string | null
  episode: number
  preset: { place: string; faction: string; field: GroupField } | null
  onClose: () => void
  onCreated: (id: string, name: string) => void
  /** m4: a name already in the cast offers to open that person instead. */
  onOpen?: (id: string) => void
}) {
  const { t } = useTranslation()
  const writes = useChronicleWrites()
  const failed = useSaveFailed()
  const places = useGroupNames('place')
  const factions = useGroupNames('faction')
  const cast = useCachedCast()
  // B2 / R2 A: a secret person is hidden from the first save, not after it.
  const [secret, setSecret] = useSecretDefault(cast.dm)
  const [id, setId] = useState(() => crypto.randomUUID())
  const [name, setName] = useState('')
  const [place, setPlace] = useState('')
  const [faction, setFaction] = useState('')
  const [first, setFirst] = useState<number | null>(episode)
  const [shown, setShown] = useState<string | null>(null)
  // Each opening starts from what was searched and what the screen shows.
  if (initial !== shown) {
    setShown(initial)
    if (initial !== null) {
      setName(initial)
      setPlace(preset?.field === 'place' ? preset.place : '')
      setFaction(preset?.field === 'faction' ? preset.faction : '')
      setFirst(episode)
    }
  }
  const twin = name.trim()
    ? cast.people.find((person) => fold(person.name.trim()) === fold(name.trim()))
    : undefined
  const create = async () => {
    const value = name.trim()
    if (!value) return
    try {
      await writes.person.mutateAsync({
        id,
        revision: null,
        draft: newPerson(value, {
          // M8: a place or faction typed in another case keeps the spelling in use.
          place: snapGroup(place, places).slice(0, limits.place),
          faction: snapGroup(faction, factions).slice(0, limits.faction),
          first_episode: first,
          dm_only: cast.dm && secret,
        }),
      })
      onCreated(id, value)
      setId(crypto.randomUUID())
    } catch (error) {
      failed(error)
    }
  }
  return (
    <Modal
      opened={initial !== null}
      onClose={onClose}
      title={t('chronicles.newPerson')}
      closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
      centered
    >
      <form
        onSubmit={(event) => {
          event.preventDefault()
          void create()
        }}
      >
        <Stack gap="md">
          <TextInput
            label={t('chronicles.newPersonName')}
            value={name}
            maxLength={limits.name}
            required
            data-autofocus
            onChange={(event) => setName(event.currentTarget.value)}
          />
          {twin && (
            <Alert variant="light" color="yellow" p="sm">
              <Group gap="xs" justify="space-between" wrap="wrap">
                <span className="user-copy">
                  {twin.place
                    ? t('chronicles.twinPlace', { name: twin.name, place: twin.place })
                    : t('chronicles.twin', { name: twin.name })}
                </span>
                {onOpen && (
                  <Button size="sm" variant="default" onClick={() => onOpen(twin.id)}>
                    {t('chronicles.twinOpen')}
                  </Button>
                )}
              </Group>
            </Alert>
          )}
          <Group grow align="flex-start" wrap="wrap">
            <Autocomplete
              label={t('chronicles.field.place')}
              data={places.map((entry) => entry.name)}
              value={place}
              maxLength={limits.place}
              comboboxProps={{ withinPortal: true }}
              onChange={setPlace}
            />
            <Autocomplete
              label={t('chronicles.field.faction')}
              data={factions.map((entry) => entry.name)}
              value={faction}
              maxLength={limits.faction}
              comboboxProps={{ withinPortal: true }}
              onChange={setFaction}
            />
          </Group>
          <NumberInput
            className="chr-new-first"
            label={t('chronicles.field.firstEpisode')}
            placeholder={t('chronicles.empty.firstEpisode')}
            value={first ?? ''}
            min={1}
            max={999}
            allowDecimal={false}
            allowNegative={false}
            hideControls
            inputMode="numeric"
            onChange={(value) => setFirst(typeof value === 'number' ? value : null)}
          />
          {cast.dm && (
            <Switch
              className="chr-new-secret"
              size="md"
              checked={secret}
              onChange={(event) => setSecret(event.currentTarget.checked)}
              label={
                <span className="chr-switch-label">
                  <Lock size={14} aria-hidden="true" /> {t('chronicles.newSecret')}
                </span>
              }
            />
          )}
          <Group justify="flex-end">
            <Button variant="default" onClick={onClose}>
              {t('chronicles.add.cancel')}
            </Button>
            <Button type="submit" loading={writes.person.isPending} disabled={!name.trim()}>
              {t('chronicles.create')}
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  )
}
