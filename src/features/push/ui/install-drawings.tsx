import type { ReactNode } from 'react'

/** The three steps, drawn with the theme's own colours (push.css). Nobody's logo but Rytta's. */
function Drawing({ children }: { children: ReactNode }) {
  return (
    <svg className="install-drawing" viewBox="0 0 132 84" aria-hidden="true">
      <rect className="d-ground" width="132" height="84" />
      {children}
    </svg>
  )
}

/** A line of text, or a tile, that is not read. */
function Bone({
  x,
  y,
  w,
  h = 5,
  r = h / 2,
}: {
  x: number
  y: number
  w: number
  h?: number
  r?: number
}) {
  return <rect className="d-bone" x={x} y={y} width={w} height={h} rx={r} />
}

const share = (
  <>
    <path d="M8 9.500H6A1.500 1.500 0 0 0 4.500 11v9A1.500 1.500 0 0 0 6 21.500h12a1.500 1.500 0 0 0 1.500-1.500v-9A1.500 1.500 0 0 0 18 9.500h-2" />
    <path d="M12 15V2.500M8 6.300l4-3.800 4 3.800" />
  </>
)

/** The same on an iPad, whose browser has its bar at the top. */
export function DrawnShareOnTop() {
  return (
    <Drawing>
      <path className="d-paper" d="M0 0h132v34H0z" />
      <path className="d-rule" d="M0 34h132" />
      <rect className="d-ground" x="26" y="8" width="58" height="18" rx="9" />
      <Bone x={39} y={15} w={32} h={4} />
      <Bone x={9} y={14} w={9} h={6} />
      <circle className="d-mark" cx="107" cy="17" r="14" />
      <g className="d-ink" transform="translate(98.6 8.4) scale(.7)">
        {share}
      </g>
      <Bone x={14} y={45} w={60} h={7} />
      <Bone x={14} y={60} w={104} />
      <Bone x={14} y={70} w={86} />
    </Drawing>
  )
}

/** The browser's bar, with Share marked at its end. */
export function DrawnShare() {
  return (
    <Drawing>
      <Bone x={14} y={12} w={60} h={7} />
      <Bone x={14} y={27} w={104} />
      <Bone x={14} y={37} w={86} />
      <path className="d-paper" d="M0 50h132v34H0z" />
      <path className="d-rule" d="M0 50h132" />
      <rect className="d-ground" x="10" y="58" width="74" height="18" rx="9" />
      <Bone x={27} y={65} w={40} h={4} />
      <circle className="d-mark" cx="107" cy="67" r="14" />
      <g className="d-ink" transform="translate(98.6 58.4) scale(.7)">
        {share}
      </g>
    </Drawing>
  )
}

/** The menu it opens, with the one line to choose. */
export function DrawnAdd() {
  return (
    <Drawing>
      <rect className="d-paper" x="7" y="7" width="118" height="90" rx="9" />
      <Bone x={17} y={17} w={56} />
      <Bone x={103} y={13} w={13} h={13} r={3.5} />
      <path className="d-mark" d="M7 32h118v24H7z" />
      <path className="d-ink is-text" d="M19.500 44h66" />
      <g className="d-ink is-fine">
        <rect x="101.500" y="36" width="16" height="16" rx="4.500" />
        <path d="M109.500 40v8M105.500 44h8" />
      </g>
      <Bone x={17} y={67} w={48} />
      <Bone x={103} y={63} w={13} h={13} r={3.5} />
    </Drawing>
  )
}

const tiles = [0, 1, 2, 3, 4, 6, 7]
/** The home screen, with Rytta among the others. */
export function DrawnOpen() {
  return (
    <Drawing>
      {tiles.map((at) => (
        <Bone key={at} x={15 + (at % 4) * 28} y={at < 4 ? 10 : 43} w={18} h={18} r={5} />
      ))}
      <rect className="d-mark" x="39" y="39" width="26" height="26" rx="7" />
      <g className="d-ink is-fine">
        <circle cx="52" cy="52" r="8" />
        <path d="m55.500 48.500-2 5-5 2 2-5z" />
      </g>
      <text className="d-name" x="52" y="77" textAnchor="middle">
        Rytta
      </text>
    </Drawing>
  )
}
