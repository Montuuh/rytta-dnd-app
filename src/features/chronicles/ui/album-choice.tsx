import { Text } from '@mantine/core'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { useAuth } from '@/features/auth'
import { useCampaign } from '@/features/campaigns'
import { albumShowable } from '@/features/showing'
import { Modal } from '@/shared/ui/overlays'
import type { Showable } from '@/shared/ui/show-context'
import { stay, useTopLayerKeys } from '@/shared/ui/top-layer-keys'
import { useAlbum } from '../album-api'
import { kept, playersFind, type Picture } from '../domain/album'
import { PictureImage } from './picture-thumb'
import './album-choice.css'

/** RYT-266 (M3): the Album where the DM looks for something to show. */
function useChoice(onPick: (what: Showable) => void) {
  const { t } = useTranslation()
  const { player_modules: modules } = useCampaign()
  const cache = useQueryClient()
  const { state } = useAuth()
  const { data: album, isPending } = useAlbum()
  const pictures = album ? kept(album) : []
  const draw = (picture: Picture) => (
    <li key={picture.id}>
      <button
        type="button"
        className="chr-choice"
        aria-label={picture.caption || t('chronicles.album.noCaption')}
        onClick={() =>
          album &&
          onPick(
            albumShowable(picture, {
              // It is on this screen already.
              src:
                cache.getQueryData<string>([
                  'private',
                  state.user?.id,
                  'chronicle-picture',
                  picture.thumb_path,
                ]) ?? null,
              playersRead: (modules ?? []).includes('chronicles') && playersFind(album, picture),
              unnamed: t('showing.kind.picture'),
            }),
          )
        }
      >
        <PictureImage path={picture.thumb_path} alt="" />
      </button>
    </li>
  )
  return { waiting: isPending, pictures, draw }
}

/** "Del Álbum": the last three and the way to the rest. Nothing without pictures. */
export function AlbumRow({
  onPick,
  onWhole,
}: {
  onPick: (what: Showable) => void
  /** Leaving for the Album: whoever holds the row closes first. */
  onWhole: (to: string) => void
}) {
  const { t } = useTranslation()
  const campaign = useCampaign()
  const { waiting, pictures, draw } = useChoice(onPick)
  if (!waiting && pictures.length === 0) return null
  const to = `/campaign/${campaign.id}/chronicles/album`
  return (
    <section aria-labelledby="show-album" aria-busy={waiting || undefined}>
      <h3 id="show-album" className="show-head">
        {t('showing.fromAlbum')}
      </h3>
      <Link
        className="chr-choice-whole quiet-word"
        to={to}
        onClick={(event) => {
          if (event.ctrlKey || event.metaKey || event.shiftKey) return
          event.preventDefault()
          onWhole(to)
        }}
      >
        {t('showing.whole')}
      </Link>
      <ul className="chr-choice-row">{pictures.slice(0, 3).map(draw)}</ul>
    </section>
  )
}

/** One picture of the whole Album, for a poster. */
export function AlbumPicker({
  onPick,
  onClose,
}: {
  onPick: (what: Showable) => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  const { waiting, pictures, draw } = useChoice(onPick)
  useTopLayerKeys(true, onClose, stay)
  return (
    <Modal
      opened
      onClose={onClose}
      closeOnEscape={false}
      returnFocus={false}
      title={t('showing.fromAlbum')}
      size="lg"
      centered
      zIndex={468}
      closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
    >
      {waiting ? (
        <Text role="status">{t('common.loading')}</Text>
      ) : pictures.length === 0 ? (
        <Text>{t('chronicles.album.empty')}</Text>
      ) : (
        <ul className="chr-choice-grid">{pictures.map(draw)}</ul>
      )}
    </Modal>
  )
}
