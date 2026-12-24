import type { Page } from '@playwright/test'

/** What such a photo holds besides the picture. */
export const photoTraces = ['Exif', 'EXIF', 'RyttaPhone', 'GPS', 'II*\0']

/** A JPEG as a phone writes it: 64 × 48, with its GPS position and the model in EXIF. */
export async function photoWithPlace(page: Page) {
  const plain = Buffer.from(
    await page.evaluate(() => {
      const canvas = document.createElement('canvas')
      canvas.width = 640
      canvas.height = 480
      const context = canvas.getContext('2d')!
      context.fillStyle = '#6a7f52'
      context.fillRect(0, 0, 640, 480)
      context.fillStyle = '#e2b04a'
      context.fillRect(180, 120, 200, 200)
      return canvas.toDataURL('image/jpeg', 0.9).split(',')[1]!
    }),
    'base64',
  )
  // TIFF, little endian: IFD0 with Make and the GPS pointer; the GPS IFD with N, W and both angles.
  const tiff = Buffer.alloc(160)
  tiff.write('II', 0, 'latin1')
  tiff.writeUInt16LE(42, 2)
  tiff.writeUInt32LE(8, 4)
  const entry = (at: number, tag: number, type: number, count: number, value: number | string) => {
    tiff.writeUInt16LE(tag, at)
    tiff.writeUInt16LE(type, at + 2)
    tiff.writeUInt32LE(count, at + 4)
    if (typeof value === 'string') tiff.write(value, at + 8, 'latin1')
    else tiff.writeUInt32LE(value, at + 8)
  }
  tiff.writeUInt16LE(2, 8)
  entry(10, 0x010f, 2, 10, 98)
  entry(22, 0x8825, 4, 1, 38)
  tiff.writeUInt16LE(4, 38)
  entry(40, 1, 2, 2, 'N\0')
  entry(52, 2, 5, 3, 108)
  entry(64, 3, 2, 2, 'W\0')
  entry(76, 4, 5, 3, 132)
  tiff.write('RyttaPhone', 98, 'latin1')
  for (const [at, parts] of [
    [108, [43, 1, 21, 1, 4242, 100]],
    [132, [8, 1, 24, 1, 2424, 100]],
  ] as const)
    parts.forEach((part, step) => tiff.writeUInt32LE(part, at + step * 4))
  const body = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff])
  const head = Buffer.from([0xff, 0xe1, 0, 0])
  head.writeUInt16BE(body.length + 2, 2)
  return Buffer.concat([plain.subarray(0, 2), head, body, plain.subarray(2)])
}
