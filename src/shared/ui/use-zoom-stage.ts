import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { useElementSize } from '@mantine/hooks'
import {
  containedSize,
  isDoubleTap,
  minZoom,
  panBy,
  pinch,
  toggleZoom,
  wholePicture,
  type Point,
  type Size,
  type Tap,
  type Zoom,
} from './image-zoom'

type Gesture =
  | { pinch: true; start: Zoom; from: readonly [Point, Point] }
  | { pinch: false; start: Zoom; from: Point; moved: boolean }

export type ZoomStageOptions = {
  /** The layer that holds the stage is open. */
  opened: boolean
  /** Rises each time that layer opens or closes: each opening starts on the whole picture. */
  round: number
  src: string | null | undefined
  /** The address is on its way (a signed URL). */
  loading?: boolean
  /** There is nothing to show (the address could not be read). */
  unavailable?: boolean
  /** The picture's own size, used until it loads. */
  width?: number
  height?: number
}

/**
 * The zoom of a picture on a stage (`ZoomStage` draws it): a double tap or double click zooms 2× at
 * that point and back, a drag pans while zoomed, two fingers pinch between 1× and 4×. `toggle` is
 * for the bar's zoom key, to show only while `showing`.
 */
export function useZoomStage({
  opened,
  round,
  src,
  loading = false,
  unavailable = false,
  width,
  height,
}: ZoomStageOptions) {
  const [broken, setBroken] = useState<string | null>(null)
  const [moving, setMoving] = useState(false)
  const [natural, setNatural] = useState<Size>({ width: width ?? 0, height: height ?? 0 })
  const stage = useRef<HTMLDivElement | null>(null)
  const size = useElementSize()
  const pointers = useRef(new Map<number, Point>())
  const gesture = useRef<Gesture | null>(null)
  const lastTap = useRef<Tap | null>(null)

  // Each opening, address and stage size starts on the whole picture: closing resets the zoom
  // and a rotated screen shows everything again.
  const view = `${round}|${src}|${size.width}|${size.height}`
  const [zoomState, setZoomState] = useState({ view, zoom: wholePicture })
  const zoom = zoomState.view === view ? zoomState.zoom : wholePicture
  // Gestures read the zoom they last set, which can be ahead of the last render.
  const latest = useRef<{ view: string; zoom: Zoom } | null>(null)
  const setZoom = (next: Zoom) => {
    latest.current = { view, zoom: next }
    setZoomState({ view, zoom: next })
  }
  const live = () => (latest.current?.view === view ? latest.current.zoom : wholePicture)

  useEffect(() => {
    if (!opened) return
    pointers.current.clear()
    gesture.current = null
    lastTap.current = null
  }, [opened])

  const showing = Boolean(src) && !loading && !unavailable && broken !== src
  const zoomed = zoom.scale > minZoom

  const geometry = () => {
    const rect = stage.current?.getBoundingClientRect()
    const room = { width: rect?.width ?? 0, height: rect?.height ?? 0 }
    return { stage: room, picture: containedSize(natural, room), rect }
  }
  const local = (event: PointerEvent, rect: DOMRect | undefined): Point => ({
    x: event.clientX - (rect ? rect.left + rect.width / 2 : 0),
    y: event.clientY - (rect ? rect.top + rect.height / 2 : 0),
  })
  const begin = (moved: boolean) => {
    const [first, second] = [...pointers.current.values()]
    gesture.current = second
      ? { pinch: true, start: live(), from: [first!, second] }
      : first
        ? { pinch: false, start: live(), from: first, moved }
        : null
  }

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (!showing || (event.pointerType === 'mouse' && event.button !== 0)) return
    try {
      // A drag keeps panning when the finger leaves the stage.
      event.currentTarget.setPointerCapture(event.pointerId)
    } catch {
      // A pointer the browser no longer tracks cannot be captured; the gesture still works.
    }
    pointers.current.set(event.pointerId, local(event, geometry().rect))
    begin(pointers.current.size > 1)
  }
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!pointers.current.has(event.pointerId)) return
    const { stage: room, picture, rect } = geometry()
    pointers.current.set(event.pointerId, local(event, rect))
    const active = gesture.current
    if (!active) return
    const [first, second] = [...pointers.current.values()]
    if (!first) return
    if (active.pinch) {
      if (!second) return
      setMoving(true)
      setZoom(pinch(active.start, active.from, [first, second], picture, room))
      return
    }
    const delta = { x: first.x - active.from.x, y: first.y - active.from.y }
    if (!active.moved && Math.hypot(delta.x, delta.y) < 6) return
    active.moved = true
    if (active.start.scale <= minZoom) return
    setMoving(true)
    setZoom(panBy(active.start, delta, picture, room))
  }
  const onPointerEnd = (event: PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const point = pointers.current.get(event.pointerId)
    if (!point) return
    pointers.current.delete(event.pointerId)
    const active = gesture.current
    if (pointers.current.size > 0) {
      // A pinch that loses a finger goes on as a drag with the one that stays.
      begin(true)
      return
    }
    gesture.current = null
    setMoving(false)
    if (cancelled || !active || active.pinch || active.moved) {
      lastTap.current = null
      return
    }
    const tap = { ...point, time: event.timeStamp }
    if (!isDoubleTap(lastTap.current, tap)) {
      lastTap.current = tap
      return
    }
    lastTap.current = null
    const { stage: room, picture } = geometry()
    setZoom(toggleZoom(live(), point, picture, room))
  }

  return {
    src,
    loading,
    opened,
    zoom,
    zoomed,
    moving,
    natural,
    /** The picture is on the stage, so there is something to zoom. */
    showing,
    toggle: () => {
      const { stage: room, picture } = geometry()
      setZoom(toggleZoom(live(), { x: 0, y: 0 }, picture, room))
    },
    loaded: setNatural,
    failed: setBroken,
    stageProps: {
      ref: (node: HTMLDivElement | null) => {
        stage.current = node
        size.ref(node)
      },
      onPointerDown,
      onPointerMove,
      onPointerUp: (event: PointerEvent<HTMLDivElement>) => onPointerEnd(event, false),
      onPointerCancel: (event: PointerEvent<HTMLDivElement>) => onPointerEnd(event, true),
    },
  }
}
export type ZoomStageState = ReturnType<typeof useZoomStage>
