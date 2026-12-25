import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import { moments, type Moment } from '../../domain/reward'

/**
 * "What is it for?": the six moments as one choice, two rows of three (fights, then story).
 * Hand-built from native radios, so the arrow keys, the group name and the focus ring come
 * from the browser; Mantine's segmented control cannot wrap six labels on a 390px screen.
 */
export function MomentChoice({
  value,
  onChange,
}: {
  value: Moment
  onChange: (moment: Moment) => void
}) {
  const { t } = useTranslation()
  const name = useId()
  return (
    <fieldset className="eco-field">
      <legend className="eco-legend">{t('reward.what')}</legend>
      <div className="rw-moments">
        {moments.map((moment) => (
          <label key={moment} className="choice-key rw-moment">
            <input
              type="radio"
              name={name}
              value={moment}
              checked={value === moment}
              onChange={() => onChange(moment)}
            />
            <span>{t(`reward.moment.${moment}`)}</span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}
