import { useState } from 'react'
import {
  Alert,
  Autocomplete,
  Button,
  Group,
  NumberInput,
  SegmentedControl,
  Stack,
  Switch,
  TextInput,
} from '@mantine/core'
import { Lock } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Modal } from '@/shared/ui/overlays'
import { useCachedCast, useChronicleWrites, useGroupNames } from '../api'
import {
  fold,
  limits,
  newPerson,
  snapGroup,
  type GroupField,
  type PersonKind,
} from '../domain/chronicle'
import { isFaction } from '../domain/factions'
import { useChronicleBatch } from '../threads-api'
import { useSaveFailed } from './feedback'
import { useSecretDefault } from './secret-default'

/**
 * N1 A: names a new person with what the screen already knows: the place or faction of the
 * person open beside the list, and the episode being read as their first appearance.
 */
export function NewPerson({
  initial,
  kind: asked = 'person',
  episode,
  preset,
  onClose,
  onCreated,
  onOpen,
}: {
  initial: string | null
  /** What it opens to create; it can be changed there. */
  kind?: PersonKind
  episode: number
  preset: { place: string; faction: string; field: GroupField } | null
  onClose: () => void
  onCreated: (
    id: string,
    name: string,
    /** What it is and the faction it joins, if any. */
    as: { kind: PersonKind; faction: string | null },
  ) => void
  /** m4: a name already in the cast offers to open that person instead. */
  onOpen?: (id: string) => void
}) {
  const { t } = useTranslation()
  const writes = useChronicleWrites()
  const failed = useSaveFailed()
  const places = useGroupNames('place')
  const cast = useCachedCast()
  const batch = useChronicleBatch()
  // RYT-240: a faction is chosen among the faction entries; a new name creates the faction.
  const factions = cast.people.filter((p) => isFaction(p) && !p.archived)
  // B2 / R2 A: a secret person is hidden from the first save, not after it.
  const [secret, setSecret] = useSecretDefault(cast.dm)
  const [id, setId] = useState(() => crypto.randomUUID())
  const [name, setName] = useState('')
  const [kind, setKind] = useState<PersonKind>('person')
  const [place, setPlace] = useState('')
  const [faction, setFaction] = useState('')
  const [first, setFirst] = useState<number | null>(episode)
  const [shown, setShown] = useState<string | null>(null)
  // Each opening starts from what was searched and what the screen shows.
  if (initial !== shown) {
    setShown(initial)
    if (initial !== null) {
      setName(initial)
      setKind(asked)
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
    const draft = newPerson(value, {
      kind,
      // M8: a place typed in another case keeps the spelling in use.
      place: snapGroup(place, places).slice(0, limits.place),
      first_episode: first,
      dm_only: cast.dm && secret,
    })
    const joined = kind === 'person' ? faction.trim().slice(0, limits.name) : ''
    let factionId: string | null = null
    try {
      if (!joined) await writes.person.mutateAsync({ id, revision: null, draft })
      else {
        // One step: the faction when it is new, the person, and their main membership.
        const known = factions.find((f) => fold(f.name.trim()) === fold(joined))
        const joins = known?.id ?? crypto.randomUUID()
        factionId = joins
        await batch.mutateAsync([
          ...(known
            ? []
            : [
                {
                  element: 'person' as const,
                  action: 'save' as const,
                  id: joins,
                  revision: null,
                  payload: newPerson(joined, { kind: 'faction', first_episode: first }),
                },
              ]),
          { element: 'person', action: 'save', id, revision: null, payload: draft },
          {
            element: 'membership',
            action: 'save',
            id: crypto.randomUUID(),
            revision: null,
            payload: {
              person_id: id,
              faction_id: joins,
              from_episode: first ?? 1,
              until_episode: null,
              main: true,
              dm_only: false,
            },
          },
        ])
      }
      onCreated(id, value, { kind, faction: factionId })
      setId(crypto.randomUUID())
    } catch (error) {
      failed(error)
    }
  }
  return (
    <Modal
      opened={initial !== null}
      onClose={onClose}
      title={kind === 'faction' ? t('chronicles.newFaction') : t('chronicles.newPerson')}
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
          <SegmentedControl
            aria-label={t('chronicles.newKind')}
            value={kind}
            onChange={(value) => setKind(value as PersonKind)}
            data={[
              { value: 'person', label: t('chronicles.kind.person') },
              { value: 'faction', label: t('chronicles.kind.faction') },
            ]}
          />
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
            {kind === 'person' && (
              <Autocomplete
                label={t('chronicles.field.faction')}
                data={factions.map((entry) => entry.name)}
                value={faction}
                maxLength={limits.name}
                comboboxProps={{ withinPortal: true }}
                onChange={setFaction}
              />
            )}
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
            <Button variant="subtle" onClick={onClose}>
              {t('chronicles.add.cancel')}
            </Button>
            <Button
              type="submit"
              loading={writes.person.isPending || batch.isPending}
              disabled={!name.trim()}
            >
              {t('chronicles.create')}
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  )
}
