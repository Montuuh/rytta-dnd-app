import { useTranslation } from 'react-i18next'
import type { Analysis } from '../domain/engine'
import { logAxis } from './scale'
import { useFindingText } from './use-finding-text'

const min = 1
const max = 1_000_000
const at = logAxis(min, max)
const decades = [1, 10, 100, 1000, 10_000, 100_000, 1_000_000]

/** Short axis labels so neighbours never touch: 1, 10, 100, 1 k, 10 k, 100 k, 1 M. */
const short = (value: number) =>
  value >= 1_000_000 ? `${value / 1_000_000} M` : value >= 1000 ? `${value / 1000} k` : `${value}`

/**
 * The price ruler (hand-built, from 48em): a log scale of 1 gp to 1,000,000 gp with the SRD band
 * of each rarity behind it and a tick for every priced magic item. Flagged items have a heavier
 * tick with a diamond cap and are also listed under the ruler in words, so the drawing never
 * carries information the text lacks.
 */
export function PriceRuler({ ruler }: { ruler: Analysis['ruler'] }) {
  const { t } = useTranslation()
  const { gp, rarity } = useFindingText()
  const flagged = ruler.marks.filter((mark) => mark.flagged)
  const first = ruler.bands[0]!
  return (
    <section className="tr-ruler-section" aria-labelledby="tr-ruler-title">
      <h3 id="tr-ruler-title" className="eco-h">
        {t('economy.ruler.title')}
      </h3>
      <div
        className="tr-ruler"
        role="img"
        aria-label={t('economy.ruler.aria', { count: ruler.marks.length })}
      >
        <span className="tr-band" style={{ left: 0, width: `${at(first.low)}%` }}>
          <b>{t('economy.ruler.mundane')}</b>
        </span>
        {ruler.bands.map((band, index) => (
          <span
            key={band.rarity}
            className="tr-band"
            data-odd={index % 2 === 0 || undefined}
            style={{ left: `${at(band.low)}%`, width: `${at(band.high) - at(band.low)}%` }}
          >
            <b>{rarity(band.rarity)}</b>
          </span>
        ))}
        {ruler.marks
          .filter((mark) => !mark.flagged)
          .map((mark) => (
            <span key={mark.definitionId} className="tr-tick" style={{ left: `${at(mark.gp)}%` }} />
          ))}
        {flagged.map((mark, index) => (
          <span key={mark.definitionId}>
            <span className="tr-tick" data-flagged style={{ left: `${at(mark.gp)}%` }} />
            <span className="tr-flag" style={{ left: `${at(mark.gp)}%` }}>
              {index + 1}
            </span>
          </span>
        ))}
        <div className="tr-ruler-axis">
          {decades.map((value, index) => (
            <span key={value} style={{ left: `${at(value)}%` }}>
              {index === 0 || index === decades.length - 1
                ? t('economy.gp', { value: short(value) })
                : short(value)}
            </span>
          ))}
        </div>
      </div>
      {flagged.length > 0 && (
        <ul className="tr-flagged">
          {flagged.map((mark, index) => (
            <li key={mark.definitionId} className="user-copy tabular">
              <span className="tr-flag-n" aria-hidden="true">
                {index + 1}
              </span>
              {t('economy.ruler.flagged', {
                name: mark.label,
                price: gp(mark.gp),
                reason: mark.reason
                  ? t(`economy.ruler.reason.${mark.reason}` as 'economy.ruler.reason.C3')
                  : '',
              })}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
