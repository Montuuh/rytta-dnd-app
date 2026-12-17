// RYT-242 (ADR 067, "Pictures"): pictures through the MCP server. A picture comes only from ChatGPT
// (its file parameters: a temporary download link on OpenAI's file hosts); the server checks it,
// crops and scales it as the app's editor does, and stores it through the media Worker with the
// member's own session. Runtime-free: the Deno entry passes `fetch` and the Worker client.
import { Image, ImageType } from 'imagescript'
import * as z from 'zod'
import { ToolError } from './core.ts'

/** The file a ChatGPT file parameter carries (`_meta["openai/fileParams"]`). */
export const fileParam = z
  .object({
    download_url: z.string().max(4000),
    file_id: z.string().max(300),
    mime_type: z.string().max(100).optional(),
    file_name: z.string().max(300).optional(),
  })
  .strict()
  .describe(
    'An image file from ChatGPT: the picture it generated or the member attached. Pass the file itself (its file_id), never a link typed in chat.',
  )

export type FileParam = z.infer<typeof fileParam>

/** Hosts ChatGPT's file links may come from: each entry matches itself and its subdomains. */
export const defaultFileHosts = ['oaiusercontent.com']

export const MAX_DOWNLOAD_BYTES = 20 * 1024 * 1024
/** The Worker's limit for pictures (workers/media-api/src/lib.ts). */
export const MAX_STORED_BYTES = 1024 * 1024
const MAX_SIDE = 1024
/** ChatGPT pictures are 1 to 2.5 megapixels; anything past 12 is refused before decoding. */
export const MAX_PIXELS = 12_000_000
const THUMB_SIDE = 512

export type Fetch = (input: string, init?: RequestInit) => Promise<Response>

/** Whether a link may be fetched: https on an allowed host, no IP address, port or credentials. */
export function allowedLink(link: string, hosts: string[]): URL | null {
  let url: URL
  try {
    url = new URL(link)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return null
  const host = url.hostname.toLowerCase().replace(/\.$/, '')
  if (!host || /^[0-9.]+$/.test(host) || host.includes(':') || host.startsWith('[')) return null
  return hosts.some((allowed) => host === allowed || host.endsWith(`.${allowed}`)) ? url : null
}

/** The picture's format from its first bytes; null for anything that is not PNG, JPEG or WebP. */
export function sniff(bytes: Uint8Array): 'png' | 'jpeg' | 'webp' | null {
  if (
    bytes.length > 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  )
    return 'png'
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg'
  if (
    bytes.length > 12 &&
    String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' &&
    String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP'
  )
    return 'webp'
  return null
}

/** Reads a body up to `limit` bytes; null when it is larger. */
export async function boundedBytes(response: Response, limit: number): Promise<Uint8Array | null> {
  const declared = Number(response.headers.get('content-length') ?? 0)
  if (declared > limit) {
    await response.body?.cancel()
    return null
  }
  if (!response.body) return new Uint8Array()
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > limit) {
      await reader.cancel()
      return null
    }
    chunks.push(value)
  }
  const all = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    all.set(chunk, offset)
    offset += chunk.byteLength
  }
  return all
}

/**
 * Downloads a ChatGPT file: only from allowed hosts (redirects are followed only onto allowed
 * hosts, at most three), at most 20 MB, and only PNG, JPEG or WebP bytes. The link is a bearer
 * credential: it is never logged or stored; a refused host is logged by name alone.
 */
export async function downloadPicture(
  file: FileParam,
  fetcher: Fetch,
  hosts: string[] = defaultFileHosts,
  log: (line: string) => void = () => {},
): Promise<Uint8Array> {
  let url = allowedLink(file.download_url, hosts)
  if (!url) {
    log(`mcp picture refused host: ${safeHost(file.download_url)}`)
    throw new ToolError(
      'Rytta takes pictures only from ChatGPT files: attach or generate the image in ChatGPT and pass that file.',
    )
  }
  for (let hop = 0; ; hop += 1) {
    let response: Response
    try {
      response = await fetcher(url.toString(), {
        redirect: 'manual',
        signal: AbortSignal.timeout(20_000),
      })
    } catch {
      throw new ToolError('The image could not be downloaded from ChatGPT. Try again.')
    }
    if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel()
      const next = allowedLink(
        new URL(response.headers.get('location') ?? '', url).toString(),
        hosts,
      )
      if (!next || hop >= 3) {
        log(`mcp picture refused redirect: ${safeHost(response.headers.get('location') ?? '')}`)
        throw new ToolError('The image could not be downloaded from ChatGPT. Try again.')
      }
      url = next
      continue
    }
    if (!response.ok) {
      await response.body?.cancel()
      throw new ToolError(
        'The image link from ChatGPT has expired or cannot be read. Pass the file again.',
      )
    }
    const bytes = await boundedBytes(response, MAX_DOWNLOAD_BYTES)
    if (!bytes) throw new ToolError('The image is larger than 20 MB.')
    if (!sniff(bytes)) throw new ToolError('The file is not a PNG, JPEG or WebP image.')
    return bytes
  }
}

function safeHost(link: string) {
  try {
    return new URL(link).hostname.slice(0, 100)
  } catch {
    return 'invalid'
  }
}

/** Decodes a still image; `side` is the smallest size the long side (or, for a crop, the short one) needs. */
async function decode(bytes: Uint8Array, side: number, crop = false) {
  if (!sniff(bytes)) throw new ToolError('The file is not a PNG, JPEG or WebP image.')
  let info: ReturnType<typeof ImageType.info> = null
  try {
    info = ImageType.info(bytes)
  } catch {
    info = null
  }
  if (!info || info.width < 1 || info.height < 1 || info.width * info.height > MAX_PIXELS)
    throw new ToolError('The image is too large or cannot be read.')
  try {
    // The limit holds while decoding too; a large JPEG decodes straight to near the size needed.
    const image = await Image.decode(bytes, {
      maxPixels: MAX_PIXELS,
      threads: 1,
      sizeHint: info.width >= info.height !== crop ? { width: side } : { height: side },
    })
    if (!(image instanceof Image)) throw new Error('not a still image')
    return image
  } catch {
    throw new ToolError('The image cannot be read.')
  }
}

/**
 * The picture Rytta stores: square (portraits and creatures, cropped from the centre) or whole
 * (items), at most 1024 px, WebP under 1 MB, as the app's editor makes it.
 */
export async function preparePicture(
  bytes: Uint8Array,
  shape: 'square' | 'whole',
): Promise<{ bytes: Uint8Array; width: number; height: number }> {
  const image = await decode(bytes, MAX_SIDE, shape === 'square')
  if (shape === 'square') {
    const side = Math.min(image.width, image.height, MAX_SIDE)
    image.resize({ width: side, height: side, fit: 'cover' })
  } else if (Math.max(image.width, image.height) > MAX_SIDE) {
    image.resize({ width: MAX_SIDE, height: MAX_SIDE, fit: 'inside' })
  }
  for (const scale of [1, 0.75, 0.5]) {
    if (scale < 1)
      image.resize({
        width: Math.max(1, Math.round(image.width * scale)),
        height: Math.max(1, Math.round(image.height * scale)),
      })
    for (const quality of [85, 80, 75, 70]) {
      const encoded = await image.encodeWebP({ quality })
      if (encoded.byteLength <= MAX_STORED_BYTES)
        return { bytes: encoded, width: image.width, height: image.height }
    }
  }
  throw new ToolError('The image cannot be made small enough for Rytta.')
}

/** A small JPEG of a stored picture, for the model to see (at most 512 px). */
export async function thumbnail(bytes: Uint8Array): Promise<string> {
  const image = await decode(bytes, THUMB_SIDE)
  if (Math.max(image.width, image.height) > THUMB_SIDE)
    image.resize({ width: THUMB_SIDE, height: THUMB_SIDE, fit: 'inside' })
  const jpeg = await image.encodeJPEG({ quality: 80 })
  let binary = ''
  for (let i = 0; i < jpeg.length; i += 0x8000)
    binary += String.fromCharCode(...jpeg.subarray(i, i + 0x8000))
  return btoa(binary)
}

/** The media Worker as the member, inside the open MCP call. */
export interface Media {
  /** `public` or `pre`: the first segment of every stored path. */
  environment: 'public' | 'pre'
  /** Downloads a ChatGPT file (checked hosts, size and type). */
  download(file: FileParam): Promise<Uint8Array>
  /** Stores a prepared picture at `bucket/path`; refused by the database's rules or quotas. */
  upload(bucket: string, path: string, bytes: Uint8Array): Promise<void>
  /** Removes a stored picture nothing uses yet (a change that could not be queued or attached). */
  forget(bucket: string, path: string): Promise<void>
  /** A link valid for an hour, when the member may read the picture. */
  sign(bucket: string, path: string): Promise<string | null>
  /** The bytes of a signed link or a public Rytta picture (at most 5 MB). */
  read(link: string): Promise<Uint8Array | null>
}

/** What a picture tool returns: data for the envelope and, when there is one, the image. */
export class PictureResult {
  readonly data: unknown
  readonly image: { data: string; mimeType: 'image/jpeg' } | null
  constructor(data: unknown, image: { data: string; mimeType: 'image/jpeg' } | null) {
    this.data = data
    this.image = image
  }
}

/** Reads a picture through its link and returns it with a thumbnail the model can see. */
export async function pictureResult(
  media: Media,
  data: Record<string, unknown>,
  link: string | null,
): Promise<PictureResult> {
  if (!link) return new PictureResult({ ...data, picture: null }, null)
  const bytes = await media.read(link).catch(() => null)
  const image = bytes ? await thumbnail(bytes).catch(() => null) : null
  return new PictureResult(
    { ...data, picture: { link, link_valid_for: link.includes('token=') ? '1 hour' : 'public' } },
    image ? { data: image, mimeType: 'image/jpeg' } : null,
  )
}

/** A new path in the entity's folder, as the app names uploads. */
export const picturePath = (media: Media, campaign: string, folder: string) =>
  `${media.environment}/${campaign}/${folder}/${crypto.randomUUID()}.webp`
