import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import { aiCode, type AiLogEntry, type AiLoggedAssistant } from '../domain/ai'

/** Dollars as the tab sets them: cents, a third decimal under one dollar and two digits under a cent, so a request shows. */
export function useUsd() {
  const { i18n } = useTranslation()
  const whole = new Intl.NumberFormat(i18n.language, {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
  const fine = new Intl.NumberFormat(i18n.language, {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 3,
  })
  const tiny = new Intl.NumberFormat(i18n.language, {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumSignificantDigits: 2,
  })
  return (value: number) => {
    const size = Math.abs(value)
    if (size === 0 || size >= 1) return whole.format(value)
    return (size < 0.01 ? tiny : fine).format(value)
  }
}

export function useAiDate() {
  const { i18n } = useTranslation()
  return {
    day: (iso: string) =>
      new Intl.DateTimeFormat(i18n.language, {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
      }).format(new Date(iso)),
    time: (iso: string) =>
      new Intl.DateTimeFormat(i18n.language, { timeStyle: 'short' }).format(new Date(iso)),
    when: (iso: string) =>
      new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeStyle: 'short' }).format(
        new Date(iso),
      ),
    stamp: (iso: string) =>
      new Intl.DateTimeFormat(i18n.language, {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      }).format(new Date(iso)),
    date: (iso: string) =>
      new Intl.DateTimeFormat(i18n.language, {
        day: 'numeric',
        month: 'long',
        timeZone: 'UTC',
      }).format(new Date(iso)),
    month: (iso: string) =>
      new Intl.DateTimeFormat(i18n.language, {
        month: 'long',
        year: 'numeric',
        timeZone: 'UTC',
      }).format(new Date(iso)),
  }
}

export const assistantName = (t: TFunction, assistant: AiLoggedAssistant | 'held') =>
  t(`superAdmin.ai.assistant.${assistant}`)

/** What went wrong with a request or a refusal, in words. */
export function problemText(t: TFunction, entry: AiLogEntry) {
  if (entry.type === 'refusal') return t(`superAdmin.ai.code.${aiCode(entry.reason)}`)
  if (entry.state === 'expired') return t('superAdmin.ai.code.expired')
  if (entry.state === 'failed') return t(`superAdmin.ai.code.${aiCode(entry.error)}`)
  return null
}
