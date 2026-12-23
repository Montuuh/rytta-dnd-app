import { afterEach, describe, expect, it, vi } from 'vitest'
import { encodePicture, fitWithin } from './picture-encode'

const limits = { side: 2048, bytes: 1_500_000, thumb: 480, thumbBytes: 262_144 }

/** A browser whose files weigh `perPixel` bytes for each pixel. */
function browser(photo: { width: number; height: number }, perPixel: number) {
  const close = vi.fn()
  const canvas = () => ({
    width: 0,
    height: 0,
    getContext: () => ({ drawImage: () => {} }),
    toDataURL: () => 'data:image/webp;base64,',
    toBlob(this: { width: number; height: number }, done: (blob: Blob) => void, type: string) {
      done(new Blob([new Uint8Array(this.width * this.height * perPixel)], { type }))
    },
  })
  vi.stubGlobal('document', { createElement: canvas })
  vi.stubGlobal('requestAnimationFrame', (step: () => void) => step())
  vi.stubGlobal(
    'createImageBitmap',
    vi.fn(async () => ({ ...photo, close })),
  )
  return { close }
}
const file = (type = 'image/jpeg') => new File(['x'], 'IMG_2041.jpg', { type })

describe('encodePicture', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('keeps the long side and the thumbnail within the limits it is given', async () => {
    const { close } = browser({ width: 4000, height: 3000 }, 0.1)
    const picture = await encodePicture(file(), limits)
    expect(picture).toMatchObject({ width: 2048, height: 1536 })
    expect(picture.full.type).toBe('image/webp')
    expect(picture.thumb.size).toBeLessThanOrEqual(480 * 360)
    const album = await encodePicture(file(), { ...limits, side: 2560 })
    expect(album).toMatchObject({ width: 2560, height: 1920 })
    expect(close).toHaveBeenCalledTimes(2)
  })

  it('shrinks what is still too heavy and says the size it ended with', async () => {
    browser({ width: 4000, height: 3000 }, 0.5)
    const picture = await encodePicture(file(), limits)
    expect(picture).toMatchObject({ width: 1536, height: 1152 })
    expect(picture.full.size).toBeLessThanOrEqual(limits.bytes)
  })

  it('refuses what is not a picture and what the browser cannot open', async () => {
    browser({ width: 10, height: 10 }, 1)
    await expect(encodePicture(file('application/pdf'), limits)).rejects.toThrow('invalid')
    vi.stubGlobal('createImageBitmap', () => Promise.reject(new Error('InvalidStateError')))
    await expect(encodePicture(file('image/heic'), limits)).rejects.toThrow('invalid')
  })
})

describe('fitWithin', () => {
  it('fits the long side, never enlarges and never reaches zero', () => {
    expect(fitWithin(4000, 3000, 2048)).toEqual({ width: 2048, height: 1536 })
    expect(fitWithin(3000, 4000, 480)).toEqual({ width: 360, height: 480 })
    expect(fitWithin(300, 200, 480)).toEqual({ width: 300, height: 200 })
    expect(fitWithin(5000, 1, 480)).toEqual({ width: 480, height: 1 })
  })
})
