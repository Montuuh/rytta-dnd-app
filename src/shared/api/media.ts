import { config } from '@/shared/lib/config'

/**
 * RYT-198 (ADR 063): files live in Cloudflare R2 behind the media Worker, which speaks the part of
 * the Supabase Storage API the app uses. `storageOf` hands adapters that client when
 * `VITE_MEDIA_URL` is set and Supabase Storage otherwise, so a deployment switches by
 * configuration. Uploads are sent raw (not multipart) so the Worker streams them to R2.
 */
type Failure = { message: string; statusCode?: string }
type Result<T> = { data: T | null; error: Failure | null }
type Signed = { path: string | null; signedUrl: string | null; error: string | null }

export type FileBucket = {
  upload: (path: string, body: Blob, options: { contentType: string }) => Promise<Result<unknown>>
  remove: (paths: string[]) => Promise<Result<unknown>>
  createSignedUrl: (path: string, seconds: number) => Promise<Result<{ signedUrl: string }>>
  createSignedUrls: (paths: string[], seconds: number) => Promise<Result<Signed[]>>
}
export type FileStorage = { from: (bucket: string) => FileBucket }

type SessionSource = {
  auth?: { getSession: () => Promise<{ data: { session: { access_token: string } | null } }> }
  storage: FileStorage
}

const mediaBase = () => config.VITE_MEDIA_URL?.replace(/\/$/, '')

/** The public origin of published pack pictures, when the deployment serves them from R2. */
export const mediaPublicBase = () =>
  config.VITE_MEDIA_URL ? config.VITE_MEDIA_PUBLIC_URL?.replace(/\/$/, '') : undefined

async function call<T>(
  db: SessionSource,
  method: string,
  path: string,
  body?: BodyInit,
  type = 'application/json',
): Promise<Result<T>> {
  const token = (await db.auth?.getSession())?.data.session?.access_token
  if (!token) return { data: null, error: { message: 'Unauthorized', statusCode: '401' } }
  try {
    const response = await fetch(`${mediaBase()}/storage/v1/${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': type },
      body,
    })
    const json = (await response.json().catch(() => null)) as unknown
    if (!response.ok) {
      const message =
        json && typeof json === 'object' && 'message' in json && typeof json.message === 'string'
          ? json.message
          : `HTTP ${response.status}`
      return { data: null, error: { message, statusCode: String(response.status) } }
    }
    return { data: json as T, error: null }
  } catch {
    return { data: null, error: { message: 'unavailable' } }
  }
}

const encodePath = (path: string) => path.split('/').map(encodeURIComponent).join('/')

function mediaBucket(db: SessionSource, bucket: string): FileBucket {
  const absolute = (relative: string | null) =>
    relative ? `${mediaBase()}/storage/v1${relative}` : null
  return {
    upload: (path, body, options) =>
      call(db, 'POST', `object/${bucket}/${encodePath(path)}`, body, options.contentType),
    remove: (paths) => call(db, 'DELETE', `object/${bucket}`, JSON.stringify({ prefixes: paths })),
    async createSignedUrl(path, seconds) {
      const result = await call<{ signedURL: string }>(
        db,
        'POST',
        `object/sign/${bucket}/${encodePath(path)}`,
        JSON.stringify({ expiresIn: seconds }),
      )
      const signedUrl = absolute(result.data?.signedURL ?? null)
      return signedUrl ? { data: { signedUrl }, error: null } : { data: null, error: result.error }
    },
    async createSignedUrls(paths, seconds) {
      const result = await call<{ path: string; signedURL: string | null; error: string | null }[]>(
        db,
        'POST',
        `object/sign/${bucket}`,
        JSON.stringify({ expiresIn: seconds, paths }),
      )
      if (!result.data) return { data: null, error: result.error }
      return {
        data: result.data.map((row) => ({
          path: row.path,
          error: row.error,
          signedUrl: absolute(row.signedURL),
        })),
        error: null,
      }
    },
  }
}

/** The file store of this deployment: the media Worker when configured, else Supabase Storage. */
export function storageOf(db: SessionSource): FileStorage {
  if (!mediaBase()) return db.storage
  return { from: (bucket) => mediaBucket(db, bucket) }
}
