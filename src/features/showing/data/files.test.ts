import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Showable } from '@/shared/ui/show-context'
import { campaignId, file } from '../domain/shows.fixture'
import { copyPicture, photoSender, shownUrl } from './files'

const media = vi.hoisted(() => ({
  copy: vi.fn(),
  createSignedUrl: vi.fn(),
  uploadWithProgress: vi.fn(),
  encodePicture: vi.fn(),
}))
vi.mock('./client', () => ({ client: async () => ({}) }))
vi.mock('@/shared/api/supabase', () => ({ activeSchema: () => 'pre' }))
vi.mock('@/shared/api/pack-images', () => ({
  packImageUrl: async (path: string) => `pack:${path}`,
}))
vi.mock('@/shared/api/media', () => ({
  storageOf: () => ({
    copy: media.copy,
    from: () => ({ createSignedUrl: media.createSignedUrl }),
  }),
  uploadWithProgress: media.uploadWithProgress,
}))
vi.mock('@/shared/lib/picture-encode', () => ({ encodePicture: media.encodePicture }))

const done = { data: {}, error: null }
const full = { message: 'new row violates row-level security policy', statusCode: '403' }
const place = new RegExp(`^pre/${campaignId}/[0-9a-f-]{36}/(full|thumb)[.](webp|jpg|png)$`)
const measured: string[] = []
/** Pictures whose address holds "gone" do not load. */
class FakeImage {
  onload = () => {}
  onerror = () => {}
  naturalWidth = 640
  naturalHeight = 480
  set src(address: string) {
    measured.push(address)
    queueMicrotask(() => (address.includes('gone') ? this.onerror() : this.onload()))
  }
}

beforeEach(() => {
  measured.length = 0
  vi.stubGlobal('Image', FakeImage)
  vi.stubGlobal('navigator', { onLine: true })
  for (const mock of Object.values(media)) mock.mockReset()
  media.copy.mockResolvedValue(done)
  media.uploadWithProgress.mockResolvedValue(done)
  media.createSignedUrl.mockResolvedValue({ data: { signedUrl: 'signed:' }, error: null })
})
afterEach(() => vi.unstubAllGlobals())

const album: Showable = {
  source: { bucket: 'chronicle-pictures', full: file.full_path, thumb: file.thumb_path },
  src: 'blob:faro',
  title: '',
  alt: '',
  label: 'El faro',
  width: 1024,
  height: 768,
}
const merrow: Showable = {
  source: { bucket: 'paintings', full: 'bestiary/art/merrow.webp' },
  src: null,
  title: '',
  alt: '',
  label: 'Ahogado',
}

describe('copying what the DM has in front', () => {
  it('asks for the picture and its thumbnail, at an address that says nothing', async () => {
    const copy = await copyPicture(campaignId, album)
    expect(copy).toMatchObject({ width: 1024, height: 768 })
    expect(copy.full_path).toMatch(place)
    expect(copy.thumb_path).toBe(copy.full_path.replace('full', 'thumb'))
    expect(media.copy.mock.calls).toEqual([
      [{ bucket: 'chronicle-pictures', path: file.full_path }, copy.full_path],
      [{ bucket: 'chronicle-pictures', path: file.thumb_path }, copy.thumb_path],
    ])
    expect(measured).toEqual([])
  })
  it('measures a painting, and its name goes nowhere', async () => {
    const copy = await copyPicture(campaignId, merrow)
    expect(measured).toEqual(['https://media.rytta.app/paintings/bestiary/art/merrow.webp'])
    expect(copy).toMatchObject({ width: 640, height: 480, thumb_path: null })
    expect(JSON.stringify(copy)).not.toMatch(/merrow|ahogado/i)
  })
  it('measures what is on screen, and the original when that no longer loads', async () => {
    const source = { bucket: 'item-images', full: `pre/${campaignId}/items/a.png` } as const
    const copy = await copyPicture(campaignId, { ...merrow, source, src: 'blob:lantern' })
    expect(copy.full_path).toMatch(/full[.]png$/)
    await copyPicture(campaignId, { ...merrow, source, src: 'https://files.example/gone' })
    expect(measured).toEqual(['blob:lantern', 'https://files.example/gone', 'signed:'])
    await copyPicture(campaignId, { ...merrow, source: { ...source, bucket: 'pack-images' } })
    expect(measured.at(-1)).toBe(`pack:${source.full}`)
  })
  it('goes on without a thumbnail that did not copy, never without the picture', async () => {
    media.copy.mockImplementation(async (_from: unknown, to: string) =>
      to.includes('thumb') ? { data: null, error: { message: 'x' } } : done,
    )
    expect((await copyPicture(campaignId, album)).thumb_path).toBeNull()
    media.copy.mockResolvedValue({ data: null, error: { message: 'Payload too large' } })
    await expect(copyPicture(campaignId, album)).rejects.toMatchObject({ reason: 'unavailable' })
  })
  it('tells a full campaign and a lost connection apart', async () => {
    media.copy.mockResolvedValue({ data: null, error: full })
    await expect(copyPicture(campaignId, album)).rejects.toMatchObject({ reason: 'quota' })
    vi.stubGlobal('navigator', { onLine: false })
    await expect(copyPicture(campaignId, album)).rejects.toMatchObject({ reason: 'offline' })
  })
})

describe('sending a photo', () => {
  const photo = new File(['x'], 'cripta-secreta.jpg', { type: 'image/jpeg' })
  const encoded = {
    full: new Blob(['x'.repeat(300)], { type: 'image/jpeg' }),
    thumb: new Blob(['x'.repeat(100)], { type: 'image/jpeg' }),
    width: 2048,
    height: 1536,
  }
  const { signal } = new AbortController()
  it('sends both files and counts them as one', async () => {
    media.encodePicture.mockResolvedValue(encoded)
    media.uploadWithProgress.mockImplementation(async (...args: unknown[]) => {
      ;(args[4] as (share: number) => void)(1)
      return done
    })
    const progress = vi.fn()
    const sent = await photoSender(campaignId, photo)(progress, signal)
    expect(sent).toMatchObject({ width: 2048, height: 1536 })
    expect(sent.full_path).toMatch(place)
    expect(sent.full_path).toMatch(/full[.]jpg$/)
    expect(progress.mock.calls).toEqual([[0.75], [1]])
    expect(media.encodePicture.mock.calls[0]![1]).toMatchObject({ side: 2048, bytes: 1_500_000 })
  })
  it('tries again at a new address without encoding again', async () => {
    media.encodePicture.mockResolvedValue(encoded)
    media.uploadWithProgress.mockResolvedValueOnce({ data: null, error: { message: 'x' } })
    const send = photoSender(campaignId, photo)
    await expect(send(() => {}, signal)).rejects.toMatchObject({ reason: 'unavailable' })
    await send(() => {}, signal)
    expect(media.encodePicture).toHaveBeenCalledTimes(1)
    const paths = media.uploadWithProgress.mock.calls.map((call) => call[2] as string)
    expect(new Set(paths.map((path) => path.split('/')[2])).size).toBe(2)
  })
  it('says when this browser cannot open it', async () => {
    media.encodePicture.mockRejectedValue(new Error('invalid'))
    await expect(photoSender(campaignId, photo)(() => {}, signal)).rejects.toMatchObject({
      reason: 'photo',
    })
    expect(media.uploadWithProgress).not.toHaveBeenCalled()
  })
})

it('signs nothing of another environment', async () => {
  await expect(shownUrl(file.full_path)).rejects.toThrow('unavailable')
})
