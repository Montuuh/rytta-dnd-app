import { NativeSelect, Select } from '@mantine/core'
import { useContext } from 'react'
import { usePhone } from '@/shared/ui/use-viewport'
import { SheetLayer } from './sheet-layer'

type Option = { value: string; label: string }

/**
 * RYT-189: a select that works inside a block sheet. On a phone the sheet is a short bottom
 * drawer: Mantine's floating list either looped with the drawer's scroll lock (portalled) or ran
 * past the screen edge (kept inside), so phones get the system's own picker, which takes the whole
 * screen on Android and iOS. Wider screens and the page keep Mantine's list, inside the sheet.
 */
export function SheetSelect({
  label,
  data,
  value,
  placeholder,
  disabled,
  inSheet,
  onChange,
}: {
  label: string
  data: Option[]
  value: string | null
  placeholder?: string
  disabled?: boolean
  /** For a component that draws its own block sheet around the select. */
  inSheet?: boolean
  onChange: (value: string) => void
}) {
  const layer = useContext(SheetLayer)
  const phone = usePhone()
  const sheet = inSheet ?? layer
  if (sheet && phone)
    return (
      <NativeSelect
        label={label}
        value={value ?? ''}
        disabled={disabled}
        data={[
          ...(value === null && placeholder
            ? [{ value: '', label: placeholder, disabled: true }]
            : []),
          ...data,
        ]}
        onChange={(event) => onChange(event.currentTarget.value)}
      />
    )
  return (
    <Select
      label={label}
      data={data}
      value={value}
      placeholder={placeholder}
      disabled={disabled}
      allowDeselect={false}
      comboboxProps={{ withinPortal: !sheet }}
      onChange={(next) => next !== null && onChange(next)}
    />
  )
}
