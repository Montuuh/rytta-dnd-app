import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from 'react'
import { Button, Group, SegmentedControl, Slider, Stack, Text } from '@mantine/core'
import { Modal } from '@/shared/ui/overlays'
import { ImagePlus } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { usePortraitErrorText } from './portrait-error'
import { usePhone } from '@/shared/ui/use-viewport'
import {
  afterPaint,
  canvasToUpload,
  drawSmooth,
  encodeWithin,
  uploadSide,
} from '@/shared/lib/image-encode'
import './portrait-editor.css'

/** The on-screen working square; the saved portrait is drawn again at uploadSide (RYT-099). */
const out = 512
const maxZoom = 4
/** The picture is re-encoded to well under 1 MB, but a file this big cannot be read on a phone. */
const maxSourceBytes = 20 * 1024 * 1024
const readableTypes = ['image/jpeg', 'image/png', 'image/webp']
type Mode = 'crop' | 'fit'
type View = { zoom: number; cx: number; cy: number }

/** The square of the image shown at a zoom (1 = the image covers the square exactly). */
function cropRect(width: number, height: number, view: View) {
  const scale = (out / Math.min(width, height)) * view.zoom
  const side = out / scale
  const half = side / 2
  const cx = Math.min(Math.max(view.cx, half), width - half)
  const cy = Math.min(Math.max(view.cy, half), height - half)
  return { sx: cx - half, sy: cy - half, side, cx, cy, scale }
}
/** The whole image inside a square of `size`, centred, with black bars on the short sides. */
function fitRect(width: number, height: number, size: number) {
  const scale = size / Math.max(width, height)
  const w = width * scale
  const h = height * scale
  return { dx: (size - w) / 2, dy: (size - h) / 2, w, h }
}

/** Paints the square at `size`. The saved portrait halves large photos in steps (`final`); the
 * live preview draws in one high-quality pass so dragging stays smooth. */
function paint(
  canvas: HTMLCanvasElement,
  bitmap: ImageBitmap,
  mode: Mode,
  view: View,
  size = out,
  final = false,
) {
  const context = canvas.getContext('2d')
  if (!context) return
  context.fillStyle = '#000'
  context.fillRect(0, 0, size, size)
  context.imageSmoothingEnabled = true
  context.imageSmoothingQuality = 'high'
  const where = placement(bitmap, mode, view, size)
  if (final) drawSmooth(context, bitmap, ...where)
  else context.drawImage(bitmap, ...where)
}

type Placement = [number, number, number, number, number, number, number, number]

/** Source rectangle in the photo, then destination rectangle in a square of `size`. */
function placement(bitmap: ImageBitmap, mode: Mode, view: View, size: number): Placement {
  if (mode === 'fit') {
    const { dx, dy, w, h } = fitRect(bitmap.width, bitmap.height, size)
    return [0, 0, bitmap.width, bitmap.height, dx, dy, w, h]
  }
  const { sx, sy, side } = cropRect(bitmap.width, bitmap.height, view)
  return [sx, sy, side, side, 0, 0, size, size]
}

/** A portrait: the square editor with the campaign's storage messages. */
export function PortraitEditor(
  props: Omit<Parameters<typeof SquareImageEditor>[0], 'describeError'>,
) {
  const describeError = usePortraitErrorText()
  return <SquareImageEditor {...props} describeError={describeError} />
}

/** Always opened after choosing an image (P9): crop a square or keep it whole with bars. */
export function SquareImageEditor({
  file,
  name,
  onCancel,
  onSave,
  onReplace,
  pending,
  error,
  title,
  saveLabel,
  describeError,
  shape = 'round',
}: {
  error: Error | null
  file: File
  name: string
  onCancel: () => void
  onSave: (image: Blob) => void
  /** J3-14: a refused picture is replaced from the same dialog instead of a dead end. */
  onReplace: (file: File) => void
  pending: boolean
  /** RYT-172: the same square editor for other pictures (a library entry). */
  title?: string
  saveLabel?: string
  /** What a failed save says. */
  describeError: (error: Error | null) => string
  /** RYT-172: a library picture shows square, not as a round portrait. */
  shape?: 'round' | 'square'
}) {
  const { t } = useTranslation()
  const errorText = describeError
  const picker = useRef<HTMLInputElement>(null)
  const refusal = !readableTypes.includes(file.type)
    ? 'wrongType'
    : file.size > maxSourceBytes
      ? 'tooLarge'
      : null
  const phone = usePhone()
  const canvas = useRef<HTMLCanvasElement>(null)
  const previews = useRef<(HTMLCanvasElement | null)[]>([])
  // Both belong to one file: choosing another image starts again without an effect resetting them.
  const [loaded, setLoaded] = useState<{ file: File; image: ImageBitmap } | null>(null)
  const [unreadableFile, setUnreadableFile] = useState<File | null>(null)
  const bitmap = loaded?.file === file ? loaded.image : null
  const unreadable = unreadableFile === file
  const [mode, setMode] = useState<Mode>('crop')
  const [view, setView] = useState<View>({ zoom: 1, cx: 0, cy: 0 })
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const pinch = useRef<{ distance: number; zoom: number } | null>(null)

  useEffect(() => {
    if (refusal) return
    let alive = true
    let loaded: ImageBitmap | null = null
    createImageBitmap(file)
      .then((image) => {
        loaded = image
        if (!alive) return image.close()
        setLoaded({ file, image })
        setView({ zoom: 1, cx: image.width / 2, cy: image.height / 2 })
      })
      .catch(() => alive && setUnreadableFile(file))
    return () => {
      alive = false
      loaded?.close()
    }
  }, [file, refusal])

  useEffect(() => {
    if (!bitmap || !canvas.current) return
    const frame = requestAnimationFrame(() => {
      if (!canvas.current) return
      paint(canvas.current, bitmap, mode, view)
      for (const preview of previews.current) {
        const context = preview?.getContext('2d')
        if (!preview || !context) continue
        context.clearRect(0, 0, preview.width, preview.height)
        context.drawImage(canvas.current, 0, 0, preview.width, preview.height)
      }
    })
    return () => cancelAnimationFrame(frame)
  }, [bitmap, mode, view])

  /** Moves the view by screen pixels of the on-screen square. */
  const pan = useCallback(
    (dx: number, dy: number) => {
      if (!bitmap || !canvas.current) return
      const shown = canvas.current.getBoundingClientRect().width || out
      setView((current) => {
        const rect = cropRect(bitmap.width, bitmap.height, current)
        const factor = out / shown / rect.scale
        const next = cropRect(bitmap.width, bitmap.height, {
          ...current,
          cx: rect.cx - dx * factor,
          cy: rect.cy - dy * factor,
        })
        return { ...current, cx: next.cx, cy: next.cy }
      })
    },
    [bitmap],
  )
  const zoomTo = (zoom: number) =>
    setView((current) => ({ ...current, zoom: Math.min(maxZoom, Math.max(1, zoom)) }))

  const onPointerDown = (event: PointerEvent<HTMLCanvasElement>) => {
    if (mode !== 'crop') return
    event.currentTarget.setPointerCapture(event.pointerId)
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()]
      pinch.current = { distance: Math.hypot(a!.x - b!.x, a!.y - b!.y), zoom: view.zoom }
    }
  }
  const onPointerMove = (event: PointerEvent<HTMLCanvasElement>) => {
    const last = pointers.current.get(event.pointerId)
    if (!last) return
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
    if (pointers.current.size === 2 && pinch.current) {
      const [a, b] = [...pointers.current.values()]
      const distance = Math.hypot(a!.x - b!.x, a!.y - b!.y)
      zoomTo((pinch.current.zoom * distance) / Math.max(1, pinch.current.distance))
      return
    }
    pan(event.clientX - last.x, event.clientY - last.y)
  }
  const onPointerUp = (event: PointerEvent<HTMLCanvasElement>) => {
    pointers.current.delete(event.pointerId)
    if (pointers.current.size < 2) pinch.current = null
  }
  const onKeyDown = (event: KeyboardEvent<HTMLCanvasElement>) => {
    if (mode !== 'crop') return
    const step = event.shiftKey ? 40 : 10
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [step, 0],
      ArrowRight: [-step, 0],
      ArrowUp: [0, step],
      ArrowDown: [0, -step],
    }
    if (moves[event.key]) {
      event.preventDefault()
      pan(...moves[event.key]!)
    } else if (event.key === '+' || event.key === '=') {
      event.preventDefault()
      zoomTo(view.zoom + 0.1)
    } else if (event.key === '-') {
      event.preventDefault()
      zoomTo(view.zoom - 0.1)
    }
  }
  useEffect(() => {
    const element = canvas.current
    if (!element) return
    // A non-passive wheel listener so the page does not scroll while zooming.
    const onWheel = (event: WheelEvent) => {
      if (mode !== 'crop') return
      event.preventDefault()
      setView((current) => ({
        ...current,
        zoom: Math.min(maxZoom, Math.max(1, current.zoom * (event.deltaY < 0 ? 1.08 : 1 / 1.08))),
      }))
    }
    element.addEventListener('wheel', onWheel, { passive: false })
    return () => element.removeEventListener('wheel', onWheel)
  }, [mode, bitmap])

  // Encoding the 1024px square takes a moment on phones: Save shows it, and a cancel meanwhile
  // (Cancel, Escape, closing) drops the result instead of uploading it.
  const [encoding, setEncoding] = useState(false)
  // A second tap can land before the loader renders: the ref, not the state, keeps it to one save.
  const busy = useRef(false)
  const live = useRef(true)
  useEffect(() => {
    live.current = true
    return () => {
      live.current = false
    }
  }, [])
  const cancel = () => {
    live.current = false
    onCancel()
  }
  const save = async () => {
    if (!bitmap || busy.current) return
    busy.current = true
    setEncoding(true)
    // Save shows its loader first: the drawing below blocks the page for a moment on phones.
    await afterPaint()
    if (!live.current) return
    try {
      const image = await encodeWithin((scale) => {
        const target = document.createElement('canvas')
        target.width = target.height = Math.round(uploadSide * scale)
        paint(target, bitmap, mode, view, target.width, true)
        return target
      }, canvasToUpload)
      if (live.current) onSave(image)
    } catch {
      if (live.current) setUnreadableFile(file)
    } finally {
      busy.current = false
      if (live.current) setEncoding(false)
    }
  }
  return (
    <Modal
      opened
      onClose={cancel}
      fullScreen={phone}
      size="lg"
      title={
        <span className="block-sheet-title user-copy">
          {title ?? t('portrait.editorTitle', { name })}
        </span>
      }
      closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
    >
      {unreadable || refusal ? (
        <Stack>
          <Text role="alert">
            {refusal === 'wrongType'
              ? t('inventory.portrait.wrongType')
              : refusal === 'tooLarge'
                ? t('inventory.portrait.tooLarge', { max: maxSourceBytes / 1024 / 1024 })
                : t('portrait.unreadable')}
          </Text>
          <input
            ref={picker}
            type="file"
            accept="image/webp,image/png,image/jpeg"
            className="visually-hidden"
            tabIndex={-1}
            aria-hidden="true"
            onChange={(event) => {
              const chosen = event.currentTarget.files?.[0]
              event.currentTarget.value = ''
              if (chosen) onReplace(chosen)
            }}
          />
          <Group justify="flex-end">
            <Button variant="subtle" onClick={cancel}>
              {t('panel.close')}
            </Button>
            <Button
              data-autofocus
              leftSection={<ImagePlus size={18} aria-hidden="true" />}
              onClick={() => picker.current?.click()}
            >
              {t('inventory.portrait.chooseOther')}
            </Button>
          </Group>
        </Stack>
      ) : (
        <Stack gap="md">
          <SegmentedControl
            fullWidth
            aria-label={t('portrait.mode')}
            value={mode}
            onChange={(value) => setMode(value as Mode)}
            data={[
              { value: 'crop', label: t('portrait.crop') },
              { value: 'fit', label: t('portrait.fit') },
            ]}
            className="portrait-mode"
          />
          <Text size="sm" c="dimmed" id="portrait-help">
            {t(mode === 'crop' ? 'portrait.cropHint' : 'portrait.fitHint')}
          </Text>
          <div className="portrait-stage" data-mode={mode} data-shape={shape}>
            <canvas
              ref={canvas}
              width={out}
              height={out}
              className="portrait-canvas"
              tabIndex={mode === 'crop' ? 0 : -1}
              role="img"
              aria-label={t(shape === 'square' ? 'portrait.areaSquare' : 'portrait.area')}
              aria-describedby="portrait-help"
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerUp}
              onKeyDown={onKeyDown}
            />
            <span className="portrait-ring" aria-hidden="true" />
          </div>
          {mode === 'crop' && (
            <div className="portrait-zoom">
              <Text size="sm" fw={500} id="portrait-zoom" mb="sm">
                {t('portrait.zoom')}
              </Text>
              <Slider
                min={1}
                max={maxZoom}
                step={0.05}
                value={view.zoom}
                onChange={zoomTo}
                label={(value) => `${value.toFixed(1)}×`}
                thumbProps={{ 'aria-labelledby': 'portrait-zoom' }}
                thumbSize={28}
              />
            </div>
          )}
          <div>
            <Text size="sm" c="dimmed" mb={6}>
              {t('portrait.preview')}
            </Text>
            <Group gap="md" align="flex-end" aria-hidden="true" data-shape={shape}>
              {[72, 48, 32].map((size, index) => (
                <canvas
                  key={size}
                  ref={(element) => {
                    previews.current[index] = element
                  }}
                  width={size * 2}
                  height={size * 2}
                  className="portrait-preview"
                  style={{ width: size, height: size }}
                />
              ))}
            </Group>
          </div>
          {error && (
            <Text size="sm" role="alert" c="red">
              {errorText(error)}
            </Text>
          )}
          <Group justify="flex-end">
            <Button variant="subtle" onClick={cancel}>
              {t('action.cancel')}
            </Button>
            <Button onClick={() => void save()} loading={pending || encoding} disabled={!bitmap}>
              {saveLabel ?? t('portrait.save')}
            </Button>
          </Group>
        </Stack>
      )}
    </Modal>
  )
}
