/** The wax of a letter, with Rytta's compass pressed in it. */
export function Seal() {
  return (
    <svg className="paper-seal" viewBox="0 0 100 100" aria-hidden="true" focusable="false">
      <path
        fill="#8f2217"
        d="M50 4c10-3 17 5 25 8 9 3 16 9 17 18 1 7 6 13 4 22-2 8-3 16-10 22-6 6-9 14-18 17-8 3-15 7-24 4-9-2-18-2-24-9-5-6-13-10-14-19-1-8-6-15-3-24 3-8 3-17 11-22 7-5 12-14 21-16 5-1 10 0 15-1z"
      />
      <path
        fill="#5d130d"
        opacity=".8"
        d="M50 4c10-3 17 5 25 8 9 3 16 9 17 18 1 7 6 13 4 22-2 8-3 16-10 22-6 6-9 14-18 17-8 3-15 7-24 4 26-6 40-26 38-48C80 26 66 12 35 5c5-1 10 0 15-1z"
      />
      <circle cx="49" cy="50" r="31" fill="#741810" />
      <circle cx="49" cy="50" r="31" fill="none" stroke="#d96f57" strokeWidth="1.5" opacity=".7" />
      <path
        d="M16 38c4-13 12-20 23-24"
        fill="none"
        stroke="#f0a18b"
        strokeWidth="3.4"
        strokeLinecap="round"
        opacity=".6"
      />
      {/* Pressed: the hollow in shadow, and its lit edge a little up and to the left. */}
      <Compass stroke="#3a0906" strokeWidth={3} />
      <g transform="translate(-.9 -1)">
        <Compass stroke="#ec9a85" strokeWidth={1.4} />
      </g>
    </svg>
  )
}

const Compass = ({ stroke, strokeWidth }: { stroke: string; strokeWidth: number }) => (
  <g fill="none" stroke={stroke} strokeWidth={strokeWidth} strokeLinejoin="round">
    <path d="M49 25l5 20 20 5-20 5-5 20-5-20-20-5 20-5z" />
    <path d="M36 37l6 3M62 37l-6 3M36 63l6-3M62 63l-6-3" strokeLinecap="round" />
    <circle cx="49" cy="50" r="3.4" />
  </g>
)
