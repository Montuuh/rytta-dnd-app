import { NativeSelect } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import type { Face } from '../domain/secrets'

/** RYT-293 (C1): when the curse of something given is told. */
export function CurseTold({
  value,
  onChange,
}: {
  value: Face['curse']
  onChange: (next: Face['curse']) => void
}) {
  const { t } = useTranslation()
  return (
    <NativeSelect
      label={t('secret.told.label')}
      value={value}
      data={(['acts', 'dm', 'told'] as const).map((one) => ({
        value: one,
        label: t(`secret.told.${one}`),
      }))}
      onChange={(event) => onChange(event.currentTarget.value as Face['curse'])}
    />
  )
}
