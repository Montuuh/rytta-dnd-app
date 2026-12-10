import { useState } from 'react'
import {
  Button,
  Checkbox,
  Select,
  Stack,
  Switch,
  Text,
  Textarea,
  type ComboboxItem,
  type OptionsFilter,
} from '@mantine/core'
import { Trash2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useAlbumWrites } from '../album-api'
import {
  albumLimits,
  pictureDraft,
  portraitOf,
  type Album,
  type Picture,
  type PictureDraft,
} from '../domain/album'
import { fold, latestEpisode, type Chronicle } from '../domain/chronicle'
import { useSaveFailed } from './feedback'
import { Monogram } from './monogram'
import { rollLabel, when } from './words'

/** Á3/Á4: a picture's details, each written in place and saved when it changes. */
export function PictureDetails({
  picture,
  album,
  chronicle,
  onRemove,
}: {
  picture: Picture
  album: Album
  chronicle: Chronicle
  onRemove: () => void
}) {
  const { t, i18n } = useTranslation()
  const writes = useAlbumWrites()
  const failed = useSaveFailed()
  const [caption, setCaption] = useState(picture.caption)
  const [alt, setAlt] = useState(picture.alt)
  const [tagSearch, setTagSearch] = useState('')
  const [portraitSearch, setPortraitSearch] = useState('')
  const dm = album.dm
  const users = portraitOf(picture, chronicle.people)

  const save = async (patch: Partial<PictureDraft>) => {
    try {
      await writes.save.mutateAsync({ picture, draft: { ...pictureDraft(picture), ...patch } })
    } catch (error) {
      failed(error)
    }
  }

  // People are found by name or alias, as in the cast (Á4).
  const cast = chronicle.people.filter((p) => !p.archived || picture.people.includes(p.id))
  const aliases = new Map(cast.map((p) => [p.id, [p.name, ...p.aliases].map(fold)]))
  const byAlias: OptionsFilter = ({ options, search }) => {
    const needle = fold(search.trim())
    return (options as ComboboxItem[]).filter(
      (option) => !needle || aliases.get(option.value)?.some((name) => name.includes(needle)),
    )
  }
  const tagged = picture.people.flatMap((id) => cast.filter((p) => p.id === id))
  const latest = latestEpisode(chronicle)
  const numbers = Array.from(
    new Set([
      ...chronicle.episodes.map((e) => e.number),
      latest,
      ...(picture.episode ? [picture.episode] : []),
    ]),
  ).sort((a, b) => b - a)
  const titles = new Map(chronicle.episodes.map((e) => [e.number, e.title]))
  const portraitable = chronicle.people.filter((p) => !p.archived && p.portrait?.id !== picture.id)

  return (
    <Stack gap="md" className="chr-pic-details">
      <Textarea
        label={t('chronicles.album.caption')}
        autosize
        minRows={2}
        maxLength={albumLimits.caption}
        value={caption}
        onChange={(event) => setCaption(event.currentTarget.value)}
        onBlur={() => caption.trim() !== picture.caption && void save({ caption: caption.trim() })}
      />
      <Textarea
        label={t('chronicles.album.alt')}
        placeholder={t('chronicles.album.altHint')}
        autosize
        minRows={2}
        maxLength={albumLimits.alt}
        value={alt}
        onChange={(event) => setAlt(event.currentTarget.value)}
        onBlur={() => alt.trim() !== picture.alt && void save({ alt: alt.trim() })}
      />
      <div className="chr-pic-people" role="group" aria-labelledby={`chr-people-${picture.id}`}>
        <Text component="span" className="chr-field-label" id={`chr-people-${picture.id}`}>
          {t('chronicles.album.people')}
        </Text>
        {tagged.length > 0 && (
          <ul className="chr-tagged">
            {tagged.map((person) => (
              <li key={person.id}>
                <Monogram person={person} />
                <span className="user-copy">{person.name}</span>
                <Button
                  variant="subtle"
                  color="gray"
                  aria-label={t('chronicles.album.untag', { name: person.name })}
                  onClick={() =>
                    void save({ people: picture.people.filter((id) => id !== person.id) })
                  }
                >
                  {t('chronicles.album.untagShort')}
                </Button>
              </li>
            ))}
          </ul>
        )}
        {picture.people.length < albumLimits.people && (
          <Select
            aria-label={t('chronicles.album.tag')}
            placeholder={t('chronicles.album.peopleHint')}
            searchable
            data={cast
              .filter((p) => !picture.people.includes(p.id))
              .map((p) => ({ value: p.id, label: p.name }))}
            filter={byAlias}
            value={null}
            searchValue={tagSearch}
            onSearchChange={setTagSearch}
            nothingFoundMessage={t('chronicles.album.nobody')}
            onChange={(id) => {
              setTagSearch('')
              if (id) void save({ people: [...picture.people, id] })
            }}
            comboboxProps={{ withinPortal: true, zIndex: 400 }}
          />
        )}
      </div>
      <Select
        label={t('chronicles.album.roll')}
        data={numbers.map((n) => ({
          value: String(n),
          label: rollLabel(t, n, titles.get(n)),
        }))}
        value={picture.episode === null ? null : String(picture.episode)}
        placeholder={t('chronicles.album.unfiled')}
        allowDeselect={false}
        onChange={(value) => value && void save({ episode: Number(value) })}
        comboboxProps={{ withinPortal: true, zIndex: 400 }}
      />
      <Checkbox.Group
        label={t('chronicles.album.albums')}
        value={picture.albums}
        onChange={(albums) => void save({ albums })}
      >
        <Stack gap={4} mt={4}>
          {[
            { id: 'maps', name: t('chronicles.album.tab.maps') },
            { id: 'portraits', name: t('chronicles.album.tab.portraits') },
            ...album.albums,
          ].map((item) => (
            <Checkbox
              key={item.id}
              value={item.id}
              label={<span className="user-copy">{item.name}</span>}
              className="chr-check"
            />
          ))}
        </Stack>
      </Checkbox.Group>
      {dm && (
        <Switch
          checked={picture.dm_only}
          onChange={(event) => void save({ dm_only: event.currentTarget.checked })}
          label={t('chronicles.dmOnly')}
          size="md"
        />
      )}
      {users.length > 0 && (
        <Text size="sm" className="user-copy">
          {t('chronicles.album.usedAs', { names: users.map((p) => p.name).join(', ') })}
        </Text>
      )}
      {portraitable.length > 0 && (
        <Select
          label={t('chronicles.album.useAsPortrait')}
          placeholder={t('chronicles.album.pickPerson')}
          searchable
          data={portraitable.map((p) => ({ value: p.id, label: p.name }))}
          filter={byAlias}
          value={null}
          searchValue={portraitSearch}
          onSearchChange={setPortraitSearch}
          onChange={(id) => {
            setPortraitSearch('')
            const person = chronicle.people.find((p) => p.id === id)
            if (person)
              void writes.portrait.mutateAsync({ person, pictureId: picture.id }).catch(failed)
          }}
          comboboxProps={{ withinPortal: true, zIndex: 400 }}
        />
      )}
      <Text size="sm" c="dimmed" className="user-copy">
        {t('chronicles.album.meta', {
          name: picture.created_by
            ? (picture.created_by.name ?? t('chronicles.theDm'))
            : t('chronicles.album.someone'),
          when: when(picture.created_at, i18n.language),
          size: (picture.bytes / 1_048_576).toLocaleString(i18n.language, {
            maximumFractionDigits: 1,
          }),
        })}
      </Text>
      <Button
        variant="subtle"
        color="red"
        leftSection={<Trash2 size={16} aria-hidden="true" />}
        onClick={onRemove}
        loading={writes.remove.isPending}
        className="chr-pic-remove"
      >
        {t('chronicles.album.remove')}
      </Button>
    </Stack>
  )
}
