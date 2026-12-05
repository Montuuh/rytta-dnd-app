import { Checkbox } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import type { SnapshotCharacter } from '../../domain/snapshot'
import { formatNumber } from '../format'

/** "Who receives it": every active character is ticked; a row unticks one out of the split. */
export function Recipients({
  characters,
  selected,
  purses,
  onToggle,
}: {
  characters: readonly SnapshotCharacter[]
  selected: readonly string[]
  /** Purse wealth per character, to show beside the name. */
  purses: ReadonlyMap<string, number>
  onToggle: (id: string) => void
}) {
  const { t, i18n } = useTranslation()
  return (
    <fieldset className="rw-field">
      <legend className="rw-legend">{t('reward.who')}</legend>
      <ul className="rw-people">
        {characters.map((character) => (
          <li key={character.id}>
            <Checkbox
              className="rw-person"
              checked={selected.includes(character.id)}
              onChange={() => onToggle(character.id)}
              label={
                <span className="rw-person-line">
                  <span className="rw-person-name user-copy">{character.name}</span>
                  <span className="rw-person-purse tabular">
                    {t('reward.whoPurse', {
                      gold: formatNumber(
                        Math.round(purses.get(character.id) ?? 0),
                        i18n.language,
                        0,
                      ),
                    })}
                  </span>
                </span>
              }
            />
          </li>
        ))}
      </ul>
    </fieldset>
  )
}
