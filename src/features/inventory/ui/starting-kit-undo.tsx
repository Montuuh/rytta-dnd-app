import { useEffect, useId, useRef, useState } from 'react'
import { Button, Group } from '@mantine/core'
import { useQuery } from '@tanstack/react-query'
import { TriangleAlert, Undo2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/features/auth'
import { newRequestId } from '@/shared/lib/request-id'
import { localizedName } from '@/shared/lib/translations'
import { inventoryQuery, startingKitStatusQuery, useStartingKitUndo } from '../api'
import { kitUnits, type KitUndo, type KitUndoError } from '../domain/starting-kit'
import './starting-kit-undo.css'

/**
 * RYT-247 (S3 A, L5): the DM takes back a character's starting kit, from its Bitácora line or its
 * gold journal row. One confirmation says what goes; the outcome names what came back and what was
 * no longer there, never silently. It is offered only while the server says this account can
 * undo this kit (`can_undo`), so never twice and never to a Player.
 */
export function StartingKitUndo({
  campaignId,
  characterId,
  characterName,
  kitId,
  gold,
  onUndone,
}: {
  campaignId: string
  characterId: string
  characterName: string
  kitId: string
  /** The kit's gold, when the caller knows it (the gold journal does). */
  gold?: number | null
  /** Told when the undo went through, so a caller that hides undone kits keeps this outcome. */
  onUndone?: () => void
}) {
  const { t, i18n } = useTranslation()
  const { state } = useAuth()
  const id = useId()
  const undo = useStartingKitUndo(campaignId)
  const [asking, setAsking] = useState(false)
  const [result, setResult] = useState<KitUndo | null>(null)
  const [error, setError] = useState<KitUndoError | null>(null)
  // One id per undo: a retry after a lost reply gets the first answer instead of a second undo.
  const requestId = useRef<string | null>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const cancel = useRef<HTMLButtonElement>(null)
  const outcome = useRef<HTMLParagraphElement>(null)
  const status = useQuery(startingKitStatusQuery(state.user?.id ?? '', campaignId, characterId))
  const offered = !!status.data?.can_undo && status.data.kit_id === kitId
  const inventory = useQuery({
    ...inventoryQuery(state.user?.id ?? '', campaignId, characterId),
    enabled: asking || result !== null,
  })
  useEffect(() => {
    if (asking) cancel.current?.focus()
  }, [asking])
  useEffect(() => {
    if (result || error === 'undone') outcome.current?.focus()
  }, [result, error])

  const amount = (value: number) =>
    t('economy.gp', {
      value: new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 2 }).format(value),
    })
  const list = (parts: string[]) =>
    new Intl.ListFormat(i18n.language, { type: 'conjunction' }).format(parts)
  const definitions = new Map((inventory.data?.definitions ?? []).map((d) => [d.id, d]))
  const named = (entry: { definition_id: string; qty: number }) => {
    const definition = definitions.get(entry.definition_id)
    const name = definition
      ? localizedName(definition, i18n.language)
      : t('inventory.ledger.unknownItem')
    return entry.qty > 1 ? t('kit.undo.qty', { name, qty: entry.qty }) : name
  }
  const units = inventory.data ? kitUnits(inventory.data.events, kitId) : null
  const confirmText =
    units !== null && gold
      ? t('kit.undo.confirmBoth', {
          name: characterName,
          items: t('kit.undo.objects', { count: units }),
          gold: amount(gold),
        })
      : units !== null
        ? t('kit.undo.confirmItems', {
            name: characterName,
            items: t('kit.undo.objects', { count: units }),
          })
        : gold
          ? t('kit.undo.confirmGold', { name: characterName, gold: amount(gold) })
          : t('kit.undo.confirmAny', { name: characterName })

  const run = async () => {
    if (undo.isPending) return
    requestId.current ??= newRequestId()
    setError(null)
    try {
      const done = await undo.mutateAsync({ characterId, requestId: requestId.current })
      requestId.current = null
      setAsking(false)
      setResult(done)
      onUndone?.()
    } catch (failure) {
      const reason = (failure instanceof Error ? failure.message : 'unavailable') as KitUndoError
      if (reason !== 'unavailable') {
        requestId.current = null
        setAsking(false)
      }
      setError(reason)
    }
  }

  if (result) {
    const backUnits = result.items_back.reduce((sum, entry) => sum + entry.qty, 0)
    const back = [
      backUnits ? t('kit.undo.objects', { count: backUnits }) : null,
      result.gold_back ? amount(result.gold_back) : null,
    ].filter((part): part is string => !!part)
    const short = [
      result.gold_short ? amount(result.gold_short) : null,
      ...result.items_gone.map(named),
    ].filter((part): part is string => !!part)
    return (
      <p ref={outcome} tabIndex={-1} className="kit-undo-outcome" role="status">
        {back.length ? t('kit.undo.back', { list: list(back) }) : t('kit.undo.backNothing')}{' '}
        {short.length
          ? t('kit.undo.short', {
              list: list(short),
              // "Faltan 6 po", "Falta la daga": one part counts as its amount when it is gold.
              count: short.length === 1 && result.gold_short ? result.gold_short : short.length,
            })
          : t('kit.undo.complete')}
      </p>
    )
  }
  if (error === 'undone')
    return (
      <p ref={outcome} tabIndex={-1} className="kit-undo-outcome" role="status">
        {t('kit.error.undone')}
      </p>
    )
  // An outcome said here stays; without one, nothing is offered unless the server allows it.
  if (!offered && !asking) return null
  return (
    <div className="kit-undo">
      {!asking ? (
        <Button
          ref={trigger}
          variant="default"
          className="kit-undo-trigger"
          leftSection={<Undo2 size={16} aria-hidden="true" />}
          aria-label={t('kit.undo.actionNamed', { name: characterName })}
          onClick={() => {
            setError(null)
            setAsking(true)
          }}
        >
          {t('kit.undo.action')}
        </Button>
      ) : (
        <div
          className="kit-undo-ask"
          role="group"
          aria-labelledby={`${id}-ask`}
          onKeyDown={(event) => {
            // Escape steps back from the question without closing the sheet around it.
            if (event.key !== 'Escape' || undo.isPending) return
            event.stopPropagation()
            setAsking(false)
            requestAnimationFrame(() => trigger.current?.focus())
          }}
        >
          <p id={`${id}-ask`} className="kit-undo-question user-copy">
            {confirmText}
          </p>
          <Group gap="xs" className="kit-undo-actions">
            <Button
              ref={cancel}
              // Mantine closes the sheet around on Escape unless the key's target says otherwise.
              data-mantine-stop-propagation="true"
              variant="default"
              aria-disabled={undo.isPending || undefined}
              onClick={() => {
                if (undo.isPending) return
                setAsking(false)
                requestAnimationFrame(() => trigger.current?.focus())
              }}
            >
              {t('action.cancel')}
            </Button>
            <Button
              data-mantine-stop-propagation="true"
              className="danger-solid"
              loading={undo.isPending}
              onClick={() => void run()}
            >
              {t('kit.undo.confirmAction')}
            </Button>
          </Group>
        </div>
      )}
      {error && (
        <p className="kit-undo-error" role="alert">
          <TriangleAlert size={14} aria-hidden="true" />
          {t(error === 'forbidden' ? 'kit.error.forbidden' : 'kit.error.other')}
        </p>
      )}
    </div>
  )
}
