import type { KeyboardEvent, ReactNode } from 'react'
import { Radio } from '@mantine/core'
import { Check } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { campaignCovers, type CampaignCover } from '../domain/campaign'
import { CampaignCoverArt } from './campaign-cover'
import './cover-picker.css'

const steps: Partial<Record<string, 1 | -1>> = {
  ArrowRight: 1,
  ArrowDown: 1,
  ArrowLeft: -1,
  ArrowUp: -1,
}

/**
 * The eight painted covers as one radio group. While creating a campaign (`choose`) they are four a
 * row, named by the description, and the arrows choose as in any radio group. In the settings
 * (`apply`) each carries its name and a choice is saved at once for the whole table, so the
 * arrows only move and Enter or Space chooses.
 */
export function CoverPicker({
  look,
  label,
  description,
  value,
  busy,
  onPick,
}: {
  look: 'choose' | 'apply'
  label: ReactNode
  description?: ReactNode
  value: CampaignCover
  busy?: boolean
  onPick: (cover: CampaignCover) => void
}) {
  const { t } = useTranslation()
  const apply = look === 'apply'
  // Mantine's cards press the one an arrow reaches; caught before them, the arrow only moves.
  const move = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = steps[event.key]
    if (!step) return
    event.preventDefault()
    event.stopPropagation()
    const cards = [...event.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]')]
    const at = cards.findIndex((card) => card === document.activeElement)
    cards[(at + step + cards.length) % cards.length]?.focus()
  }
  return (
    <Radio.Group
      label={label}
      labelProps={apply ? { className: 'visually-hidden' } : undefined}
      description={description}
      value={value}
      onChange={(next) => {
        const found = campaignCovers.find((name) => name === next)
        if (found) onPick(found)
      }}
    >
      <div
        className="cover-picker"
        data-look={look}
        aria-busy={busy || undefined}
        onKeyDownCapture={apply ? move : undefined}
      >
        {campaignCovers.map((name) => (
          <Radio.Card
            key={name}
            value={name}
            className="cover-card"
            withBorder={false}
            aria-label={t(`start.cover.${name}`)}
            data-autofocus={apply && value === name ? true : undefined}
            // One stop in the tab order; the arrow keys move between covers.
            tabIndex={value === name ? 0 : -1}
          >
            <span className="cover-card-art">
              <CampaignCoverArt cover={name} />
              {value === name && (
                <span className="cover-card-seal" aria-hidden="true">
                  <Check size={14} strokeWidth={3} />
                </span>
              )}
            </span>
            {apply && <span className="cover-card-name">{t(`start.cover.${name}`)}</span>}
          </Radio.Card>
        ))}
      </div>
    </Radio.Group>
  )
}
