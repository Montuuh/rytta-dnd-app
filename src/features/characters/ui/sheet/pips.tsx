import { Group, Text, UnstyledButton } from '@mantine/core'
import './pips.css'

/** Tappable use markers: an available pip spends one use, a spent pip restores one.
 * Every pip is a 44px button with an explicit label; the count is also shown as text. */
export function Pips({
  max,
  used,
  disabled,
  spendLabel,
  restoreLabel,
  onChange,
  countLabel,
  glyph,
  extra = 0,
  extraLabel,
  onSpendExtra,
}: {
  max: number
  used: number
  disabled: boolean
  spendLabel: string
  restoreLabel: string
  onChange: (used: number) => void
  countLabel: string
  /** Optional short text drawn inside each pip, such as the hit die size. */
  glyph?: string
  /** RYT-110: temporary uses beyond the maximum (created spell slots), drawn dashed after the
   * others; tapping one spends it. */
  extra?: number
  extraLabel?: string
  onSpendExtra?: () => void
}) {
  const left = Math.max(0, max - used)
  return (
    <Group gap={0} wrap="wrap" className="pips">
      {Array.from({ length: max }, (_, index) => {
        const available = index < left
        return (
          <UnstyledButton
            key={index}
            className="pip"
            data-available={available || undefined}
            disabled={disabled}
            aria-label={
              disabled
                ? `${countLabel} (${index + 1}/${max})`
                : `${available ? spendLabel : restoreLabel} (${index + 1}/${max})`
            }
            onClick={() => onChange(available ? used + 1 : used - 1)}
          >
            <span className="pip-mark" data-glyph={glyph ? true : undefined} aria-hidden="true">
              {glyph}
            </span>
          </UnstyledButton>
        )
      })}
      {Array.from({ length: extra }, (_, index) => (
        <UnstyledButton
          key={`extra-${index}`}
          className="pip"
          data-available
          data-created
          disabled={disabled}
          aria-label={`${extraLabel ?? spendLabel} (${index + 1}/${extra})`}
          onClick={() => onSpendExtra?.()}
        >
          <span className="pip-mark" aria-hidden="true" />
        </UnstyledButton>
      ))}
      <Text size="sm" c="dimmed" ml="xs" className="pip-count">
        {countLabel}
      </Text>
    </Group>
  )
}
