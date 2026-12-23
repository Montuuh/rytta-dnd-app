import { createBatchSigner } from '@/shared/api/batch-sign'
import { storageOf, uploadWithProgress } from '@/shared/api/media'
import { packImageUrl } from '@/shared/api/pack-images'
import { storageUploadError } from '@/shared/api/storage-errors'
import { uploadExtension } from '@/shared/lib/image-encode'
import { paintingsBase } from '@/shared/lib/paintings'
import { encodePicture, type EncodedPicture } from '@/shared/lib/picture-encode'
import { newRequestId } from '@/shared/lib/request-id'
import type { Showable, ShowSource } from '@/shared/ui/show-context'
import type { PreparedFile } from '../domain/shows'
import { client } from './client'
import { PrepareError } from './preparing'

/** RYT-266: the files of what is shown. Nothing in their address says what they are. */
export const shownBucket = 'shown-pictures'
/** Read links are short: once something is no longer shown, its link soon stops working. */
export const shownSeconds = 300
/** A new photo, lighter than the Album's: it is seen at once on the phones of the whole table. */
export const photoLimits = { side: 2048, bytes: 1_500_000, thumb: 480, thumbBytes: 262_144 }

/** A new folder each time: a path already written, even by a failed try, is never written again. */
async function folder(campaignId: string) {
  const { activeSchema } = await import('@/shared/api/supabase')
  return `${activeSchema()}/${campaignId}/${newRequestId()}`
}
const extensionOf = (path: string) => /[.](webp|jpg|png)$/.exec(path)?.[1] ?? 'webp'

const refusal = (error: { message: string; statusCode?: string }) => {
  if (!navigator.onLine) return new PrepareError('offline')
  return new PrepareError(storageUploadError(error) === 'storageQuota' ? 'quota' : 'unavailable')
}

/** An address the picture can be read at, for its size alone. */
async function addressOf({ bucket, full }: ShowSource) {
  if (bucket === 'paintings') return `${paintingsBase}/${full}`
  if (bucket === 'pack-images') return packImageUrl(full)
  const { data } = await storageOf(await client())
    .from(bucket)
    .createSignedUrl(full, 60)
  if (!data) throw new PrepareError('unavailable')
  return data.signedUrl
}

const measured = (src: string) =>
  new Promise<{ width: number; height: number }>((resolve, reject) => {
    const image = new Image()
    image.onload = () =>
      image.naturalWidth > 0 && image.naturalHeight > 0
        ? resolve({ width: image.naturalWidth, height: image.naturalHeight })
        : reject(new PrepareError('unavailable'))
    image.onerror = () => reject(new PrepareError('unavailable'))
    image.src = src
  })

/** Items, creatures and portraits do not keep their size; the picture on screen has it. */
async function sizeOf({ width, height, src, source }: Showable) {
  if (width && height) return { width, height }
  if (src) {
    // What is on screen may be a smaller copy, or an address that has run out.
    const shown = await measured(src).catch(() => null)
    if (shown) return shown
  }
  return measured(await addressOf(source))
}

/** Copies a picture the DM has in front, with its thumbnail when it has one. */
export async function copyPicture(campaignId: string, what: Showable): Promise<PreparedFile> {
  const storage = storageOf(await client())
  const place = await folder(campaignId)
  const { bucket, full } = what.source
  const thumb = 'thumb' in what.source ? what.source.thumb : undefined
  const full_path = `${place}/full.${extensionOf(full)}`
  const thumb_path = thumb ? `${place}/thumb.${extensionOf(thumb)}` : null
  const [size, copied, small] = await Promise.all([
    sizeOf(what),
    storage.copy({ bucket, path: full }, full_path),
    thumb && thumb_path ? storage.copy({ bucket, path: thumb }, thumb_path) : null,
  ])
  if (copied.error) throw refusal(copied.error)
  // Without its thumbnail it is only slower to come.
  return { ...size, full_path, thumb_path: small && !small.error ? thumb_path : null }
}

/** Encodes a photo once, whatever times it has to be sent, and sends it with its thumbnail. */
export function photoSender(campaignId: string, file: File) {
  let encoded: EncodedPicture | null = null
  return async (onProgress: (share: number) => void, signal: AbortSignal) => {
    encoded ??= await encodePicture(file, photoLimits).catch(() => {
      throw new PrepareError('photo')
    })
    const { full, thumb, width, height } = encoded
    const db = await client()
    const place = await folder(campaignId)
    const extension = uploadExtension(full.type)
    const paths = {
      full_path: `${place}/full.${extension}`,
      thumb_path: `${place}/thumb.${extension}`,
    }
    const total = full.size + thumb.size
    let before = 0
    for (const [path, blob] of [
      [paths.full_path, full],
      [paths.thumb_path, thumb],
    ] as const) {
      const offset = before
      const { error } = await uploadWithProgress(
        db,
        shownBucket,
        path,
        blob,
        (share) => onProgress((offset + share * blob.size) / total),
        signal,
      )
      if (error) throw refusal(error)
      before += blob.size
    }
    return { ...paths, width, height }
  }
}

const sign = createBatchSigner(client, shownBucket, shownSeconds)
/** A read link for a file of something shown. */
export async function shownUrl(path: string) {
  const { activeSchema } = await import('@/shared/api/supabase')
  if (!path.startsWith(`${activeSchema()}/`)) throw new Error('unavailable')
  return sign(path)
}
