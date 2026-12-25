import { useRef, useState } from 'react'
import {
  ActionIcon,
  Alert,
  Button,
  Group,
  NumberInput,
  SegmentedControl,
  Stack,
  Switch,
  Text,
} from '@mantine/core'
import { Plus, Trash2, TriangleAlert } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { GpInput } from '@/features/inventory'
import { Drawer, Modal } from '@/shared/ui/overlays'
import { usePhone } from '@/shared/ui/use-viewport'
import { useSaveCharter } from '../api'
import {
  magicPresets,
  sameCharter,
  seedCurve,
  wealthPresets,
  magicPreset,
  rebaseDraft,
  wealthPreset,
} from '../domain/curves'
import { tolerances, type Charter, type CharterDraft, type CurveAnchor } from '../domain/snapshot'
import { formatNumber } from './format'
import { Stepper } from './stepper'

const draftOf = (charter: Charter): CharterDraft => ({
  wealth_factor: charter.wealth_factor,
  magic_factor: charter.magic_factor,
  price_index: charter.price_index,
  tolerance: charter.tolerance,
  rewards_per_level: charter.rewards_per_level,
  custom_curve: charter.custom_curve,
})

const duplicateLevels = (curve: CurveAnchor[] | null) =>
  !!curve && new Set(curve.map((anchor) => anchor.level)).size !== curve.length

/**
 * The charter sheet: presets as segmented choices, steppers for the price index and the rewards
 * per level, and an optional curve of the DM's own anchors. A bottom sheet on phones, a dialog on
 * tablets. Saving carries the revision it read; a stale one reloads the charter and says so.
 */
export function CharterSheet({
  campaignId,
  charter,
  opened,
  onClose,
  onSaved,
}: {
  campaignId: string
  charter: Charter
  opened: boolean
  onClose: () => void
  onSaved: () => void
}) {
  const { t, i18n } = useTranslation()
  const phone = usePhone()
  const save = useSaveCharter(campaignId)
  const [draft, setDraft] = useState(() => draftOf(charter))
  const [seen, setSeen] = useState(charter.revision)
  // The charter the sheet opened with: what the DM changed is the difference from it.
  const [base, setBase] = useState(() => draftOf(charter))
  // One request id per draft: retrying the same values replays instead of saving twice.
  const requestId = useRef(crypto.randomUUID())
  const edit = (patch: Partial<CharterDraft>) => {
    requestId.current = crypto.randomUUID()
    setDraft((current) => ({ ...current, ...patch }))
  }
  // Another screen saved first: the charter reloaded; only the fields the DM changed go on top of it.
  if (seen !== charter.revision) {
    const fresh = draftOf(charter)
    setSeen(charter.revision)
    setDraft(opened ? rebaseDraft(base, draft, fresh) : fresh)
    setBase(fresh)
  }
  const close = () => {
    if (save.isPending) return
    save.reset()
    setDraft(draftOf(charter))
    setBase(draftOf(charter))
    onClose()
  }
  const curve = draft.custom_curve
  const duplicate = duplicateLevels(curve)
  const unchanged = sameCharter(draft, draftOf(charter))
  const submit = () => {
    if (duplicate) return
    save.mutate(
      {
        revision: charter.revision,
        requestId: requestId.current,
        draft: {
          ...draft,
          custom_curve: curve ? [...curve].sort((a, b) => a.level - b.level) : null,
        },
      },
      {
        onSuccess: () => {
          save.reset()
          onSaved()
        },
        // A new attempt, on the revision the reload brings, is a new request.
        onError: () => {
          requestId.current = crypto.randomUUID()
        },
      },
    )
  }
  const errorKey = save.error?.message
  const known = ['stale', 'forbidden', 'quota', 'invalid'].includes(errorKey ?? '')
    ? errorKey!
    : 'unavailable'
  const wealthKey = wealthPreset(draft.wealth_factor)
  const magicKey = magicPreset(draft.magic_factor)
  const factorLabel = (value: number) => `×${formatNumber(value, i18n.language)}`
  const usedLevels = new Set((curve ?? []).map((anchor) => anchor.level))
  const freeLevel = Array.from({ length: 20 }, (_, i) => i + 1).find((l) => !usedLevels.has(l))

  const body = (
    <form
      className="tr-sheet"
      onSubmit={(event) => {
        event.preventDefault()
        submit()
      }}
    >
      <Stack gap="lg">
        <fieldset className="tr-field" disabled={!!curve}>
          <legend>{t('economy.sheet.wealth')}</legend>
          <SegmentedControl
            fullWidth
            orientation="horizontal"
            aria-label={t('economy.sheet.wealth')}
            value={wealthKey}
            onChange={(key) =>
              edit({ wealth_factor: wealthPresets.find((p) => p.key === key)?.value ?? 1 })
            }
            data={[
              ...wealthPresets.map((preset) => ({
                value: preset.key,
                label: t(`economy.wealthPreset.${preset.key}`),
              })),
              ...(wealthKey === 'custom'
                ? [{ value: 'custom', label: factorLabel(draft.wealth_factor) }]
                : []),
            ]}
          />
          <Text size="sm" c="dimmed">
            {curve ? t('economy.sheet.wealthCurve') : t('economy.sheet.wealthHint')}
          </Text>
        </fieldset>

        <fieldset className="tr-field">
          <legend>{t('economy.sheet.magic')}</legend>
          <SegmentedControl
            fullWidth
            aria-label={t('economy.sheet.magic')}
            value={magicKey}
            onChange={(key) =>
              edit({ magic_factor: magicPresets.find((p) => p.key === key)?.value ?? 1 })
            }
            data={[
              ...magicPresets.map((preset) => ({
                value: preset.key,
                label: t(`economy.magicPreset.${preset.key}`),
              })),
              ...(magicKey === 'custom'
                ? [{ value: 'custom', label: factorLabel(draft.magic_factor) }]
                : []),
            ]}
          />
          <Text size="sm" c="dimmed">
            {t('economy.sheet.magicHint')}
          </Text>
        </fieldset>

        <fieldset className="tr-field">
          <legend>{t('economy.sheet.tolerance')}</legend>
          <SegmentedControl
            fullWidth
            aria-label={t('economy.sheet.tolerance')}
            value={draft.tolerance}
            onChange={(value) => edit({ tolerance: value as CharterDraft['tolerance'] })}
            data={tolerances.map((value) => ({ value, label: t(`economy.tolerance.${value}`) }))}
          />
          <Text size="sm" c="dimmed">
            {t(`economy.tolerance.hint.${draft.tolerance}`)}
          </Text>
        </fieldset>

        <div className="tr-field tr-field-row">
          <div>
            <p className="tr-field-name">{t('economy.sheet.priceIndex')}</p>
            <Text size="sm" c="dimmed">
              {t('economy.sheet.priceIndexHint')}
            </Text>
          </div>
          <Stepper
            name={t('economy.sheet.priceIndex')}
            value={draft.price_index}
            min={0.5}
            max={3}
            step={0.1}
            format={factorLabel}
            onChange={(price_index) => edit({ price_index })}
          />
        </div>

        <div className="tr-field tr-field-row">
          <div>
            <p className="tr-field-name">{t('economy.sheet.rewards')}</p>
            <Text size="sm" c="dimmed">
              {t('economy.sheet.rewardsHint')}
            </Text>
          </div>
          <Stepper
            name={t('economy.sheet.rewards')}
            value={draft.rewards_per_level}
            min={1}
            max={40}
            step={1}
            format={String}
            onChange={(rewards_per_level) => edit({ rewards_per_level })}
          />
        </div>

        <div className="tr-field">
          <Switch
            label={t('economy.sheet.curve')}
            description={t('economy.sheet.curveHint')}
            checked={!!curve}
            onChange={(event) =>
              edit({ custom_curve: event.currentTarget.checked ? seedCurve(draft) : null })
            }
          />
          {curve && (
            <div className="tr-curve">
              {curve.map((anchor, index) => (
                <div
                  key={index}
                  className="tr-curve-row"
                  role="group"
                  aria-label={t('economy.sheet.anchorRow', { n: index + 1 })}
                >
                  <NumberInput
                    label={t('economy.sheet.anchorLevel')}
                    value={anchor.level}
                    min={1}
                    max={20}
                    allowDecimal={false}
                    hideControls
                    inputMode="numeric"
                    onChange={(value) =>
                      edit({
                        custom_curve: curve.map((row, i) =>
                          i === index ? { ...row, level: Number(value) || 1 } : row,
                        ),
                      })
                    }
                  />
                  <GpInput
                    label={t('economy.sheet.anchorGold')}
                    value={anchor.gp}
                    max={10_000_000}
                    onChange={(value) =>
                      edit({
                        custom_curve: curve.map((row, i) =>
                          i === index ? { ...row, gp: value ?? 0 } : row,
                        ),
                      })
                    }
                  />
                  <ActionIcon
                    variant="subtle"
                    size={44}
                    color="red"
                    aria-label={t('economy.sheet.anchorRemove', { n: anchor.level })}
                    disabled={curve.length <= 1}
                    onClick={() => edit({ custom_curve: curve.filter((_, i) => i !== index) })}
                  >
                    <Trash2 size={18} aria-hidden="true" />
                  </ActionIcon>
                </div>
              ))}
              {duplicate && (
                <Text size="sm" c="red" role="alert">
                  {t('economy.sheet.curveDuplicate')}
                </Text>
              )}
              <Button
                variant="default"
                leftSection={<Plus size={18} aria-hidden="true" />}
                disabled={curve.length >= 20 || freeLevel === undefined}
                onClick={() =>
                  edit({
                    custom_curve: [
                      ...curve,
                      { level: freeLevel ?? 1, gp: curve[curve.length - 1]?.gp ?? 100 },
                    ],
                  })
                }
              >
                {t('economy.sheet.anchorAdd')}
              </Button>
            </div>
          )}
        </div>

        {save.isError && (
          <Alert
            color="red"
            role="alert"
            icon={<TriangleAlert size={18} aria-hidden="true" />}
            title={t('economy.sheet.errorTitle')}
          >
            {t(`economy.sheet.error.${known}` as 'economy.sheet.error.stale')}
          </Alert>
        )}
        <Group justify="flex-end" gap="sm">
          <Button variant="default" onClick={close} disabled={save.isPending}>
            {t('action.cancel')}
          </Button>
          <Button type="submit" loading={save.isPending} disabled={unchanged || duplicate}>
            {t('economy.sheet.save')}
          </Button>
        </Group>
      </Stack>
    </form>
  )
  const shared = {
    opened,
    onClose: close,
    title: t('economy.sheet.title'),
    closeOnEscape: !save.isPending,
    closeOnClickOutside: !save.isPending,
    closeButtonProps: { 'aria-label': t('common.close'), size: 44 },
  }
  return phone ? (
    <Drawer
      {...shared}
      position="bottom"
      size="auto"
      classNames={{ content: 'eco-drawer tr-charter-sheet', body: 'tr-drawer-body' }}
    >
      {body}
    </Drawer>
  ) : (
    <Modal {...shared} centered size="lg" classNames={{ content: 'tr-charter-sheet' }}>
      {body}
    </Modal>
  )
}
