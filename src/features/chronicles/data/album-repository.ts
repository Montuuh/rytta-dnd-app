import { z } from 'zod'
import { createBatchSigner } from '@/shared/api/batch-sign'
import { storageOf, uploadWithProgress } from '@/shared/api/media'
import { config } from '@/shared/lib/config'
import { uploadExtension, uploadTypes } from '@/shared/lib/image-encode'
import { chronicleError, personSchema } from '../domain/chronicle'
import {
  albumSchema,
  namedAlbumSchema,
  pictureLimits,
  pictureSchema,
  type PictureDraft,
} from '../domain/album'

async function client() {
  if (config.VITE_DATA_MODE !== 'supabase') throw new Error('Demo is read-only')
  const { getSupabase } = await import('@/shared/api/supabase')
  return getSupabase(config.VITE_SUPABASE_URL!, config.VITE_SUPABASE_PUBLISHABLE_KEY!)
}

const fail = (message: string) => new Error(chronicleError(message))
const uuid = (value: string) => z.uuid().parse(value)
export const pictureBucket = 'chronicle-pictures'
/** Read links live an hour; the cache keeps them a little less. */
export const pictureSeconds = 3600

/** RYT-009: the album as the database lets the caller read it. */
export async function getAlbum(campaignId: string, signal: AbortSignal) {
  const { data, error } = await (
    await client()
  )
    .rpc('get_chronicle_album', { target_campaign: uuid(campaignId) })
    .abortSignal(signal)
  if (error) throw fail(error.message)
  return albumSchema.parse(data)
}

/** The two files of a picture, under the environment, the campaign and the picture's own id. */
export async function picturePaths(campaignId: string, pictureId: string, type: string) {
  const { activeSchema } = await import('@/shared/api/supabase')
  const folder = `${activeSchema()}/${uuid(campaignId)}/${uuid(pictureId)}`
  const extension = uploadExtension(type)
  return { full_path: `${folder}/full.${extension}`, thumb_path: `${folder}/thumb.${extension}` }
}

export type EncodedPicture = { full: Blob; thumb: Blob; width: number; height: number }

/**
 * Sends both files of a picture to the media Worker (the picture is recorded afterwards with
 * `addPicture`). `onProgress` gets the share of bytes sent; a file already sent is not sent again.
 */
export async function uploadPictureFiles(
  campaignId: string,
  pictureId: string,
  picture: EncodedPicture,
  onProgress: (share: number) => void,
  done: Set<string> = new Set(),
) {
  for (const blob of [picture.full, picture.thumb])
    if (!(uploadTypes as readonly string[]).includes(blob.type)) throw new Error('invalid')
  if (picture.full.size > pictureLimits.bytes || picture.thumb.size > pictureLimits.bytes)
    throw new Error('invalid')
  const paths = await picturePaths(campaignId, pictureId, picture.full.type)
  const db = await client()
  const total = picture.full.size + picture.thumb.size
  let before = 0
  for (const [path, blob] of [
    [paths.full_path, picture.full],
    [paths.thumb_path, picture.thumb],
  ] as const) {
    if (!done.has(path)) {
      const offset = before
      const result = await uploadWithProgress(db, pictureBucket, path, blob, (share) =>
        onProgress((offset + share * blob.size) / total),
      )
      if (result.error) throw new Error(result.error.statusCode === '403' ? 'quota' : 'unavailable')
      done.add(path)
    }
    before += blob.size
    onProgress(before / total)
  }
  return paths
}

/** Records uploaded files as a picture of the album. A retried record with the same files is a replay. */
export async function addPicture(
  campaignId: string,
  pictureId: string,
  draft: PictureDraft,
  files: { full_path: string; thumb_path: string; width: number; height: number },
) {
  const { data, error } = await (
    await client()
  ).rpc('add_chronicle_picture', {
    target_campaign: uuid(campaignId),
    target_picture: uuid(pictureId),
    payload: { ...draft, ...files },
  })
  if (error) throw fail(error.message)
  return pictureSchema.parse(data)
}

/** Frees the files of an upload that will not be recorded (the uploader or the DM may). */
export async function forgetPictureFiles(paths: string[]) {
  if (!paths.length) return
  await storageOf(await client())
    .from(pictureBucket)
    .remove(paths)
    .catch(() => null)
}

export async function savePicture(
  campaignId: string,
  pictureId: string,
  revision: number,
  draft: PictureDraft,
) {
  const { data, error } = await (
    await client()
  ).rpc('save_chronicle_picture', {
    target_campaign: uuid(campaignId),
    target_picture: uuid(pictureId),
    expected_revision: revision,
    payload: draft,
  })
  if (error) throw fail(error.message)
  return pictureSchema.parse(data)
}

export async function removePicture(
  campaignId: string,
  pictureId: string,
  revision: number,
  removed: boolean,
) {
  const { data, error } = await (
    await client()
  ).rpc('remove_chronicle_picture', {
    target_campaign: uuid(campaignId),
    target_picture: uuid(pictureId),
    expected_revision: revision,
    removed,
  })
  if (error) throw fail(error.message)
  return pictureSchema.parse(data)
}

export async function saveAlbum(
  campaignId: string,
  albumId: string,
  revision: number | null,
  name: string,
) {
  const { data, error } = await (
    await client()
  ).rpc('save_chronicle_album', {
    target_campaign: uuid(campaignId),
    target_album: uuid(albumId),
    expected_revision: revision,
    name,
  })
  if (error) throw fail(error.message)
  return namedAlbumSchema.parse(data)
}

export async function deleteAlbum(campaignId: string, albumId: string, revision: number) {
  const { error } = await (
    await client()
  ).rpc('delete_chronicle_album', {
    target_campaign: uuid(campaignId),
    target_album: uuid(albumId),
    expected_revision: revision,
  })
  if (error) throw fail(error.message)
}

export async function setPortrait(
  campaignId: string,
  personId: string,
  revision: number,
  pictureId: string | null,
) {
  const { data, error } = await (
    await client()
  ).rpc('set_chronicle_portrait', {
    target_campaign: uuid(campaignId),
    target_person: uuid(personId),
    expected_revision: revision,
    target_picture: pictureId === null ? null : uuid(pictureId),
  })
  if (error) throw fail(error.message)
  return personSchema.parse(data)
}

const signer = createBatchSigner(client, pictureBucket, pictureSeconds)

/** A read link for one of the album's files; a contact sheet's thumbnails are signed together. */
export async function pictureUrl(path: string) {
  const { activeSchema } = await import('@/shared/api/supabase')
  if (!path.startsWith(`${activeSchema()}/`)) throw new Error('unavailable')
  return signer(path)
}

/** D3 A: the DM hides a named album from Players, or shows it again. */
export async function setAlbumSecret(
  campaignId: string,
  albumId: string,
  revision: number,
  secret: boolean,
) {
  const { data, error } = await (
    await client()
  ).rpc('set_chronicle_album_secret', {
    target_campaign: uuid(campaignId),
    target_album: uuid(albumId),
    expected_revision: revision,
    secret,
  })
  if (error) throw fail(error.message)
  return namedAlbumSchema.parse(data)
}
