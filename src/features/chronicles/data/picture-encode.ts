import {
  afterPaint,
  canvasToUpload,
  drawSmooth,
  encodeWithin,
  hasTransparency,
} from '@/shared/lib/image-encode'
import { fitWithin, pictureLimits } from '../domain/album'
import type { EncodedPicture } from './album-repository'

/**
 * RYT-009 (Á6): a photo or drawing as the album keeps it: the long side at most 2560 px within
 * 4 MB, and a 480 px thumbnail. Drawing through a canvas drops EXIF, so no location leaves the
 * device; the browser applies the camera's orientation first.
 */
export async function encodePicture(file: File): Promise<EncodedPicture> {
  if (!file.type.startsWith('image/')) throw new Error('invalid')
  await afterPaint()
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => {
    throw new Error('invalid')
  })
  try {
    const alpha = file.type === 'image/png' && hasTransparency(bitmap)
    const draw = (max: number) => (scale: number) => {
      const size = fitWithin(bitmap.width, bitmap.height, max * scale)
      const canvas = document.createElement('canvas')
      canvas.width = size.width
      canvas.height = size.height
      const context = canvas.getContext('2d')
      if (!context) throw new Error('invalid')
      drawSmooth(context, bitmap, 0, 0, bitmap.width, bitmap.height, 0, 0, size.width, size.height)
      return canvas
    }
    const encode = (canvas: HTMLCanvasElement, quality: number) =>
      canvasToUpload(canvas, quality, alpha)
    const fullDraw = draw(pictureLimits.side)
    let width = 0
    let height = 0
    const full = await encodeWithin(
      (scale) => {
        const canvas = fullDraw(scale)
        width = canvas.width
        height = canvas.height
        return canvas
      },
      encode,
      pictureLimits.bytes,
    )
    const thumb = await encodeWithin(draw(pictureLimits.thumb), encode, pictureLimits.thumbBytes)
    // Both files share one extension in their paths: the thumbnail follows the full picture's type.
    if (thumb.type !== full.type) throw new Error('invalid')
    return { full, thumb, width, height }
  } finally {
    bitmap.close()
  }
}
