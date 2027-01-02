import { useId, useRef, useState } from 'react'
import { Alert, Button, Group, Loader, Stack, Text, Textarea, TextInput } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import { Drawer, Modal } from '@/shared/ui/overlays'
import { newRequestId } from '@/shared/lib/request-id'
import { localizedName } from '@/shared/lib/translations'
import { usePhone } from '@/shared/ui/use-viewport'
import { useItemCopy } from '../api'
import type { ItemDefinition, ItemStack } from '../domain/item'
import { ItemThing } from './item-thing'
import { useItemImage } from './item-image'
import { ItemImageField } from './item-image-field'

const errorKeys = {
  stale: 'inventory.error.stale',
  forbidden: 'inventory.error.forbidden',
  imageGone: 'items.copy.imageFailed',
} as const

/**
 * RYT-224: the Player's own name, notes and picture for one copy. The campaign's item stays as
 * the DM made it; only this copy changes.
 */
export function CopyEditor({
  campaignId,
  stack,
  current,
  definition,
  onSaved,
  onClose,
}: {
  campaignId: string
  /** As it was when it was opened. */
  stack: ItemStack
  /** As it is now. */
  current?: ItemStack
  definition: ItemDefinition
  onSaved: (message: string) => void
  onClose: () => void
}) {
  const { t, i18n } = useTranslation()
  const phone = usePhone()
  const id = useId()
  const save = useItemCopy(campaignId)
  const original = localizedName(definition, i18n.language)
  const [customName, setCustomName] = useState(stack.custom_name ?? '')
  const [notes, setNotes] = useState(stack.notes)
  const [error, setError] = useState<string | null>(null)
  const picture = useItemImage(() => setError(t('catalogue.imageInvalid')))
  const request = useRef({ payload: '', id: newRequestId() })
  // Once it was refused for having changed, the person has read it: the next try is over what there is now.
  const [refused, setRefused] = useState(false)
  const over = (refused && current) || stack
  const busy = save.isPending || picture.converting
  const changed =
    customName.trim() !== (stack.custom_name ?? '') ||
    notes.trim() !== stack.notes ||
    picture.image !== undefined
  // Closing with changes asks first, after the key that closed has finished (as the Forge does).
  const [discarding, setDiscarding] = useState(false)
  const requestClose = () => {
    if (save.isPending) return
    if (changed) void window.setTimeout(() => setDiscarding(true), 0)
    else onClose()
  }

  const submit = () => {
    if (busy || !changed) return
    const key = JSON.stringify([
      customName.trim(),
      notes.trim(),
      picture.preview,
      picture.image,
      over.revision,
    ])
    if (request.current.payload !== key) request.current = { payload: key, id: newRequestId() }
    setError(null)
    save.mutate(
      {
        stack: { id: stack.id, revision: over.revision, image_path: over.image_path },
        customName,
        notes,
        image: picture.image,
        requestId: request.current.id,
      },
      {
        onError: (failure) => {
          if (failure.message === 'stale') setRefused(true)
          setError(
            t(
              errorKeys[failure.message as keyof typeof errorKeys] ?? 'inventory.error.unavailable',
            ),
          )
        },
        onSuccess: (saved) =>
          onSaved(t('items.copy.saved', { name: saved.custom_name ?? original })),
      },
    )
  }

  return (
    <>
      <Drawer
        opened
        position={phone ? 'bottom' : 'right'}
        size={phone ? '92%' : 460}
        title={t('items.copy.title', { name: stack.custom_name ?? original })}
        onClose={requestClose}
        closeOnEscape={!discarding}
        closeOnClickOutside={!discarding}
        trapFocus={!discarding}
        closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
      >
        <form
          onSubmit={(event) => {
            event.preventDefault()
            submit()
          }}
        >
          <Stack gap="md">
            <Text size="sm" c="dimmed">
              {t('items.copy.lead', { name: original })}
            </Text>
            <TextInput
              label={t('items.copy.name')}
              placeholder={original}
              maxLength={100}
              value={customName}
              onChange={(event) => setCustomName(event.currentTarget.value)}
              data-autofocus
            />
            <ItemImageField
              id={id}
              busy={busy}
              preview={picture.preview}
              removed={picture.image === null}
              stored={
                stack.image_path ? (
                  <ItemThing item={definition} image={stack.image_path} size={64} print />
                ) : null
              }
              onPick={(file) => {
                setError(null)
                void picture.pick(file)
              }}
              onRemove={() => {
                setError(null)
                picture.remove()
              }}
            />
            <Textarea
              label={t('items.copy.notes')}
              description={t('items.copy.notesHint')}
              autosize
              minRows={2}
              maxLength={500}
              value={notes}
              onChange={(event) => setNotes(event.currentTarget.value)}
            />
            {error && (
              <Alert color="red" role="alert">
                {error}
              </Alert>
            )}
            <Group justify="flex-end">
              <Button
                type="submit"
                size="md"
                aria-disabled={busy || !changed || undefined}
                aria-busy={save.isPending}
                leftSection={save.isPending ? <Loader size={16} /> : undefined}
              >
                {t('items.copy.save')}
              </Button>
            </Group>
          </Stack>
        </form>
      </Drawer>
      <Modal
        opened={discarding}
        onClose={() => setDiscarding(false)}
        title={t('items.copy.discardTitle')}
        closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
        returnFocus
        centered
        zIndex={300}
      >
        <Stack gap="md">
          <Text>{t('forge.discardBody')}</Text>
          <Group justify="flex-end" gap="sm">
            <Button variant="subtle" data-autofocus onClick={() => setDiscarding(false)}>
              {t('forge.keepEditing')}
            </Button>
            <Button color="red" variant="light" onClick={onClose}>
              {t('forge.discard')}
            </Button>
          </Group>
        </Stack>
      </Modal>
    </>
  )
}
