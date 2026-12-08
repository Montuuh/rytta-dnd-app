import { z } from 'zod'
import type { Chronicle, Episode, Person } from './chronicle'

const authorSchema = z.object({ id: z.uuid(), name: z.string().nullable() }).nullable()

/** RYT-009: an album picture. Removed ones stay 30 days, flagged by `removed_at`. */
export const pictureSchema = z.object({
  id: z.uuid(),
  episode: z.number().int().nullable(),
  caption: z.string(),
  alt: z.string(),
  albums: z.array(z.string()),
  people: z.array(z.uuid()),
  width: z.number().int(),
  height: z.number().int(),
  bytes: z.number().int(),
  full_path: z.string(),
  thumb_path: z.string(),
  dm_only: z.boolean(),
  removed_at: z.string().nullable(),
  revision: z.number().int(),
  created_at: z.string(),
  updated_at: z.string(),
  created_by: authorSchema,
  updated_by: authorSchema,
})
export type Picture = z.infer<typeof pictureSchema>

export const namedAlbumSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  revision: z.number().int(),
  /** D3 A: a DM-only album hides its name and the pictures only it holds from Players. */
  dm_only: z.boolean().default(false),
})
export type NamedAlbum = z.infer<typeof namedAlbumSchema>

export const albumSchema = z.object({
  dm: z.boolean(),
  revision: z.number().int(),
  albums: z.array(namedAlbumSchema),
  pictures: z.array(pictureSchema),
})
export type Album = z.infer<typeof albumSchema>

/** The fixed albums every campaign has; named ones are referenced by their id. */
export const fixedAlbums = ['maps', 'portraits'] as const
export type FixedAlbum = (typeof fixedAlbums)[number]
/** The album tabs: every roll, the fixed albums, then the table's named albums. */
export type AlbumTab = 'rolls' | FixedAlbum | string

export const albumLimits = { caption: 280, alt: 500, name: 60, albums: 50, people: 30 }
/** Kept in step with the chronicle-pictures bucket and the album quota (ADR 065, Á6). */
export const pictureLimits = { side: 2560, thumb: 480, bytes: 4_194_304, thumbBytes: 262_144 }
export const removedDays = 30

export type PictureDraft = Pick<
  Picture,
  'episode' | 'caption' | 'alt' | 'albums' | 'people' | 'dm_only'
>
export const pictureDraft = (picture: Picture): PictureDraft => ({
  episode: picture.episode,
  caption: picture.caption,
  alt: picture.alt,
  albums: picture.albums,
  people: picture.people,
  dm_only: picture.dm_only,
})

/** Pictures still in the album (not removed), newest first within their roll. */
export const kept = (album: Album) =>
  album.pictures
    .filter((picture) => picture.removed_at === null)
    .sort((a, b) => b.created_at.localeCompare(a.created_at))

/** The removed ones, most recently removed first. */
export const removedPictures = (album: Album) =>
  album.pictures
    .filter((picture) => picture.removed_at !== null)
    .sort((a, b) => b.removed_at!.localeCompare(a.removed_at!))

/** Whether a picture belongs on a tab; Portraits also holds every picture used as a portrait. */
export function onTab(picture: Picture, tab: AlbumTab, portraits: ReadonlySet<string>) {
  if (tab === 'rolls') return true
  if (tab === 'portraits') return picture.albums.includes('portraits') || portraits.has(picture.id)
  return picture.albums.includes(tab)
}

export type Roll = {
  episode: number | null
  title: string
  playedOn: string | null
  pictures: Picture[]
}

/**
 * One roll per episode, newest episode first, with an unfiled roll last when it has pictures.
 * `extra` adds rolls for episodes that have nothing yet (where uploads are landing).
 */
export function rolls(pictures: Picture[], episodes: Episode[], extra: number[] = []): Roll[] {
  const numbers = new Set([
    ...episodes.map((episode) => episode.number),
    ...pictures.flatMap((picture) => (picture.episode === null ? [] : [picture.episode])),
    ...extra,
  ])
  const list: Roll[] = [...numbers]
    .sort((a, b) => b - a)
    .map((number) => {
      const episode = episodes.find((e) => e.number === number)
      return {
        episode: number,
        title: episode?.title ?? '',
        playedOn: episode?.played_on ?? null,
        pictures: pictures.filter((picture) => picture.episode === number),
      }
    })
  const unfiled = pictures.filter((picture) => picture.episode === null)
  if (unfiled.length) list.push({ episode: null, title: '', playedOn: null, pictures: unfiled })
  return list
}

/** Where a picture is used, so removing it can warn first (Á5). */
export const portraitOf = (picture: Picture, people: Person[]) =>
  people.filter((person) => person.portrait?.id === picture.id)

/** Pictures a person appears in, newest first. */
export const picturesOf = (album: Album, personId: string) =>
  kept(album).filter((picture) => picture.people.includes(personId))

/** Days left before a removed picture is deleted for good (never below 0). */
export function daysLeft(removedAt: string, now: number) {
  const end = new Date(removedAt).getTime() + removedDays * 86_400_000
  return Math.min(removedDays, Math.max(0, Math.ceil((end - now) / 86_400_000)))
}

/** The side lengths a picture is stored at: its long side at most `max`, never enlarged. */
export function fitWithin(width: number, height: number, max: number) {
  const scale = Math.min(1, max / Math.max(width, height))
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  }
}

/** What a Player receives: the DM previewing as a Player sees the same (DM-only pictures and tags gone). */
export function playerAlbum(album: Album, chronicle: Chronicle): Album {
  const visible = new Set(chronicle.people.map((person) => person.id))
  // D3 A: a DM-only album is gone, and so is a picture that only DM-only albums hold.
  const secret = new Set(album.albums.filter((a) => a.dm_only).map((a) => a.id))
  return {
    ...album,
    dm: false,
    albums: album.albums.filter((a) => !a.dm_only),
    pictures: album.pictures
      .filter(
        (picture) =>
          !picture.dm_only &&
          !(picture.albums.length > 0 && picture.albums.every((id) => secret.has(id))),
      )
      .map((picture) => ({
        ...picture,
        albums: picture.albums.filter((id) => !secret.has(id)),
        people: picture.people.filter((id) => visible.has(id)),
      })),
  }
}
