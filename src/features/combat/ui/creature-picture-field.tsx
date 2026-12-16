import { useEffect, useId, useRef, useState } from 'react'
import { Button, Loader, Text } from '@mantine/core'
import { useQuery } from '@tanstack/react-query'
import { ImagePlus, RotateCcw, Trash2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/features/auth'
import type { CreatureType } from '@/features/bestiary'
import { CopyArtPrompt } from '@/shared/ui/copy-art-prompt'
import { combatImageQuery } from '../api'
import { keepPicture, type PicturePick } from './creature-picture'
import { typeGlyphs } from './bestiary-glyphs'
import { toSquareWebp } from './square-image'
import { Token } from './token'

/**
 * RYT-231: the creature's picture at the top of the create and edit forms. It shows the picture
 * and how it reads on a token, chooses a new one (cropped square, as the stat block's menu does),
 * copies the art prompt and removes the DM's own picture. Nothing is uploaded here: the form
 * applies the pick after the creature is saved, when it has an id and a revision.
 */
export function CreaturePictureField({
  name,
  type,
  size,
  side,
  imagePath,
  art,
  value,
  onChange,
}: {
  name: string
  type: CreatureType | null
  size: string | null
  side: 'enemy' | 'ally'
  /** The DM's own picture (or the pack's) the creature has now. */
  imagePath: string | null
  /** The bundled art the creature falls back to. */
  art: { thumb: string; full: string } | null
  value: PicturePick
  onChange: (next: PicturePick) => void
}) {
  const { t } = useTranslation()
  const { state } = useAuth()
  const labelId = useId()
  const statusId = useId()
  const input = useRef<HTMLInputElement>(null)
  const [reading, setReading] = useState(false)
  const [unreadable, setUnreadable] = useState(false)
  const own = useQuery(
    combatImageQuery(state.user?.id ?? 'anonymous', 'creature', imagePath ?? null),
  )
  // A chosen file is shown from memory until the form closes.
  const chosen = value.kind === 'new' ? value.url : null
  useEffect(() => {
    if (!chosen) return
    return () => URL.revokeObjectURL(chosen)
  }, [chosen])
  const current =
    value.kind === 'new'
      ? value.url
      : value.kind === 'remove' || !imagePath
        ? (art?.full ?? null)
        : (own.data ?? art?.full ?? null)
  const hasOwn = value.kind === 'new' || (value.kind === 'keep' && Boolean(imagePath))
  const pick = async (file: File | undefined) => {
    if (!file) return
    setUnreadable(false)
    setReading(true)
    try {
      const image = await toSquareWebp(file)
      onChange({ kind: 'new', image, url: URL.createObjectURL(image) })
    } catch {
      setUnreadable(true)
    } finally {
      setReading(false)
    }
  }
  const label = name.trim() || t('bestiary.picture.unnamed')
  return (
    <section className="bst-picture" aria-labelledby={labelId}>
      <h3 id={labelId} className="bst-picture-title">
        {t('bestiary.picture.title')}
      </h3>
      <div className="bst-picture-faces">
        <span className="bst-picture-square" data-empty={!current || undefined}>
          {reading ? (
            <Loader size="sm" aria-label={t('combat.image.saving')} />
          ) : current ? (
            <img src={current} alt={t('combat.image.creature', { name: label })} />
          ) : (
            <ImagePlus size={28} aria-hidden="true" />
          )}
        </span>
        {/* How it reads at the table: the token keeps the side's shape. */}
        <span className="bst-picture-token" aria-hidden="true">
          <Token
            name={label}
            side={side}
            imageKind="creature"
            path={value.kind === 'keep' ? imagePath : null}
            art={value.kind === 'new' ? value.url : art?.thumb}
            size={48}
            glyph={type ? typeGlyphs[type] : undefined}
          />
        </span>
      </div>
      <div className="bst-picture-actions">
        <input
          ref={input}
          type="file"
          accept="image/webp,image/png,image/jpeg"
          className="visually-hidden"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(event) => {
            const file = event.currentTarget.files?.[0]
            event.currentTarget.value = ''
            void pick(file)
          }}
        />
        <Button
          variant="default"
          leftSection={<ImagePlus size={16} aria-hidden="true" />}
          disabled={reading}
          aria-describedby={unreadable ? statusId : undefined}
          onClick={() => input.current?.click()}
        >
          {t(current ? 'bestiary.picture.change' : 'bestiary.picture.add')}
        </Button>
        {hasOwn && (
          <Button
            variant="subtle"
            className={art ? undefined : 'bst-menu-danger'}
            leftSection={
              art ? (
                <RotateCcw size={16} aria-hidden="true" />
              ) : (
                <Trash2 size={16} aria-hidden="true" />
              )
            }
            onClick={() =>
              onChange(value.kind === 'new' && imagePath ? keepPicture : { kind: 'remove' })
            }
          >
            {t(
              value.kind === 'new' && imagePath
                ? 'bestiary.picture.undo'
                : art
                  ? 'bestiary.art.restore'
                  : 'bestiary.art.remove',
            )}
          </Button>
        )}
        {value.kind === 'remove' && imagePath && (
          <Button variant="subtle" onClick={() => onChange(keepPicture)}>
            {t('bestiary.picture.keep')}
          </Button>
        )}
        <CopyArtPrompt subject={{ kind: 'creature', name: label, traits: [size, type] }} />
      </div>
      {unreadable && (
        <Text id={statusId} role="alert" size="sm" className="combat-image-error">
          {t('combat.image.unreadable')}
        </Text>
      )}
    </section>
  )
}
