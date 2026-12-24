import { useTranslation } from 'react-i18next'
import { FootNotice } from './foot-notice'
import './stash.css'

/** Left from the satchel: said where the hand is, with the way to it. */
export function LeftNotice({
  text,
  onSee,
  onClose,
}: {
  text: string
  onSee: () => void
  onClose: (pressed: boolean) => void
}) {
  const { t } = useTranslation()
  return (
    <FootNotice text={text} action={{ label: t('stash.see'), onPress: onSee }} onClose={onClose} />
  )
}
