import { useEffect, useRef, useState } from 'react'
import {
  canvasToUpload,
  drawSmooth,
  encodeWithin,
  hasTransparency,
  uploadSide,
} from '@/shared/lib/image-encode'

/** Decode and re-encode: never upload arbitrary bytes or crop an item illustration. */
export async function toItemImage(file: Blob) {
  if (
    !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) ||
    file.size > 20 * 1024 * 1024
  )
    throw new Error('invalid')
  const bitmap = await createImageBitmap(file)
  try {
    const fit = Math.min(1, uploadSide / Math.max(bitmap.width, bitmap.height))
    // See-through item art stays PNG where WebP cannot be encoded; opaque art goes JPEG (RYT-099).
    const alpha = file.type !== 'image/jpeg' && hasTransparency(bitmap)
    return await encodeWithin(
      (scale) => {
        const canvas = document.createElement('canvas')
        canvas.width = Math.max(1, Math.round(bitmap.width * fit * scale))
        canvas.height = Math.max(1, Math.round(bitmap.height * fit * scale))
        drawSmooth(
          canvas.getContext('2d')!,
          bitmap,
          0,
          0,
          bitmap.width,
          bitmap.height,
          0,
          0,
          canvas.width,
          canvas.height,
        )
        return canvas
      },
      (canvas, quality) => canvasToUpload(canvas, quality, alpha),
    )
  } finally {
    bitmap.close()
  }
}

/**
 * A picture chosen in a form: `undefined` keeps the stored one, `null` removes it, a Blob replaces
 * it. Converts the file and keeps a preview URL.
 */
export function useItemImage(onInvalid: () => void) {
  const [image, setImage] = useState<Blob | null | undefined>(undefined)
  const [preview, setPreview] = useState<string | null>(null)
  const [converting, setConverting] = useState(false)
  const generation = useRef(0)
  useEffect(
    () => () => {
      if (preview) URL.revokeObjectURL(preview)
    },
    [preview],
  )
  const pick = async (next: File | null) => {
    const token = ++generation.current
    if (!next) {
      setImage(undefined)
      setPreview(null)
      return
    }
    setConverting(true)
    try {
      const converted = await toItemImage(next)
      if (token === generation.current) {
        setImage(converted)
        setPreview(URL.createObjectURL(converted))
      }
    } catch {
      setImage(undefined)
      setPreview(null)
      onInvalid()
    } finally {
      if (token === generation.current) setConverting(false)
    }
  }
  const remove = () => {
    generation.current++
    setImage(null)
    setPreview(null)
  }
  return { image, preview, converting, pick, remove }
}
