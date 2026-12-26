import { useRef, useState } from 'react'
import { useMenuEscape } from '@/shared/ui/use-menu-escape'
import { Menu, Text, UnstyledButton } from '@mantine/core'
import { Eye, ImagePlus, Images, SmartphoneNfc, UserX } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { useCampaign } from '@/features/campaigns'
import { namedShowable } from '@/features/showing'
import { Modal } from '@/shared/ui/overlays'
import { useShow } from '@/shared/ui/show-context'
import { useAlbum, useAlbumWrites, usePictureUrl } from '../album-api'
import { kept } from '../domain/album'
import type { Person } from '../domain/chronicle'
import { useSaveFailed } from './feedback'
import { Monogram } from './monogram'
import { PictureImage } from './picture-thumb'

/**
 * Á8: the person's mark on their card. A tap offers a portrait from the album, a new picture or
 * no portrait; a removed portrait leaves its caption in its place.
 */
export function PortraitControl({
  person,
  dm,
  episode,
}: {
  person: Person
  dm: boolean
  episode: number
}) {
  const { t } = useTranslation()
  const campaign = useCampaign()
  const writes = useAlbumWrites()
  const failed = useSaveFailed()
  const [picking, setPicking] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const album = useAlbum()
  const choices = album.data ? kept(album.data).filter((picture) => dm || !picture.dm_only) : []
  const tools = useShow()
  const portrait =
    person.portrait && !person.portrait.removed
      ? album.data?.pictures.find(({ id }) => id === person.portrait?.id)
      : undefined
  const thumb = usePictureUrl(tools && portrait ? portrait.thumb_path : null).data ?? null
  const busy = writes.portrait.isPending || writes.uploadPortrait.isPending
  const escape = useMenuEscape()
  const choose = async (pictureId: string | null) => {
    setPicking(false)
    try {
      await writes.portrait.mutateAsync({ person, pictureId })
    } catch (error) {
      failed(error)
    }
  }
  return (
    <>
      <Menu position="bottom-start" withinPortal {...escape.menu}>
        <Menu.Target>
          <UnstyledButton
            {...escape.target}
            className={`chr-portrait-button${busy ? ' is-busy' : ''}`}
            aria-label={t('chronicles.portrait.change', { name: person.name })}
            aria-busy={busy || undefined}
          >
            <Monogram person={person} large />
          </UnstyledButton>
        </Menu.Target>
        <Menu.Dropdown>
          {person.portrait && !person.portrait.removed && (
            <Menu.Item
              component={Link}
              to={`/campaign/${campaign.id}/chronicles/album?picture=${person.portrait.id}`}
              leftSection={<Eye size={16} aria-hidden="true" />}
            >
              {t('chronicles.portrait.view')}
            </Menu.Item>
          )}
          {tools && portrait && (
            <Menu.Item
              leftSection={<SmartphoneNfc size={16} aria-hidden="true" />}
              onClick={() =>
                tools.show(
                  // Who it is stays with the DM: only the picture goes.
                  namedShowable(person.name, {
                    source: {
                      bucket: 'chronicle-pictures',
                      full: portrait.full_path,
                      thumb: portrait.thumb_path,
                    },
                    src: thumb,
                    width: portrait.width,
                    height: portrait.height,
                  }),
                )
              }
            >
              {t('showing.show')}
            </Menu.Item>
          )}
          <Menu.Item
            leftSection={<Images size={16} aria-hidden="true" />}
            onClick={() => setPicking(true)}
            disabled={choices.length === 0}
          >
            {t('chronicles.portrait.fromAlbum')}
          </Menu.Item>
          <Menu.Item
            leftSection={<ImagePlus size={16} aria-hidden="true" />}
            onClick={() => input.current?.click()}
          >
            {t('chronicles.portrait.upload')}
          </Menu.Item>
          {person.portrait && (
            <Menu.Item
              leftSection={<UserX size={16} aria-hidden="true" />}
              onClick={() => void choose(null)}
            >
              {t('chronicles.portrait.clear')}
            </Menu.Item>
          )}
        </Menu.Dropdown>
      </Menu>
      <input
        ref={input}
        type="file"
        accept="image/*"
        hidden
        onChange={(event) => {
          const file = event.currentTarget.files?.[0]
          event.currentTarget.value = ''
          if (file) void writes.uploadPortrait.mutateAsync({ person, file, episode }).catch(failed)
        }}
      />
      <Modal
        opened={picking}
        onClose={() => setPicking(false)}
        title={t('chronicles.portrait.pickTitle', { name: person.name })}
        closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
        size="lg"
        centered
      >
        <ul className="chr-pick-grid">
          {choices.map((picture) => (
            <li key={picture.id}>
              <button
                type="button"
                className="chr-pick"
                aria-pressed={person.portrait?.id === picture.id}
                aria-label={picture.caption || t('chronicles.album.noCaption')}
                onClick={() => void choose(picture.id)}
              >
                <PictureImage path={picture.thumb_path} alt="" />
              </button>
            </li>
          ))}
        </ul>
      </Modal>
    </>
  )
}

/** A removed portrait leaves its caption where the picture was (Á5). */
export function PortraitGap({ person }: { person: Person }) {
  const { t } = useTranslation()
  if (!person.portrait?.removed) return null
  return (
    <Text size="sm" c="dimmed" className="user-copy">
      {person.portrait.caption
        ? t('chronicles.portrait.removedWith', { caption: person.portrait.caption })
        : t('chronicles.portrait.removed')}
    </Text>
  )
}

/** Á4: the pictures a person appears in, each opening in the album. */
export function PersonPictures({ person, dm }: { person: Person; dm: boolean }) {
  const { t } = useTranslation()
  const campaign = useCampaign()
  const album = useAlbum()
  if (!album.data) return null
  const pictures = kept(album.data).filter(
    (picture) => picture.people.includes(person.id) && (dm || !picture.dm_only),
  )
  if (!pictures.length) return null
  return (
    <section className="chr-person-pics" aria-labelledby={`chr-pics-${person.id}`}>
      <h3 id={`chr-pics-${person.id}`} className="chr-section-title">
        <span>{t('chronicles.portrait.appearsIn', { count: pictures.length })}</span>
      </h3>
      <ul className="chr-strip">
        {pictures.map((picture) => (
          <li key={picture.id}>
            <Link
              to={`/campaign/${campaign.id}/chronicles/album?picture=${picture.id}`}
              className="chr-strip-link"
              aria-label={picture.caption || t('chronicles.album.noCaption')}
            >
              <PictureImage path={picture.thumb_path} alt="" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}
