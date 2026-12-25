import { Checkbox } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import type { SnapshotCharacter } from '../../domain/snapshot'
import { formatNumber } from '../format'
import { PersonLine } from '../person-line'

/** "Who receives it": every active character is ticked; a row unticks one out of the split. */
export function Recipients({
  campaignId,
  characters,
  selected,
  purses,
  onToggle,
}: {
  campaignId: string
  characters: readonly SnapshotCharacter[]
  selected: readonly string[]
  /** Purse wealth per character, to show beside the name. */
  purses: ReadonlyMap<string, number>
  onToggle: (id: string) => void
}) {
  const { t, i18n } = useTranslation()
  return (
    <fieldset className="eco-field">
      <legend className="eco-legend">{t('reward.who')}</legend>
      <ul className="rows">
        {characters.map((character) => (
          <li key={character.id} className="eco-person">
            <Checkbox
              className="eco-check"
              checked={selected.includes(character.id)}
              onChange={() => onToggle(character.id)}
              label={
                <PersonLine campaignId={campaignId} person={character}>
                  {t('reward.whoPurse', {
                    gold: formatNumber(Math.round(purses.get(character.id) ?? 0), i18n.language, 0),
                  })}
                </PersonLine>
              }
            />
          </li>
        ))}
      </ul>
    </fieldset>
  )
}
