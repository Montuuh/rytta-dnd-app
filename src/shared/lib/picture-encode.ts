import {
  afterPaint,
  canvasToUpload,
  drawSmooth,
  encodeWithin,
  hasTransparency,
} from './image-encode'

/** Long sides in pixels and sizes in bytes, of the picture and of its thumbnail. */
export type PictureLimits = { side: number; bytes: number; thumb: number; thumbBytes: number }
export type EncodedPicture = { full: Blob; thumb: Blob; width: number; height: number }

/** The side lengths a picture is stored at: its long side at most `max`, never enlarged. */
export function fitWithin(width: number, height: number, max: number) {
  const scale = Math.min(1, max / Math.max(width, height))
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  }
}

/**
 * A photo or drawing within `limits`, with its thumbnail. Drawing through a canvas drops EXIF, so
 * no location leaves the device; the browser applies the camera's orientation first.
 */
export async function encodePicture(file: File, limits: PictureLimits): Promise<EncodedPicture> {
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
    const fullDraw = draw(limits.side)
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
      limits.bytes,
    )
    const thumb = await encodeWithin(draw(limits.thumb), encode, limits.thumbBytes)
    // Both files share one extension in their paths: the thumbnail follows the full picture's type.
    if (thumb.type !== full.type) throw new Error('invalid')
    return { full, thumb, width, height }
  } finally {
    bitmap.close()
  }
}
