import { useLayoutEffect, useRef } from 'react'
import { Button, Loader, Text } from '@mantine/core'
import { Pencil } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useKeyboardInset } from '@/shared/ui/use-keyboard-inset'

/**
 * RYT-262 (B4): what editing the sheet needs at hand, once, fixed to the bottom of the screen: above
 * the phone's bottom bar, or above the on-screen keyboard. What stops a save is said here too, since
 * this is where it was pressed. Its height and the keyboard's go to the page as CSS variables, so
 * the page keeps its last field and the focused one clear of it.
 */
export function EditLine({
  pending,
  error,
  onCancel,
  onSave,
}: {
  pending: boolean
  error: string | null
  onCancel: () => void
  onSave: () => void
}) {
  const { t } = useTranslation()
  const line = useRef<HTMLDivElement>(null)
  const { inset } = useKeyboardInset(true)
  useLayoutEffect(() => {
    const node = line.current
    if (!node) return
    const root = document.documentElement
    const place = () => {
      root.style.setProperty('--edit-line-h', `${Math.ceil(node.getBoundingClientRect().height)}px`)
      // Large text makes the phone's bottom bar taller than its nominal height; hidden, it is 0.
      const nav = document.querySelector<HTMLElement>('.bottom-nav')?.offsetHeight ?? 0
      root.style.setProperty('--edit-line-nav', `${nav}px`)
      root.style.setProperty('--edit-line-keyboard', `${inset}px`)
      // The keyboard, or an error, can raise the line over the field being typed in.
      const field = document.activeElement
      if (
        field instanceof HTMLElement &&
        field.matches('.panel-sheet :is(input, textarea)') &&
        field.getBoundingClientRect().bottom > node.getBoundingClientRect().top
      )
        field.scrollIntoView({ block: 'nearest' })
    }
    place()
    const watch = new ResizeObserver(place)
    watch.observe(node)
    return () => {
      watch.disconnect()
      root.style.removeProperty('--edit-line-h')
      root.style.removeProperty('--edit-line-nav')
      root.style.removeProperty('--edit-line-keyboard')
    }
  }, [inset])
  return (
    <div ref={line} className="edit-line" role="region" aria-label={t('panel.editing')}>
      <div className="edit-line-inner">
        {error && (
          <Text role="alert" className="edit-line-error">
            {error}
          </Text>
        )}
        <Text className="edit-line-title">
          <Pencil size={16} aria-hidden="true" />
          {t('panel.editingShort')}
        </Text>
        <Button
          variant="default"
          className="edit-line-action"
          aria-disabled={pending || undefined}
          onClick={() => !pending && onCancel()}
        >
          {t('action.cancel')}
        </Button>
        <Button
          className="edit-line-action"
          aria-disabled={pending || undefined}
          aria-busy={pending || undefined}
          onClick={() => !pending && onSave()}
        >
          {t('panel.save')}
          {pending && <Loader size={18} color="currentColor" aria-hidden="true" />}
        </Button>
      </div>
    </div>
  )
}
