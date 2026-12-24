import { useTranslation } from 'react-i18next'
import { FootNotice } from './foot-notice'
import './stash.css'

/** Left from the satchel: said where the hand is, with the way to it. */
export function LeftNotice({
  text,
  failed,
  onSee,
  onClose,
}: {
  text: string
  /** Nothing was left: there is nothing to see there. */
  failed: boolean
  onSee: () => void
  onClose: (pressed: boolean) => void
}) {
  const { t } = useTranslation()
  return (
    <FootNotice
      text={text}
      failed={failed}
      action={failed ? undefined : { label: t('stash.see'), onPress: onSee }}
      onClose={onClose}
    />
  )
}
