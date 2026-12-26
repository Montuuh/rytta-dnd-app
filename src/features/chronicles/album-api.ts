import { useCallback, useEffect, useRef, useState } from 'react'
import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useAuth } from '@/features/auth'
import { liveChannelUp, livePollInterval } from '@/shared/lib/live-poll'
import { chroniclesScope, dmPollMs, useChronicleAccess } from './api'
import {
  addPicture,
  deleteAlbum,
  forgetPictureFiles,
  getAlbum,
  pictureSeconds,
  pictureUrl,
  removePicture,
  saveAlbum,
  savePicture,
  setAlbumSecret,
  setPortrait,
  uploadPictureFiles,
} from './data/album-repository'
import { chroniclesChannelKey } from './data/repository'
import { encodePicture } from './data/picture-encode'
import type { Album, Picture, PictureDraft } from './domain/album'
import type { Chronicle, Person } from './domain/chronicle'

export const albumScope = (userId: string, campaignId: string) =>
  [...chroniclesScope(userId, campaignId), 'album'] as const

/**
 * RYT-009: the album. It sits under the chronicle's key, so the chronicle signal that refreshes
 * the cast refreshes it too; polling is the fallback.
 */
export function useAlbum(enabled = true) {
  const { campaign, userId, open } = useChronicleAccess()
  return useQuery(
    queryOptions({
      queryKey: albumScope(userId, campaign.id),
      queryFn: ({ signal }) => getAlbum(campaign.id, signal),
      enabled: open && enabled,
      // DM-only changes move no signal, so the DM's other device polls as the cast does.
      refetchInterval: () =>
        campaign.role === 'dm'
          ? dmPollMs
          : livePollInterval(liveChannelUp(chroniclesChannelKey(campaign.id)), 30_000),
      refetchIntervalInBackground: false,
      refetchOnWindowFocus: true,
      retry: 1,
    }),
  )
}

/** A read link for an album file, cached a little under its lifetime. */
export function usePictureUrl(path: string | null) {
  const { userId } = useChronicleAccess()
  return useQuery({
    queryKey: ['private', userId, 'chronicle-picture', path],
    queryFn: () => pictureUrl(path!),
    enabled: Boolean(path) && userId !== '',
    staleTime: pictureSeconds * 800,
    gcTime: pictureSeconds * 900,
    retry: false,
  })
}

const withPicture = (album: Album | undefined, picture: Picture) =>
  album
    ? { ...album, pictures: [...album.pictures.filter((p) => p.id !== picture.id), picture] }
    : album

/** Every write of the album and of portraits. A refused write reloads what it touched. */
export function useAlbumWrites() {
  const { campaign, userId } = useChronicleAccess()
  const { controller } = useAuth()
  const cache = useQueryClient()
  const scope = albumScope(userId, campaign.id)
  const cast = chroniclesScope(userId, campaign.id)
  const same = () => !!userId && controller?.getSnapshot().user?.id === userId
  const check = () => {
    if (!navigator.onLine || !same()) throw new Error('unavailable')
  }
  const recover = async (error: Error) => {
    if (same() && error.message !== 'invalid') await cache.invalidateQueries({ queryKey: cast })
  }
  const put = (picture: Picture) => {
    if (same()) cache.setQueryData<Album>(scope, (album) => withPicture(album, picture))
  }
  // A portrait shows a picture's caption and removal, so the cast reloads after those change.
  const touchCast = () => {
    if (same()) void cache.invalidateQueries({ queryKey: cast, exact: true })
  }
  const options = { retry: false, networkMode: 'always', onError: recover } as const

  const save = useMutation({
    ...options,
    mutationFn: async (input: { picture: Picture; draft: PictureDraft }) => {
      check()
      return savePicture(campaign.id, input.picture.id, input.picture.revision, input.draft)
    },
    onSuccess: (picture) => {
      put(picture)
      touchCast()
    },
  })
  const remove = useMutation({
    ...options,
    mutationFn: async (input: { id: string; revision: number; removed: boolean }) => {
      check()
      return removePicture(campaign.id, input.id, input.revision, input.removed)
    },
    onSuccess: (picture) => {
      put(picture)
      touchCast()
    },
  })
  const album = useMutation({
    ...options,
    mutationFn: async (input: { id: string; revision: number | null; name: string }) => {
      check()
      return saveAlbum(campaign.id, input.id, input.revision, input.name)
    },
    onSuccess: (saved) => {
      if (!same()) return
      cache.setQueryData<Album>(scope, (current) =>
        current
          ? { ...current, albums: [...current.albums.filter((a) => a.id !== saved.id), saved] }
          : current,
      )
    },
  })
  const dropAlbum = useMutation({
    ...options,
    mutationFn: async (input: { id: string; revision: number }) => {
      check()
      await deleteAlbum(campaign.id, input.id, input.revision)
    },
    onSuccess: async () => {
      if (same()) await cache.invalidateQueries({ queryKey: scope })
    },
  })
  const portrait = useMutation({
    ...options,
    mutationFn: async (input: { person: Person; pictureId: string | null }) => {
      check()
      return setPortrait(campaign.id, input.person.id, input.person.revision, input.pictureId)
    },
    onSuccess: (person) => {
      if (!same()) return
      cache.setQueryData<Chronicle>(cast, (list) =>
        list
          ? { ...list, people: [...list.people.filter((p) => p.id !== person.id), person] }
          : list,
      )
      void cache.invalidateQueries({ queryKey: scope })
    },
  })
  /** Á8: a new picture sent straight from a person's card, filed under Portraits, then set. */
  const uploadPortrait = useMutation({
    ...options,
    mutationFn: async (input: { person: Person; file: File; episode: number }) => {
      check()
      const id = crypto.randomUUID()
      const encoded = await encodePicture(input.file)
      const paths = await uploadPictureFiles(campaign.id, id, encoded, () => undefined)
      const picture = await addPicture(
        campaign.id,
        id,
        {
          episode: input.episode,
          caption: '',
          alt: '',
          albums: ['portraits'],
          people: [input.person.id],
          dm_only: input.person.dm_only,
        },
        { ...paths, width: encoded.width, height: encoded.height },
      )
      put(picture)
      return setPortrait(campaign.id, input.person.id, input.person.revision, picture.id)
    },
    onSuccess: (person) => {
      if (!same()) return
      cache.setQueryData<Chronicle>(cast, (list) =>
        list
          ? { ...list, people: [...list.people.filter((p) => p.id !== person.id), person] }
          : list,
      )
    },
  })
  // D3 A: the DM hides a named album from Players; its own pictures go with it.
  const albumSecret = useMutation({
    ...options,
    mutationFn: async (input: { id: string; revision: number; secret: boolean }) => {
      check()
      return setAlbumSecret(campaign.id, input.id, input.revision, input.secret)
    },
    onSuccess: async () => {
      if (same()) await cache.invalidateQueries({ queryKey: scope })
    },
  })
  return { save, remove, album, dropAlbum, albumSecret, portrait, uploadPortrait }
}

export type Upload = {
  id: string
  name: string
  /** The roll it is going to. */
  episode: number | null
  /** A local preview while the picture travels. */
  preview: string
  share: number
  state: 'encoding' | 'sending' | 'failed' | 'done'
  error?: string
}
type Job = {
  file: File
  draft: PictureDraft
  encoded?: Awaited<ReturnType<typeof encodePicture>>
  sent: Set<string>
  paths?: { full_path: string; thumb_path: string }
}

/**
 * Á2: pictures go up one by one as soon as they are picked, each with its progress; a failed one
 * stays in place to retry. Each lands in the album when its files are recorded.
 */
export function usePictureUploads() {
  const { campaign, userId } = useChronicleAccess()
  const cache = useQueryClient()
  const scope = albumScope(userId, campaign.id)
  const [uploads, setUploads] = useState<Upload[]>([])
  const jobs = useRef(new Map<string, Job>())
  const queue = useRef<string[]>([])
  const running = useRef(false)

  const patch = useCallback((id: string, change: Partial<Upload>) => {
    setUploads((list) => list.map((u) => (u.id === id ? { ...u, ...change } : u)))
  }, [])

  const runOne = useCallback(
    async (id: string) => {
      const job = jobs.current.get(id)
      if (!job) return
      try {
        if (!navigator.onLine) throw new Error('unavailable')
        if (!job.encoded) {
          patch(id, { state: 'encoding', share: 0, error: undefined })
          job.encoded = await encodePicture(job.file)
        }
        patch(id, { state: 'sending', error: undefined })
        job.paths = await uploadPictureFiles(
          campaign.id,
          id,
          job.encoded,
          (share) => patch(id, { share: Math.min(0.95, share * 0.95) }),
          job.sent,
        )
        const picture = await addPicture(campaign.id, id, job.draft, {
          ...job.paths,
          width: job.encoded.width,
          height: job.encoded.height,
        })
        cache.setQueryData<Album>(scope, (album) => withPicture(album, picture))
        patch(id, { state: 'done', share: 1 })
        jobs.current.delete(id)
      } catch (error) {
        patch(id, {
          state: 'failed',
          error: error instanceof Error ? error.message : 'unavailable',
        })
      }
    },
    [cache, campaign.id, patch, scope],
  )

  const pump = useCallback(async () => {
    if (running.current) return
    running.current = true
    while (queue.current.length) await runOne(queue.current.shift()!)
    running.current = false
  }, [runOne])

  /** Starts sending files into a roll; returns the new pictures' ids. */
  const add = useCallback(
    (files: File[], draft: PictureDraft) => {
      const added = files.map((file) => {
        const id = crypto.randomUUID()
        jobs.current.set(id, { file, draft, sent: new Set() })
        return {
          id,
          name: file.name,
          episode: draft.episode,
          preview: URL.createObjectURL(file),
          share: 0,
          state: 'encoding' as const,
        }
      })
      setUploads((list) => [...list.filter((u) => u.state !== 'done'), ...added])
      queue.current.push(...added.map((u) => u.id))
      void pump()
      return added.map((u) => u.id)
    },
    [pump],
  )
  const retry = useCallback(
    (id: string) => {
      if (!jobs.current.has(id)) return
      patch(id, { state: 'sending', error: undefined })
      queue.current.push(id)
      void pump()
    },
    [patch, pump],
  )
  /** Gives up a failed upload and frees whatever files of it already arrived. */
  const discard = useCallback((id: string) => {
    const job = jobs.current.get(id)
    jobs.current.delete(id)
    if (job?.sent.size) void forgetPictureFiles([...job.sent])
    setUploads((list) => list.filter((u) => u.id !== id))
  }, [])
  /** Settings chosen in the batch sheet apply to the pictures still on their way. */
  const retarget = useCallback((ids: string[], draft: Partial<PictureDraft>) => {
    for (const id of ids) {
      const job = jobs.current.get(id)
      if (job) job.draft = { ...job.draft, ...draft }
    }
    if (draft.episode !== undefined)
      setUploads((list) =>
        list.map((u) => (ids.includes(u.id) ? { ...u, episode: draft.episode! } : u)),
      )
  }, [])

  // Local previews are freed when their tile goes.
  const previews = useRef(new Map<string, string>())
  useEffect(() => {
    const live = new Set(uploads.filter((u) => u.state !== 'done').map((u) => u.id))
    for (const upload of uploads) previews.current.set(upload.id, upload.preview)
    for (const [id, url] of previews.current)
      if (!live.has(id)) {
        URL.revokeObjectURL(url)
        previews.current.delete(id)
      }
  }, [uploads])
  useEffect(
    () => () => {
      for (const url of previews.current.values()) URL.revokeObjectURL(url)
    },
    [],
  )

  return {
    uploads: uploads.filter((u) => u.state !== 'done'),
    finished: uploads.filter((u) => u.state === 'done').map((u) => u.id),
    add,
    retry,
    discard,
    retarget,
  }
}
