import { Button } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import type { ItemDefinition, ItemStack } from '../domain/item'
import { isPotion, isSealed } from '../domain/secrets'
import './secret.css'

export type StudyStep = 'study' | 'cancel' | 'sip'
/** RYT-293 (I3): what its Player can do about something that is not identified. */
export function Study({
  item,
  stack,
  name,
  dm,
  pending,
  nothing = false,
  onStep,
}: {
  item: ItemDefinition
  stack: ItemStack
  name: string
  /** The DM tells it from its layers. */
  dm: boolean
  pending: boolean
  /** The last sip told nothing: an answer of the game, not a failure. */
  nothing?: boolean
  onStep: (step: StudyStep) => void
}) {
  const { t } = useTranslation()
  if (dm || !isSealed(item)) return null
  const waits = stack.attunement === 'study'
  const press = (step: StudyStep) => () => {
    if (!pending) onStep(step)
  }
  return (
    <div className="study">
      <p className="secret-lead" aria-live="polite" data-empty={(!waits && !nothing) || undefined}>
        {nothing ? t('secret.error.nothingFound') : waits && t('secret.studyWaits')}
      </p>
      {isPotion(item) && (
        <Button
          size="md"
          fullWidth
          aria-disabled={pending || undefined}
          aria-label={`${t('secret.sip')}: ${name}`}
          onClick={press('sip')}
        >
          {t('secret.sip')}
        </Button>
      )}
      {/* One button for both steps: the keyboard stays on it as it changes. */}
      <Button
        size="md"
        fullWidth
        variant={waits || isPotion(item) ? 'default' : 'filled'}
        aria-disabled={pending || undefined}
        aria-label={`${t(waits ? 'secret.studyCancel' : 'secret.study')}: ${name}`}
        onClick={press(waits ? 'cancel' : 'study')}
      >
        {t(waits ? 'secret.studyCancel' : 'secret.study')}
      </Button>
    </div>
  )
}
