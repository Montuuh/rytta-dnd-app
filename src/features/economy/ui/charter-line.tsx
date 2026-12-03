import { forwardRef } from 'react'
import { Button } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import type { CharterSummary } from '../domain/curves'
import { useCharterSummary } from './use-charter-summary'

/** The charter as one line above the findings, with the way to change it. */
export const CharterLine = forwardRef<
  HTMLButtonElement,
  { summary: CharterSummary; onChange: () => void }
>(function CharterLine({ summary, onChange }, ref) {
  const { t } = useTranslation()
  const line = useCharterSummary()(summary)
  return (
    <div
      className="tr-charter"
      role="group"
      aria-label={t('economy.charter.aria', { summary: line })}
    >
      <p className="tr-charter-line user-copy">{line}</p>
      <Button
        ref={ref}
        variant="subtle"
        aria-label={t('economy.charter.changeAria')}
        aria-haspopup="dialog"
        onClick={onChange}
      >
        {t('economy.charter.change')}
      </Button>
    </div>
  )
})
