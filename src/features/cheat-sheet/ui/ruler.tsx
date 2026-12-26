import { useRef, type CSSProperties, type PointerEvent, type ReactNode } from 'react'
import { Slider } from '@mantine/core'
import { Check, ChevronLeft, ChevronRight } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { difficulties } from '../content'
import {
  highest,
  lowest,
  markAt,
  onRuler,
  placeFaces,
  valueAt,
  type FacePlaces,
  type RulerBox,
} from '../domain/place-faces'
import { useWording } from './use-wording'

/** With less, the names of the difficulties take two lines by turns. */
const isTight = ({ width, letter }: RulerBox) => width < Math.max(310, 19.5 * letter)
const px = (value: number) => `${value}px`
const left = (x: number): CSSProperties => ({ left: px(x) })
const steps = Array.from({ length: highest - lowest + 1 }, (_, at) => lowest + at)

/** The brass: its divisions and the six typical difficulties by their names. */
export function Stock({ box }: { box: RulerBox | null }) {
  const { t } = useTranslation()
  const { write } = useWording()
  return (
    <div className="chs-stock" data-tight={(box && isTight(box)) || undefined}>
      {box && (
        <svg width={box.width} height="18" aria-hidden="true">
          {steps.map((value) => (
            <path
              key={value}
              d={`M${markAt(value, box).toFixed(1)} 0v${value % 5 === 0 ? 17 : 10}`}
              strokeWidth={value % 5 === 0 ? 2 : 1.25}
            />
          ))}
        </svg>
      )}
      <ul aria-label={t('cheat.difficulties')}>
        {difficulties.steps.map(({ dc, name }) => (
          <li key={dc} style={box ? left(markAt(dc, box)) : undefined}>
            <b>{dc}</b> <span>{write(name)}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** Half of the mark: a hand that lands on it takes it where it is. */
const grip = 22
/** How far a finger goes across before it is moving the mark, and not the leaf. */
const slack = 4
type Hand = { id: number; x: number; y: number; off: number; moves: boolean }

/**
 * The brass with its mark. The slider brings the keyboard and what a screen reader says; the hand is
 * followed here, because the slider takes every touch, and a leaf could not be scrolled from the
 * ruler nor a passing finger leave the difficulty where it was.
 */
export function Mark({
  box,
  value,
  says,
  onChange,
}: {
  box: RulerBox
  value: number
  /** What the difficulty means for the party. */
  says: string
  onChange: (value: number) => void
}) {
  const { t } = useTranslation()
  const bar = useRef<HTMLDivElement>(null)
  const hand = useRef<Hand | null>(null)
  const at = markAt(value, box)
  const across = (event: PointerEvent) => event.clientX - bar.current!.getBoundingClientRect().left
  const move = (event: PointerEvent, { off }: Hand) => onChange(valueAt(across(event) - off, box))
  const letGo = () => {
    hand.current = null
  }
  return (
    <div
      ref={bar}
      className="chs-bar"
      onPointerDown={(event) => {
        if (event.button !== 0 || !event.isPrimary) return
        const off = across(event) - at
        const mouse = event.pointerType === 'mouse'
        hand.current = {
          id: event.pointerId,
          x: event.clientX,
          y: event.clientY,
          off: Math.abs(off) <= grip ? off : 0,
          moves: mouse,
        }
        if (!mouse) return
        // The press would take the focus from the mark.
        event.preventDefault()
        event.currentTarget.setPointerCapture(event.pointerId)
        event.currentTarget
          .querySelector<HTMLElement>('[role="slider"]')
          ?.focus({ preventScroll: true })
        move(event, hand.current)
      }}
      onMouseDown={(event) => event.preventDefault()}
      onPointerMove={(event) => {
        const held = hand.current
        if (held?.id !== event.pointerId) return
        if (!held.moves) {
          const x = Math.abs(event.clientX - held.x)
          if (x < slack || x < Math.abs(event.clientY - held.y)) return
          held.moves = true
          event.currentTarget.setPointerCapture(event.pointerId)
        }
        move(event, held)
      }}
      onPointerUp={(event) => {
        const held = hand.current
        if (held?.id !== event.pointerId) return
        // A tap; a finger that went up or down was after something else.
        if (!held.moves && Math.abs(event.clientY - held.y) < 3 * slack) move(event, held)
        letGo()
      }}
      // The browser took it to scroll the leaf.
      onPointerCancel={letGo}
    >
      <Stock box={box} />
      <Slider
        unstyled
        min={lowest}
        max={highest}
        value={value}
        onChange={onChange}
        label={null}
        thumbLabel={t('cheat.party.dc')}
        thumbValueText={says}
        thumbChildren={
          <span className="chs-grip">
            <ChevronLeft size={17} strokeWidth={2.6} aria-hidden="true" />
            <ChevronRight size={17} strokeWidth={2.6} aria-hidden="true" />
          </span>
        }
        classNames={{ root: 'chs-slider', thumb: 'chs-mark' }}
        styles={{ thumb: left(at) }}
        onKeyDown={(event) => {
          const step = { PageUp: 5, PageDown: -5 }[event.key]
          if (!step) return
          event.preventDefault()
          onChange(onRuler(value + step))
        }}
      />
    </div>
  )
}

export type Face = { id: string; name: string; value: number; picture: (size: number) => ReactNode }

/** Heights of a face, in the letters of the leaf: its name over it and its number under it. */
const nameRow = 1.15
const numberRow = 1.3
/** How far a face goes up when the difficulty is within its reach. */
const lift = 5

/** The party on the ruler, each on their own value. Whoever notices steps up, with a tick. */
export function Faces({ box, faces, dc }: { box: RulerBox; faces: readonly Face[]; dc: number }) {
  const { t } = useTranslation()
  const { size, rows, room, places } = placeFaces(
    faces.map(({ value }) => value),
    box,
  )
  const { letter } = box
  const row = Math.ceil(nameRow * letter + size + numberRow * letter + lift + 2)
  const stem = Math.round(letter * (box.low ? 0.65 : isTight(box) ? 0.85 : 2.5))
  const height = rows * row + stem
  return (
    <div
      className="chs-faces"
      data-close={room < 3.5 * letter || undefined}
      style={{ height: px(height) }}
    >
      <svg width={box.width} height={height} aria-hidden="true">
        {faces.map(({ id, value }, at) => {
          const { x, mark, row: far } = places[at]!
          const [turn, foot] = [rows * row + stem * 0.18, height - stem * 0.26]
          return (
            <path
              key={id}
              data-up={value >= dc || undefined}
              d={`M${x.toFixed(1)} ${(rows - far) * row}V${turn.toFixed(1)}L${mark.toFixed(1)} ${foot.toFixed(1)}V${height}`}
            />
          )
        })}
      </svg>
      <ul aria-label={t('cheat.party.title')}>
        {faces.map(({ id, name, value, picture }, at) => {
          const { x, row: far }: FacePlaces['places'][number] = places[at]!
          return (
            <li
              key={id}
              data-up={value >= dc || undefined}
              style={{
                ...left(x),
                top: px((rows - 1 - far) * row),
                width: px(room),
                height: px(row),
              }}
            >
              <b className="user-copy">{name}</b>{' '}
              <span
                className="chs-face"
                aria-hidden="true"
                style={{ width: px(size), height: px(size) }}
              >
                {picture(size)}
                <Check size={11} strokeWidth={4} />
              </span>
              <strong>{value}</strong>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
