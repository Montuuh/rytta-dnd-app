import { useId, useState } from 'react'
import { Text, UnstyledButton } from '@mantine/core'
import { ChevronDown, Feather, Info, Weight } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { localizedName } from '@/shared/lib/translations'
import { useDistanceFormat } from '@/shared/lib/use-distance'
import { fromPounds } from '@/shared/lib/weight'
import { encumbrance, type CarriedLoad } from '../domain/encumbrance'
import { stackName } from '../domain/copy'
import { heaviestItems } from '../domain/heaviest'
import type { ItemDefinition, ItemStack } from '../domain/item'
import { useWeightFormat } from './use-weight'
import './balance.css'

/**
 * The "Balanza": carried weight in one line over a track notched at STR×5, ×10 and ×15, in the
 * reader's unit. Pressed (RYT-292), it says the three limits, past a threshold what weighs most
 * (RYT-262), and the container that lightens the load (RYT-104).
 */
export function Balance({
  load,
  stacks,
  strength,
  definitions,
}: {
  load: CarriedLoad
  stacks: ItemStack[]
  strength: number
  definitions: Map<string, ItemDefinition>
}) {
  const { t, i18n } = useTranslation()
  const moreId = useId()
  const [open, setOpen] = useState(false)
  const { unit, format } = useWeightFormat()
  const { format: distance } = useDistanceFormat()
  const state = encumbrance(Math.round(load.pounds * 10), strength)
  const scale = state.thresholds.max * 1.1 || 1
  const at = (pounds: number) => `${Math.min(100, (pounds / scale) * 100)}%`
  const summary = t(`inventory.load.${state.status}`, {
    carried: format(load.pounds, 1),
    max: format(state.thresholds.max, 1),
    penalty: distance(state.speedPenalty),
  })
  const shown = (pounds: number) =>
    fromPounds(pounds, unit).toLocaleString(i18n.language, { maximumFractionDigits: 1 })
  const reliefItem = load.relief ? definitions.get(load.relief.definitionId) : undefined
  const heaviest = state.status === 'light' ? null : heaviestItems(stacks, definitions)
  const names = heaviest?.stacks.map((stack) =>
    stackName(stack, definitions.get(stack.definition_id)!, i18n.language),
  )
  return (
    <section className="balance" data-status={state.status} aria-labelledby="balance-title">
      <UnstyledButton
        className="balance-head"
        aria-expanded={open}
        aria-controls={moreId}
        onClick={() => setOpen(!open)}
      >
        <span id="balance-title" className="balance-title">
          {t('inventory.load.title')}
        </span>
        <span className="balance-summary" aria-live="polite">
          {summary}
        </span>
        <ChevronDown size={18} aria-hidden="true" />
      </UnstyledButton>
      <div
        className="balance-track"
        role="meter"
        aria-label={t('inventory.load.title')}
        aria-valuemin={0}
        aria-valuemax={Math.round(fromPounds(state.thresholds.max, unit))}
        aria-valuenow={Math.round(fromPounds(load.pounds, unit))}
        aria-valuetext={summary}
      >
        <span
          className="balance-zone zone-light"
          style={{ width: at(state.thresholds.encumbered) }}
        />
        <span
          className="balance-zone zone-encumbered"
          style={{
            left: at(state.thresholds.encumbered),
            width: `calc(${at(state.thresholds.heavy)} - ${at(state.thresholds.encumbered)})`,
          }}
        />
        <span
          className="balance-zone zone-heavy"
          style={{
            left: at(state.thresholds.heavy),
            width: `calc(${at(state.thresholds.max)} - ${at(state.thresholds.heavy)})`,
          }}
        />
        {[state.thresholds.encumbered, state.thresholds.heavy, state.thresholds.max].map((mark) => (
          <span key={mark} className="balance-notch" style={{ left: at(mark) }} />
        ))}
        <span className="balance-token" style={{ left: at(load.pounds) }} />
      </div>
      <div id={moreId} hidden={!open} className="balance-more">
        <div className="balance-legend" aria-hidden="true">
          <span style={{ left: at(state.thresholds.encumbered) }}>
            {shown(state.thresholds.encumbered)}
          </span>
          <span style={{ left: at(state.thresholds.heavy) }}>{shown(state.thresholds.heavy)}</span>
          <span style={{ left: at(state.thresholds.max) }}>{shown(state.thresholds.max)}</span>
        </div>
        {heaviest && names && (
          <Text size="sm" className="balance-relief is-cause">
            <Weight size={16} aria-hidden="true" />
            <span className="user-copy">
              {heaviest.outweighs
                ? t('inventory.load.outweighs', { item: names[0] })
                : t('inventory.load.heaviest', {
                    items: new Intl.ListFormat(i18n.language).format(names),
                  })}
            </span>
          </Text>
        )}
        {load.relief && (
          <Text size="sm" className="balance-relief">
            <Feather size={16} aria-hidden="true" />
            <span>
              {t('items.container.relief', {
                name: reliefItem ? localizedName(reliefItem, i18n.language) : load.relief.name,
                percent: load.relief.percent,
                saved: format(load.relief.savedPounds, 1),
                capacity: format(load.relief.capacityLb, 1),
              })}
            </span>
          </Text>
        )}
        {load.unearned && (
          <Text size="sm" className="balance-relief is-idle">
            <Info size={16} aria-hidden="true" />
            <span>
              {t('items.container.unearned', {
                name: localizedName(
                  definitions.get(load.unearned.definitionId) ?? load.unearned,
                  i18n.language,
                ),
              })}
            </span>
          </Text>
        )}
      </div>
    </section>
  )
}
