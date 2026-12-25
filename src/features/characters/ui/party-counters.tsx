import { useEffect, useRef, useState } from 'react'
import { ActionIcon, Alert, Button, Group, Loader, Modal, Stack, TextInput } from '@mantine/core'
import { Minus, Pencil, Plus } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useCampaign } from '@/features/campaigns'
import { GpInput } from '@/features/inventory'
import { formatGp, gpAmount, MAX_GP, roundGp } from '@/shared/lib/money'
import { newRequestId } from '@/shared/lib/request-id'
import { ReasonAudience } from '@/shared/ui/reason-audience'
import { useBackToClose } from '@/shared/ui/use-back-to-close'
import { useLongPress } from '@/shared/ui/use-long-press'
import { useCharacterAction, useResourceAction } from '../api'
import type { Character } from '../domain/character'
import { exhaustionLevels, lineFields, type LedgerField } from './party-ledger'
import { TiredEyeGlyph } from '@/shared/ui/glyphs/drawings/tired-eye'

export type ResourceError = 'stale' | 'unavailable' | null

/** The DM's counters on the transactional resource RPC: water and rations on steppers (hold for
 * ×5), gold opening its editor and the six exhaustion pips. */
export function DmCounters({
  character,
  campaignId,
  onError,
}: {
  character: Character
  campaignId: string
  onError: (error: ResourceError) => void
}) {
  const { t, i18n } = useTranslation()
  const resource = useResourceAction(campaignId, character.id)
  const values = character.character_resources
  const [goldOpen, setGoldOpen] = useState(false)
  const goldButton = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (resource.error) onError(resource.error.message === 'stale' ? 'stale' : 'unavailable')
  }, [resource.error, onError])
  const limit = (field: LedgerField | 'exhaustion') => (field === 'gold' ? MAX_GP : 2147483647)
  const send = (field: LedgerField | 'exhaustion', change: (current: number) => number) =>
    resource.apply((current) => {
      onError(null)
      return { [field]: Math.min(limit(field), Math.max(0, change(current[field]))) }
    })
  const step = (field: LedgerField | 'exhaustion') => (delta: number) => {
    const next = values[field] + delta
    if (next < 0 || next > limit(field)) return
    send(field, (value) => value + delta)
  }
  const stepper = (field: 'water_units' | 'rations' | 'exhaustion') => {
    const label = t(`characters.${field}`)
    return (
      <span className="party-counter-steps">
        <StepButton
          delta={-1}
          label={`${t('characters.decrease', { field: label })} · ${character.name}`}
          disabled={values[field] <= 0}
          step={step(field)}
        />
        <span className="party-counter-value">{values[field].toLocaleString(i18n.language)}</span>
        <StepButton
          delta={1}
          label={`${t('characters.increase', { field: label })} · ${character.name}`}
          disabled={values[field] >= limit(field)}
          step={step(field)}
        />
      </span>
    )
  }
  const exhaustion = values.exhaustion
  const gold = formatGp(values.gold, i18n.language)
  return (
    <>
      <dl className="party-counters">
        {lineFields.map(({ field, icon: Icon, short }) => (
          <div key={field} className="party-counter" data-kind={field}>
            <dt>
              <Icon size={16} aria-hidden="true" />
              {t(short)}
            </dt>
            <dd>
              {field === 'gold' ? (
                // The value and its pencil key are one control, aligned with the steppers.
                <button
                  ref={goldButton}
                  type="button"
                  className="party-counter-gold"
                  aria-label={t('catalogue.editGold', { name: character.name, value: gold })}
                  onClick={() => setGoldOpen(true)}
                >
                  <span className="party-counter-value">{gold}</span>
                  <span className="party-counter-key" aria-hidden="true">
                    <Pencil size={16} />
                  </span>
                </button>
              ) : (
                stepper(field)
              )}
            </dd>
          </div>
        ))}
        <div className="party-counter" data-kind="exhaustion">
          <dt>
            <TiredEyeGlyph size={18} aria-hidden="true" />
            {t('characters.exhaustion')}
            {exhaustion <= exhaustionLevels && (
              <span className="party-counter-of">
                {exhaustion}/{exhaustionLevels}
              </span>
            )}
          </dt>
          <dd>
            {exhaustion <= exhaustionLevels ? (
              <div
                className="exhaustion-pips"
                role="group"
                aria-label={t('characters.exhaustionLevel', { level: exhaustion })}
              >
                {Array.from({ length: exhaustionLevels }, (_, index) => {
                  const level = index + 1
                  const filled = level <= exhaustion
                  // Pressing the current top level steps down one level; each pip says what it does.
                  const target = level === exhaustion ? level - 1 : level
                  const action = t(
                    target > exhaustion ? 'party.exhaustionUp' : 'party.exhaustionDown',
                    { level: target },
                  )
                  return (
                    <button
                      key={level}
                      type="button"
                      className="exhaustion-pip"
                      data-filled={filled || undefined}
                      // The visible number leads the name (WCAG 2.5.3); the rest says what a tap does.
                      aria-label={`${level} · ${action} · ${character.name}`}
                      title={action}
                      onClick={() => send('exhaustion', () => target)}
                    >
                      <span aria-hidden="true">{level}</span>
                    </button>
                  )
                })}
              </div>
            ) : (
              stepper('exhaustion')
            )}
          </dd>
        </div>
      </dl>
      {goldOpen && (
        <GoldEditor
          character={character}
          onClose={() => {
            setGoldOpen(false)
            requestAnimationFrame(() => goldButton.current?.focus())
          }}
        />
      )}
    </>
  )
}

function StepButton({
  delta,
  label,
  disabled,
  step,
}: {
  delta: 1 | -1
  label: string
  disabled: boolean
  step: (amount: number) => void
}) {
  const { t } = useTranslation()
  // aria-disabled (not native disabled) keeps keyboard focus on the control while the RPC runs.
  const press = useLongPress(
    () => !disabled && step(delta),
    () => !disabled && step(delta * 5),
  )
  return (
    <ActionIcon
      type="button"
      variant="default"
      size={44}
      className="stepper-btn"
      aria-label={label}
      title={t('characters.holdHint')}
      aria-disabled={disabled || undefined}
      data-inert={disabled || undefined}
      {...press}
    >
      {delta < 0 ? <Minus size={18} aria-hidden="true" /> : <Plus size={18} aria-hidden="true" />}
    </ActionIcon>
  )
}

function GoldEditor({ character, onClose }: { character: Character; onClose: () => void }) {
  const { t } = useTranslation()
  const campaign = useCampaign()
  const action = useCharacterAction(campaign.id)
  const [gold, setGold] = useState<number | null>(character.character_resources.gold)
  const [reason, setReason] = useState('')
  const [attempted, setAttempted] = useState(false)
  const errorMessage = useRef<HTMLDivElement>(null)
  const request = useRef(newRequestId())
  const valid = gold !== null && gpAmount.safeParse(gold).success
  // RYT-211: a reason belongs to a change of gold; it is optional and kept in the gold journal.
  const changed = valid && roundGp(gold ?? 0) !== character.character_resources.gold
  useBackToClose(true, () => !action.isPending && onClose())
  return (
    <Modal
      opened
      onClose={() => !action.isPending && onClose()}
      title={t('catalogue.goldTitle', { name: character.name })}
      closeButtonProps={{ 'aria-label': t('action.cancel'), size: 44 }}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault()
          if (!valid || action.isPending) return
          setAttempted(true)
          action.mutate(
            {
              kind: 'resources',
              characterId: character.id,
              values: { ...character.character_resources, gold: roundGp(gold ?? 0) },
              requestId: request.current,
              ...(changed && reason.trim() ? { goldReason: reason.trim() } : {}),
            },
            {
              onSuccess: onClose,
              onError: () => requestAnimationFrame(() => errorMessage.current?.focus()),
            },
          )
        }}
      >
        <Stack>
          <GpInput
            data-autofocus
            label={t('characters.gold')}
            value={gold}
            onChange={setGold}
            max={MAX_GP}
            readOnly={attempted}
          />
          <TextInput
            label={t('gold.reason.optionalLabel')}
            // RYT-254 (Q2): the character's Player reads this reason in their news.
            description={
              <ReasonAudience>
                {t('economy.reasonSeen', { count: 1, name: character.name })}
              </ReasonAudience>
            }
            inputWrapperOrder={['label', 'input', 'description', 'error']}
            maxLength={200}
            value={reason}
            readOnly={attempted}
            onChange={(event) => setReason(event.currentTarget.value)}
          />
          {action.isError && (
            <Alert ref={errorMessage} tabIndex={-1} color="red" role="alert">
              {t(
                action.error.message === 'stale'
                  ? 'characters.stale'
                  : action.error.message === 'cents'
                    ? 'inventory.error.cents'
                    : 'catalogue.operationError',
              )}
            </Alert>
          )}
          <Group justify="flex-end">
            <Button variant="subtle" disabled={action.isPending} onClick={onClose}>
              {t('action.cancel')}
            </Button>
            <Button
              type="submit"
              aria-disabled={action.isPending || undefined}
              aria-busy={action.isPending}
              leftSection={action.isPending ? <Loader size={16} /> : undefined}
              disabled={!valid || action.error?.message === 'stale'}
            >
              {t(attempted ? 'common.retry' : 'characters.saveGold')}
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  )
}
