import { useState } from 'react'
import { Alert, Button, Switch, Textarea, TextInput } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import { localizedName } from '@/shared/lib/translations'
import { Drawer } from '@/shared/ui/overlays'
import { usePhone } from '@/shared/ui/use-viewport'
import type { ItemDefinition } from '../domain/item'
import { renamed, type Face } from '../domain/secrets'
import { GpInput } from './amount-fields'
import { CurseTold } from './curse-told'
import { LooksSelect } from './looks-select'
import { TwoFaces } from './two-faces'
import './secret.css'

/** RYT-293 (I1, D1): what an item seems until its Player finds out, written by the DM. */
export function FaceEditor({
  campaignId,
  item,
  face,
  warning,
  save,
  pending = false,
  error,
  onSave,
  onClose,
}: {
  campaignId: string
  item: ItemDefinition
  face: Face
  /** Said first: that its Player has seen it already. */
  warning?: string
  save: string
  pending?: boolean
  error?: string | null
  onSave: (face: Face) => void
  onClose: () => void
}) {
  const { t, i18n } = useTranslation()
  const phone = usePhone()
  const [draft, setDraft] = useState<Face>({ ...face, hidden: true })
  const language = i18n.language.startsWith('en') ? 'en' : 'es'
  const set = (change: Partial<Face>) => setDraft((now) => ({ ...now, ...change }))
  const named = draft.name.trim().length > 0
  return (
    <Drawer
      opened
      onClose={() => !pending && onClose()}
      position={phone ? 'bottom' : 'right'}
      size={phone ? '92%' : 420}
      title={t('secret.face.title')}
      closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
      classNames={{ body: 'face-editor' }}
    >
      {error && (
        <Alert color="red" role="alert">
          {error}
        </Alert>
      )}
      {warning && <p className="secret-lead">{warning}</p>}
      <TwoFaces item={item} face={draft} />
      <TextInput
        label={t('secret.face.name')}
        value={draft.translations?.[language]?.name ?? draft.name}
        maxLength={100}
        required
        withAsterisk={false}
        onChange={(event) => setDraft(renamed(draft, event.currentTarget.value))}
      />
      <Textarea
        label={t('secret.face.text')}
        value={draft.description}
        maxLength={2000}
        autosize
        minRows={2}
        onChange={(event) => set({ description: event.currentTarget.value })}
      />
      <LooksSelect
        campaignId={campaignId}
        item={item}
        value={draft.looks}
        onChange={(looks) => set({ looks })}
      />
      <Switch
        size="md"
        label={t('secret.face.sealed')}
        description={t('secret.face.sealedHelp')}
        checked={draft.sealed}
        onChange={(event) => set({ sealed: event.currentTarget.checked })}
      />
      {draft.sealed ? (
        <Switch
          size="md"
          label={t('secret.face.byRest')}
          checked={draft.by_rest}
          onChange={(event) => set({ by_rest: event.currentTarget.checked })}
        />
      ) : (
        <GpInput
          label={t('secret.face.value')}
          value={draft.value_gp}
          onChange={(value) => set({ value_gp: value })}
        />
      )}
      {item.properties.curse && (
        <CurseTold value={draft.curse} onChange={(curse) => set({ curse })} />
      )}
      {!named && (
        <p className="secret-lead" role="status">
          {t('secret.face.needsName', { name: localizedName(item, i18n.language) })}
        </p>
      )}
      <Button
        size="md"
        fullWidth
        aria-disabled={pending || !named || undefined}
        aria-busy={pending}
        onClick={() => {
          if (pending || !named) return
          onSave({
            ...draft,
            name: (draft.translations?.[language]?.name ?? draft.name).trim(),
            description: draft.description.trim(),
          })
        }}
      >
        {save}
      </Button>
    </Drawer>
  )
}
