/** The group's sack, in the stroke of the icons beside it. */
export function SackIcon({
  size = 24,
  ...rest
}: {
  size?: number
  className?: string
  'aria-hidden'?: 'true'
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      {...rest}
    >
      <path d="M9 7.5c-3.5 2.5-5.5 5.7-5.5 9 0 3.5 2.5 5 8.5 5s8.5-1.5 8.5-5c0-3.3-2-6.5-5.5-9" />
      <path d="M8.5 7.5h7" />
      <path d="M9 7.5 7.5 3c1.5.9 3 .9 4.5 0 1.5.9 3 .9 4.5 0L15 7.5" />
    </svg>
  )
}
