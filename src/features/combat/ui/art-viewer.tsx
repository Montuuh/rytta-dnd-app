import { useId, useState, type RefObject } from 'react'
import { Anchor, Button, Collapse, UnstyledButton, VisuallyHidden } from '@mantine/core'
import { useQuery } from '@tanstack/react-query'
import {
  ChevronDown,
  ExternalLink,
  ImagePlus,
  RotateCcw,
  SmartphoneNfc,
  Trash2,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/features/auth'
import type { CreatureArt } from '@/features/bestiary'
import { isPackImagePath } from '@/shared/api/pack-images'
import { PictureWindow } from '@/shared/ui/picture-window'
import { paintingSource, useShow, type ShowSource } from '@/shared/ui/show-context'
import { combatImageQuery } from '../api'

/**
 * A combat picture in a window over the page (RYT-226): a character's portrait, or a creature's own
 * image with its bundled art as the fallback, as the token does. The picture is as large as the
 * window allows; under it, the credit in one line (author and licence, the rest behind Details,
 * the attribution the licence asks for) or whose image it is, then what can be done: change it,
 * remove the DM's own, and enlarge it in the zoom viewer (RYT-098). The window is the shared
 * PictureWindow (RYT-230): never the whole screen.
 */
export function ArtViewer({
  name,
  subtitle,
  imageKind = 'creature',
  imagePath,
  art,
  credit = null,
  ownNote,
  returnFocus,
  onChange,
  remove,
  onClose,
}: {
  name: string
  /** Under the name: what the creature is. */
  subtitle?: string
  imageKind?: 'creature' | 'character'
  /** The private image: a portrait, the campaign creature's own, or the DM's image of an SRD one. */
  imagePath: string | null | undefined
  /** The bundled art at full size, shown without a readable private image. */
  art: string | null | undefined
  /** The bundled art's credit, shown whenever the bundled art is what the viewer shows. */
  credit?: CreatureArt | null
  /** The DM's own image: a campaign creature's, or the DM's image of an SRD creature. */
  ownNote?: 'campaign' | 'srd'
  /** Where focus goes when the window closes; by default, what had focus when it opened. */
  returnFocus?: RefObject<HTMLElement | null>
  /** Opens the file picker; omitted where the image is only viewed. */
  onChange?: () => void
  /** Removes the DM's own image (or restores the bundled art): its label and what it does. */
  remove?: { label: string; restores: boolean; onRemove: () => void }
  onClose: () => void
}) {
  const { t } = useTranslation()
  const { state } = useAuth()
  const detailsId = useId()
  const own = useQuery(
    combatImageQuery(state.user?.id ?? 'anonymous', imageKind, imagePath ?? null),
  )
  const [broken, setBroken] = useState<string | null>(null)
  const [details, setDetails] = useState(false)
  const ownFailed = own.isError || (own.data !== undefined && broken === own.data)
  const showingOwn = Boolean(imagePath) && !ownFailed
  const src = showingOwn ? own.data : art
  const loading = showingOwn && own.isPending
  const alt = t(imageKind === 'character' ? 'combat.image.portrait' : 'combat.image.creature', {
    name,
  })
  // RYT-266: the DM shows the picture alone; what it is called never leaves with it.
  const tools = useShow()
  const source: ShowSource | null = !showingOwn
    ? paintingSource(art)
    : {
        bucket:
          imageKind === 'character'
            ? 'character-portraits'
            : isPackImagePath(imagePath)
              ? 'pack-images'
              : 'creature-images',
        full: imagePath!,
      }
  const external = <VisuallyHidden>{t('bestiary.art.newTab')}</VisuallyHidden>
  const bundled = !showingOwn && credit
  const credits = bundled ? (
    <div className="art-window-credit">
      <p className="art-window-credit-line">
        <span>
          {credit.license.includes(credit.author)
            ? credit.license
            : t('bestiary.art.creditLine', { author: credit.author, license: credit.license })}
        </span>
        <UnstyledButton
          className="art-window-more"
          aria-expanded={details}
          aria-controls={detailsId}
          onClick={() => setDetails((open) => !open)}
        >
          {t('bestiary.art.details')}
          <ChevronDown size={14} aria-hidden="true" data-open={details || undefined} />
        </UnstyledButton>
      </p>
      <Collapse expanded={details} id={detailsId}>
        <dl className="art-window-details">
          <div>
            <dt>{t('bestiary.art.author')}</dt>
            <dd>{credit.author}</dd>
          </div>
          <div>
            <dt>{t('bestiary.art.license')}</dt>
            <dd>
              {credit.licenseUrl ? (
                <Anchor href={credit.licenseUrl} target="_blank" rel="noopener noreferrer">
                  {credit.license}
                  <ExternalLink size={14} aria-hidden="true" />
                  {external}
                </Anchor>
              ) : (
                credit.license
              )}
            </dd>
          </div>
          <div>
            <dt>{t('bestiary.art.source')}</dt>
            <dd>
              <Anchor href={credit.source} target="_blank" rel="noopener noreferrer">
                {t(`bestiary.art.origin.${credit.origin}`)}
                <ExternalLink size={14} aria-hidden="true" />
                {external}
              </Anchor>
            </dd>
          </div>
        </dl>
        <p className="art-window-note">
          {t(credit.origin === 'generated' ? 'bestiary.art.generated' : 'bestiary.art.adapted')}
        </p>
      </Collapse>
    </div>
  ) : showingOwn && ownNote ? (
    <p className="art-window-credit-line">
      {t(ownNote === 'srd' ? 'bestiary.art.ownSrd' : 'bestiary.art.own')}
    </p>
  ) : null

  return (
    <PictureWindow
      title={name}
      subtitle={subtitle}
      src={src}
      alt={alt}
      loading={loading}
      // New uploads are 1024px squares (older ones 512; the viewer reads the real size on load).
      width={showingOwn ? 1024 : credit?.width}
      height={showingOwn ? 1024 : credit?.height}
      onError={setBroken}
      returnFocus={returnFocus}
      onClose={onClose}
      actions={
        <>
          {onChange && (
            <Button
              variant="default"
              leftSection={<ImagePlus size={16} aria-hidden="true" />}
              onClick={onChange}
            >
              {t('bestiary.art.change')}
            </Button>
          )}
          {tools && source && src && (
            <Button
              leftSection={<SmartphoneNfc size={18} aria-hidden="true" />}
              onClick={() => tools.show({ source, src, title: '', alt: '', label: name })}
            >
              {t('showing.show')}
            </Button>
          )}
          {remove && (
            <Button
              variant="subtle"
              className={remove.restores ? undefined : 'bst-menu-danger'}
              leftSection={
                remove.restores ? (
                  <RotateCcw size={16} aria-hidden="true" />
                ) : (
                  <Trash2 size={16} aria-hidden="true" />
                )
              }
              onClick={remove.onRemove}
            >
              {remove.label}
            </Button>
          )}
        </>
      }
    >
      {credits}
    </PictureWindow>
  )
}
