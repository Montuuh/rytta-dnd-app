import { z } from 'zod'
import { liveNoteKinds, type LiveErrorCode, type LiveNotePayload } from '../domain/live'
import type { EncodedPicture } from './album-repository'

/**
 * RYT-218 (S7 A): notes wait on the device in the order they were taken. Each keeps the id it was
 * given here, so sending it again after a lost answer is harmless. The lines live in localStorage;
 * a picture's encoded files in IndexedDB, keyed by the note.
 */

const queuedSchema = z.object({
  id: z.uuid(),
  payload: z.object({
    kind: z.enum(liveNoteKinds),
    body: z.string(),
    person_id: z.uuid().nullable(),
    fact_id: z.uuid().nullable(),
    picture_id: z.uuid().nullable(),
    dm_only: z.boolean(),
    noted_at: z.string(),
  }),
  /** A picture note: what the album records with it, and whether its files were recorded. */
  picture: z
    .object({ caption: z.string(), people: z.array(z.uuid()), recorded: z.boolean() })
    .nullable(),
  failed: z.string().nullable(),
})
export type QueuedNote = z.infer<typeof queuedSchema> & { failed: LiveErrorCode | null }

const key = (userId: string, campaignId: string) => `rytta:live-notes:${userId}:${campaignId}`

export function readQueue(userId: string, campaignId: string): QueuedNote[] {
  try {
    const raw = localStorage.getItem(key(userId, campaignId))
    if (!raw) return []
    const parsed = z.array(queuedSchema).safeParse(JSON.parse(raw))
    return parsed.success ? (parsed.data as QueuedNote[]) : []
  } catch {
    return []
  }
}

/** False when the device refused to keep the queue (storage full or blocked). */
export function writeQueue(userId: string, campaignId: string, queue: QueuedNote[]) {
  try {
    if (queue.length) localStorage.setItem(key(userId, campaignId), JSON.stringify(queue))
    else localStorage.removeItem(key(userId, campaignId))
    return true
  } catch {
    return false
  }
}

export const queuedNote = (
  id: string,
  payload: LiveNotePayload,
  picture: { caption: string; people: string[] } | null,
): QueuedNote => ({
  id,
  payload,
  picture: picture ? { ...picture, recorded: false } : null,
  failed: null,
})

// ---------- Picture files ----------

const database = 'rytta-live-notes'
const store = 'pictures'

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('unavailable'))
    const request = indexedDB.open(database, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(store)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('unavailable'))
  })
}

async function run<T>(mode: IDBTransactionMode, act: (s: IDBObjectStore) => IDBRequest<T>) {
  const db = await open()
  try {
    return await new Promise<T>((resolve, reject) => {
      const request = act(db.transaction(store, mode).objectStore(store))
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error ?? new Error('unavailable'))
    })
  } finally {
    db.close()
  }
}

export const keepPicture = (noteId: string, picture: EncodedPicture) =>
  run('readwrite', (s) => s.put(picture, noteId)).then(() => undefined)

export async function readPicture(noteId: string): Promise<EncodedPicture | null> {
  const value = (await run('readonly', (s) => s.get(noteId))) as EncodedPicture | undefined
  return value && value.full instanceof Blob && value.thumb instanceof Blob ? value : null
}

export const dropPicture = (noteId: string) =>
  run('readwrite', (s) => s.delete(noteId))
    .then(() => undefined)
    .catch(() => undefined)
