import type { Showable, ShowCard, ShowSource } from '@/shared/ui/show-context'
import type { ShowContent } from './shows'

/**
 * RYT-266: which words travel with a picture. What the DM reads in "Título" is all a Player gets: a
 * creature's, an item's or a person's name stays in `label`, which never leaves.
 */

type AlbumPicture = {
  full_path: string
  thumb_path: string
  caption: string
  alt: string
  width: number
  height: number
}

/** An Album picture. Its words travel only when Players may already read them in the Album. */
export function albumShowable(
  picture: AlbumPicture,
  { src, playersRead, unnamed }: { src: string | null; playersRead: boolean; unnamed: string },
): Showable {
  const caption = picture.caption.trim()
  return {
    source: {
      bucket: 'chronicle-pictures',
      full: picture.full_path,
      thumb: picture.thumb_path,
    },
    src,
    title: playersRead ? caption : '',
    alt: playersRead ? picture.alt.trim() : '',
    label: caption || unnamed,
    width: picture.width,
    height: picture.height,
  }
}

/** Something with a name: an item, a creature or fighter, a character or a person. */
export const namedShowable = (
  name: string,
  picture: { source: ShowSource; src: string | null; width?: number; height?: number },
): Showable => ({ ...picture, title: '', alt: '', label: name.trim() })

/** A story card of the map. Its words are written to be read by Players. */
export const cardContent = ({ title, body }: ShowCard): ShowContent => ({
  kind: 'card',
  title,
  body,
})
export const cardPicture = ({ title, image_path }: ShowCard): Showable | null =>
  image_path === null
    ? null
    : namedShowable(title, { source: { bucket: 'tabletop-media', full: image_path }, src: null })

/** A photo of this device: its file name says nothing to anybody. */
export const photoWords = (photo: string) => ({ title: '', alt: '', label: photo })

/** The last look before the sheet opens: only an Album picture brings words of its own. */
export const guarded = (what: Showable): Showable =>
  what.source.bucket === 'chronicle-pictures' ? what : { ...what, title: '', alt: '' }
