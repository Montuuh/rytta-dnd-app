import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/features/auth'
import { showsData, StaleLine } from '@/features/campaigns'
import {
  inTruth,
  inventoryQuery,
  layersOf,
  SecretLayers,
  SheetAttacks,
  stackName,
  useInventoryAction,
  weaponMasters,
  type Equipped,
  type EquipmentSlot,
  type ItemDefinition,
  type ItemStack,
  type StudyStep,
  type TrainingKey,
} from '@/features/inventory'
import { localizedName } from '@/shared/lib/translations'
import { focusWhenReady } from '@/shared/ui/focus-when-ready'
import { LoadError } from '@/shared/ui/load-error'
import { sheetQuery, useTraining } from '../../api'
import { numberChanges, wornNumbers, type WornNumbers } from '../../domain/equipment-numbers'
import { Changes } from './changes'
import { Figure } from './figure'
import type { Place } from './places'
import { NumberStrip } from './number-strip'
import { SlotSheet, type AttuneStep } from './slot-sheet'
import { useWornText } from './worn-text'
import { WornList } from './worn-list'
import './equipment-view.css'

/** An attunement ended for another that could not begin. */
class Halfway extends Error {}
const reason = (failure: unknown) => (failure instanceof Error ? failure.message : '')

/**
 * RYT-291: what a character wears, where the inventory and the sheet show it: the figure with its places, the
 * numbers as they stand, the attacks and what each thing gives. Reads the same sheet and the same satchel as both.
 */
export function EquipmentView({
  campaignId,
  characterId,
  canEdit,
  dm,
  onPlaceOpen,
}: {
  campaignId: string
  characterId: string
  canEdit: boolean
  /** Acts as the DM: completes an attunement without a rest. */
  dm: boolean
  /** A place opened or closed over it, for the sheet under both (Escape closes one at a time). */
  onPlaceOpen?: (open: boolean) => void
}) {
  const { t, i18n } = useTranslation()
  const { state } = useAuth()
  const userId = state.user!.id
  const inventory = useQuery(inventoryQuery(userId, campaignId, characterId))
  const sheet = useQuery(sheetQuery(userId, campaignId, characterId))
  const action = useInventoryAction(campaignId)
  const training = useTraining(campaignId, characterId)
  const { names, number } = useWornText()
  const [place, setPlace] = useState<Place | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  // From the press to the last answer, also between the two halves of an exchange.
  const [busy, setBusy] = useState(false)
  // How the numbers were before the last change, to say what it did.
  const [before, setBefore] = useState<WornNumbers | null>(null)
  const opener = useRef<HTMLElement | null>(null)
  useEffect(() => {
    if (!notice) return
    const id = window.setTimeout(() => setNotice(null), 8000)
    return () => window.clearTimeout(id)
  }, [notice])

  const stacks = inventory.data?.stacks
  const definitions = useMemo(
    () => new Map((inventory.data?.definitions ?? []).map((d) => [d.id, d])),
    [inventory.data?.definitions],
  )
  const row = sheet.data?.sheet
  const build = row?.build
  const measure = useCallback(
    (worn: ItemStack[]) =>
      row && build
        ? wornNumbers(
            {
              build,
              level: row.level,
              maxHp: row.max_hp,
              equipmentHp: row.equipment_hp,
            },
            worn,
            definitions,
            {
              nameOf: (entry) => stackName(entry.stack, entry.definition, i18n.language),
              unarmedName: t('inventory.attacks.unarmed'),
            },
          )
        : null,
    [row, build, definitions, i18n.language, t],
  )
  const numbers = useMemo(() => (stacks ? measure(stacks) : null), [measure, stacks])

  const failed = [inventory, sheet].find((query) => !showsData(query) && query.isError)
  if (failed) return <LoadError error={failed.error} onRetry={() => void failed.refetch()} />
  // A character whose sheet is not begun has no scores to count with.
  if (sheet.data && inventory.data && !build) return <p>{t('worn.noSheet')}</p>
  if (!row || !build || !stacks || !numbers) return <p role="status">{t('common.loading')}</p>

  const open = (next: Place, target: HTMLElement) => {
    opener.current = target
    setError(null)
    setBefore(null)
    setPlace(next)
    onPlaceOpen?.(true)
  }
  const close = () => {
    setPlace(null)
    onPlaceOpen?.(false)
    setError(null)
    // What opened it may have gone with what was done: its place in the figure is always there.
    const from = place
    focusWhenReady(
      () =>
        opener.current?.isConnected
          ? opener.current
          : document.querySelector<HTMLElement>(`.figure-place[data-slot='${from}'] button`),
      { preventScroll: true },
    )
  }
  const errorText = (code: string) =>
    t(
      (
        {
          stale: 'inventory.error.stale',
          occupied: 'inventory.error.occupied',
          insufficient: 'inventory.error.insufficient',
          forbidden: 'inventory.error.forbidden',
          attunementFull: 'worn.error.full',
          cursed: 'secret.error.cursed',
          nothingFound: 'secret.error.nothingFound',
          curseText: 'secret.error.curseText',
        } as const
      )[code as 'stale'] ?? 'inventory.error.unavailable',
    )
  /** One change: its words when it is done, its reason when it is not. */
  const act = async (run: () => Promise<unknown>, done: string, then?: () => void) => {
    setError(null)
    setNotice(null)
    setBusy(true)
    const was = numbers
    try {
      await run()
      setBefore(was)
      setNotice(done)
      then?.()
    } catch (failure) {
      setError(failure instanceof Halfway ? failure.message : errorText(reason(failure)))
    } finally {
      setBusy(false)
    }
  }
  const nameOf = (entry: Equipped) => stackName(entry.stack, entry.definition, i18n.language)
  const wear = (entry: Equipped, slot: EquipmentSlot, away: Equipped[]) =>
    act(
      () =>
        action.mutateAsync({
          kind: 'wear',
          itemId: entry.stack.id,
          expectedRevision: entry.stack.revision,
          slot,
        }),
      away.length > 0
        ? t('worn.doneAway', {
            name: nameOf(entry),
            names: names(away.map((one) => one.definition)),
          })
        : t('worn.done', { name: nameOf(entry) }),
      close,
    )
  const takeOff = (entry: Equipped) =>
    act(
      () =>
        action.mutateAsync({
          kind: 'unequip',
          itemId: entry.stack.id,
          expectedRevision: entry.stack.revision,
        }),
      t('inventory.unequipped', { name: nameOf(entry) }),
      close,
    )
  const attune = (entry: Equipped, step: AttuneStep, instead?: ItemDefinition) => {
    const name = nameOf(entry)
    const gone = instead ? names([instead]) : ''
    return act(
      async () => {
        const other =
          instead &&
          stacks.find((stack) => stack.definition_id === instead.id && stack.quantity > 0)
        if (other)
          await action.mutateAsync({
            kind: 'attune',
            itemId: other.id,
            expectedRevision: other.revision,
            step: 'end',
          })
        try {
          await action.mutateAsync({
            kind: 'attune',
            itemId: entry.stack.id,
            expectedRevision: entry.stack.revision,
            step,
          })
        } catch (failure) {
          // One ended and the other did not begin: both things are said.
          throw other ? new Halfway(t('worn.attune.half', { name, other: gone })) : failure
        }
      },
      t(
        (
          {
            ask: 'worn.attune.asked',
            cancel: 'worn.attune.cancelled',
            finish: 'worn.attune.began',
            end: 'worn.attune.ended',
          } as const
        )[step],
        { name },
      ) + (instead ? ` ${t('worn.attune.ended', { name: gone })}` : ''),
    )
  }
  const unveil = (entry: Equipped, step: StudyStep | 'tell' | 'lift', done: string) =>
    act(
      () =>
        action.mutateAsync({
          kind: 'unveil',
          itemId: entry.stack.id,
          expectedRevision: entry.stack.revision,
          step,
        }),
      done,
      // What was lifted may have come off, and its layers went with it: the keyboard stays in the place.
      () =>
        focusWhenReady(
          () =>
            document.querySelector<HTMLElement>('.secret-layers') ??
            document
              .querySelector('.slot-sheet')
              ?.closest('[role="dialog"]')
              ?.querySelector<HTMLElement>('button'),
          // The place stays open: nothing is leaving, and whoever moves on is let go.
          { leaving: null },
        ),
    )
  const study = (entry: Equipped, step: StudyStep) =>
    unveil(
      entry,
      step,
      step === 'sip'
        ? ''
        : t(step === 'study' ? 'secret.studyAsked' : 'worn.attune.cancelled', {
            name: nameOf(entry),
          }),
    )
  const secret = (entry: Equipped) => {
    const { definition, stack } = entry
    const told = layersOf(definition, definitions)[1] ?? definition
    return (
      <Suspense fallback={null}>
        <SecretLayers
          key={stack.id}
          campaignId={campaignId}
          definition={definition}
          definitions={definitions}
          attuned={stack.attunement === 'attuned'}
          worn={stack.equipped_slot !== null}
          pending={busy}
          error={error}
          onStep={(step) =>
            void unveil(
              entry,
              step,
              t(step === 'tell' ? 'secret.dm.told' : 'secret.dm.lifted', {
                name: localizedName(told, i18n.language),
              }),
            )
          }
          onHide={(face, done) =>
            void act(
              () =>
                action.mutateAsync({
                  kind: 'hide',
                  itemId: stack.id,
                  expectedRevision: stack.revision,
                  face,
                }),
              t('secret.dm.hidden', { name: localizedName(face, i18n.language) }),
              done,
            )
          }
        />
      </Suspense>
    )
  }
  const know = (key: TrainingKey, known: boolean | null) =>
    act(() => training.mutateAsync({ key, known }), t('worn.known'))

  const manual = build.acOverride
  // RYT-293 (I2): what its Player does not know counts for nobody, and the DM reads beside it what it would.
  const truth = dm && stacks.some((stack) => definitions.get(stack.definition_id)?.hidden)
  const hidden = truth
    ? numberChanges(numbers, measure(inTruth(stacks, definitions)) ?? numbers)
    : []
  const changes = before ? numberChanges(before, numbers) : []
  return (
    <div className="equipment">
      <StaleLine queries={[inventory, sheet]} />
      {/* The numbers that changed are struck out under the figure: who listens hears them here. */}
      <div aria-live="polite" className="visually-hidden-live">
        {notice &&
          [
            notice,
            ...changes
              .filter((change) => !(manual !== null && change.key === 'ac'))
              .map((change) => `${t('worn.number.change', number(change))}.`),
          ].join(' ')}
      </div>
      <div className="equipment-figure">
        <NumberStrip numbers={numbers} ac={manual ?? undefined} changes={changes} />
        {manual !== null && <p className="equipment-manual">{t('worn.manualAc')}</p>}
        {hidden.length > 0 && (
          <p className="equipment-manual">
            {t('secret.dm.withHidden')} <Changes changes={hidden} />
          </p>
        )}
        <Figure
          numbers={numbers}
          stacks={stacks}
          definitions={definitions}
          portrait={row.portrait_path}
          disabled={!canEdit}
          onOpen={open}
        />
        {notice && (
          <p className="equipment-notice" aria-hidden="true">
            {notice}
          </p>
        )}
      </div>
      <div className="equipment-words">
        <section>
          <h2>{t('worn.gives')}</h2>
          <WornList numbers={numbers} stacks={stacks} onOpen={open} />
        </section>
        <section>
          <h2>{t('inventory.attacks.title')}</h2>
          <SheetAttacks lines={numbers.attacks} mastery={weaponMasters.has(build.classKey)} />
        </section>
      </div>
      {place && (
        <SlotSheet
          key={place}
          place={place}
          numbers={numbers}
          measure={(worn) => measure(worn) ?? numbers}
          stacks={stacks}
          definitions={definitions}
          canEdit={canEdit}
          dm={dm}
          pending={busy}
          error={error}
          training={build.training}
          manualAc={manual !== null}
          onWear={(...args) => void wear(...args)}
          onTakeOff={(entry) => void takeOff(entry)}
          onAttune={(...args) => void attune(...args)}
          onKnow={(...args) => void know(...args)}
          onStudy={(entry, step) => void study(entry, step)}
          secret={dm ? secret : undefined}
          onClose={close}
        />
      )}
    </div>
  )
}
