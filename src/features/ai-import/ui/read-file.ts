import { drawSmooth } from '@/shared/lib/image-encode'

export type SourceFile = { name: string; mediaType: string; data: string }

/** A PDF sent to the importer is at most 6 MB; a photo is resized before it leaves the device. */
export const pdfBytes = 6 * 1024 * 1024
const photoSide = 1568

const base64 = (bytes: ArrayBuffer) => {
  let binary = ''
  const view = new Uint8Array(bytes)
  for (let i = 0; i < view.length; i += 0x8000)
    binary += String.fromCharCode(...view.subarray(i, i + 0x8000))
  return btoa(binary)
}

/**
 * RYT-191: the attachment as the importer takes it. A photo is redrawn at most 1568 px on its
 * longest side as JPEG (what the model reads anyway, and a fraction of a phone photo's size).
 */
export async function readFile(file: File, kind: 'photo' | 'pdf'): Promise<SourceFile> {
  if (kind === 'pdf') {
    if (file.type !== 'application/pdf') throw new Error('unreadable')
    if (file.size > pdfBytes) throw new Error('too_large')
    return { name: file.name, mediaType: 'application/pdf', data: base64(await file.arrayBuffer()) }
  }
  const image = await createImageBitmap(file)
  const scale = Math.min(1, photoSide / Math.max(image.width, image.height))
  const width = Math.max(1, Math.round(image.width * scale))
  const height = Math.max(1, Math.round(image.height * scale))
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) throw new Error('unreadable')
  drawSmooth(context, image, 0, 0, image.width, image.height, 0, 0, width, height)
  image.close()
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/jpeg', 0.85),
  )
  if (!blob) throw new Error('unreadable')
  return { name: file.name, mediaType: 'image/jpeg', data: base64(await blob.arrayBuffer()) }
}
