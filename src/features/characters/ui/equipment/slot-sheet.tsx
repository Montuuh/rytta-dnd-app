import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Alert, Button, UnstyledButton, type ButtonProps } from '@mantine/core'
import { ArrowLeft, ChevronDown } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { GlossaryTerm } from '@/features/glossary'
import {
  attunedTo,
  CurseNote,
  displacedBy,
  isSealed,
  ItemPlate,
  ItemThing,
  maxAttuned,
  stackImage,
  stackName,
  Study,
  withoutCurse,
  wornWith,
  type Equipped,
  type EquipmentSlot,
  type ItemDefinition,
  type ItemStack,
  type StudyStep,
  type TrainingKey,
} from '@/features/inventory'
import { localizedDescription, localizedName } from '@/shared/lib/translations'
import { Drawer } from '@/shared/ui/overlays'
import { useHoldSecondTap } from '@/shared/ui/use-second-tap'
import { usePhone } from '@/shared/ui/use-viewport'
import { Waiting } from '@/shared/ui/waiting'
import type { WornNumbers } from '../../domain/equipment-numbers'
import { attunementOf, markOf, penalties } from '../../domain/worn'
import { fitting, type Place } from './places'
import { Gem } from './gems'
import { WearLines } from './wear-lines'
import { useWornText } from './worn-text'
import '@/shared/ui/rows.css'
import './slot-sheet.css'

export type AttuneStep = 'ask' | 'cancel' | 'finish' | 'end'

/** A button that waits without letting the keyboard go: a disabled one would drop it. */
function Act({
  pending,
  onAct,
  ...props
}: Omit<ButtonProps, 'onClick'> & {
  pending: boolean
  onAct: () => void
  'aria-label'?: string
  'data-asks'?: string
}) {
  return (
    <Button {...props} aria-disabled={pending || undefined} onClick={() => !pending && onAct()} />
  )
}

/**
 * RYT-291 (E2): one place of the figure. What is there, what it does and its attunement; then everything of the
 * satchel that goes there, with what each would change before it is chosen. One press changes a piece.
 */
export function SlotSheet({
  place,
  numbers,
  measure,
  stacks,
  definitions,
  canEdit,
  dm,
  pending,
  error,
  training,
  manualAc,
  onWear,
  onTakeOff,
  onAttune,
  onKnow,
  onStudy,
  secret,
  onClose,
}: {
  place: Place
  numbers: WornNumbers
  /** The numbers with other things on. */
  measure: (stacks: ItemStack[]) => WornNumbers
  stacks: ItemStack[]
  definitions: Map<string, ItemDefinition>
  canEdit: boolean
  dm: boolean
  pending: boolean
  error: string | null
  /** The sheet sets the armour class by hand. */
  manualAc: boolean
  /** What the sheet says by hand about training. */
  training: Partial<Record<TrainingKey, boolean>> | undefined
  onWear: (entry: Equipped, slot: EquipmentSlot, away: Equipped[]) => void
  onTakeOff: (entry: Equipped) => void
  /** `instead` is broken first, when three are already in use. */
  onAttune: (entry: Equipped, step: AttuneStep, instead?: ItemDefinition) => void
  onKnow: (key: TrainingKey, known: boolean | null) => void
  /** RYT-293: what its Player does about something unidentified. */
  onStudy: (entry: Equipped, step: StudyStep) => void
  /** RYT-293, the DM: what the piece in this place hides. */
  secret?: (entry: Equipped) => ReactNode
  onClose: () => void
}) {
  const { t, i18n } = useTranslation()
  const nothing = error === t('secret.error.nothingFound')
  const phone = usePhone()
  const readId = useId()
  const { gives, penalty } = useWornText()
  const [reading, setReading] = useState(false)
  // The item that waits for one of the three to be broken.
  const [full, setFull] = useState<{ entry: Equipped; step: AttuneStep } | null>(null)
  const [asked, setAsked] = useState(false)
  if (asked && !pending) setAsked(false)
  // What this person pressed last here: only that moves the keyboard, never what somebody else does meanwhile.
  const acted = useRef<{ id: string; mark: string | null } | null>(null)
  const markNow = (id: string) => attunementOf(stacks, id)
  const [pressed, setPressed] = useState('')
  // What a press leaves under the finger is another thing each time.
  useHoldSecondTap(`${full ? 'full' : 'place'} ${pressed && markNow(pressed)}`)
  const alert = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (error) alert.current?.scrollIntoView({ block: 'nearest' })
  }, [error])
  useEffect(() => {
    const mine = acted.current
    if (pending || !mine) return
    acted.current = null
    const sheet = document.querySelector('.slot-sheet')
    // The sentence that says how the attunement stands takes the keyboard as it changes: one more Enter does
    // nothing. What was pressed may also be gone, and then it goes to the first thing of the sheet.
    const says = sheet?.querySelector<HTMLElement>(`[data-says="${mine.id}"]`)
    if (mine.id && markNow(mine.id) !== mine.mark) says?.focus({ preventScroll: true })
    else if (document.activeElement === document.body)
      (says ?? sheet?.querySelector<HTMLElement>('button'))?.focus({ preventScroll: true })
  })
  const goTo = (next: typeof full) => {
    const from = full
    setFull(next)
    // To what asks for one of the three, and back to the button that asked.
    requestAnimationFrame(() =>
      document
        .querySelector<HTMLElement>(
          next
            ? '.slot-sheet [data-says=""]'
            : `.slot-sheet [data-asks="${from?.entry.definition.id}"]`,
        )
        ?.focus({ preventScroll: true }),
    )
  }
  const current = place === 'carried' ? undefined : numbers.worn.slots.get(place)
  const main = numbers.worn.slots.get('main_hand')
  const held =
    place === 'off_hand' && !current && main?.definition.slot_kind === 'two_hands'
      ? main
      : undefined
  const options = canEdit ? fitting(place, stacks, definitions) : []
  const nameOf = (entry: Equipped) => stackName(entry.stack, entry.definition, i18n.language)
  const attuned = attunedTo(stacks, definitions)
  const know = (key: TrainingKey, known: boolean | null) => {
    acted.current = { id: '', mark: null }
    onKnow(key, known)
  }
  const attune = (entry: Equipped, step: AttuneStep, instead?: ItemDefinition) => {
    acted.current = { id: entry.definition.id, mark: markNow(entry.definition.id) }
    setPressed(entry.definition.id)
    onAttune(entry, step, instead)
  }
  const ask = (entry: Equipped, step: AttuneStep) =>
    attuned.length >= maxAttuned ? goTo({ entry, step }) : attune(entry, step)
  const title = place === 'carried' ? t('worn.slot.carried') : t(`inventory.slot.${place}`)

  const state = (entry: Equipped) => {
    const mark = markOf(stacks, entry)
    if (!mark) return null
    return (
      <p className="slot-attunement" tabIndex={-1} data-says={entry.definition.id}>
        <Gem state={mark} />
        <GlossaryTerm id="rule.attunement">
          {t(
            mark === 'attuned'
              ? 'worn.attune.is'
              : mark === 'pending'
                ? 'worn.attune.waits'
                : mark === 'twin'
                  ? 'worn.attune.twin'
                  : 'worn.attune.needs',
          )}
        </GlossaryTerm>
      </p>
    )
  }
  const attuning = (entry: Equipped) => {
    if (!canEdit || !entry.definition.properties.attunement) return null
    if (markOf(stacks, entry) === 'twin') return null
    const mark = attunementOf(stacks, entry.definition.id)
    const step = mark === null ? 'ask' : mark === 'pending' ? 'cancel' : 'end'
    return (
      <>
        {/* One button for the three steps: the keyboard stays on it as it changes. */}
        <Act
          pending={pending}
          variant={step === 'ask' ? 'filled' : 'default'}
          aria-label={`${t(`worn.attune.${step}`)}: ${nameOf(entry)}`}
          data-asks={entry.definition.id}
          onAct={() => (step === 'ask' ? ask(entry, step) : attune(entry, step))}
        >
          {t(`worn.attune.${step}`)}
        </Act>
        {dm && mark !== 'attuned' && (
          <Act
            pending={pending}
            variant="default"
            aria-label={`${t('worn.attune.now')}: ${nameOf(entry)}`}
            onAct={() => ask(entry, 'finish')}
          >
            {t('worn.attune.now')}
          </Act>
        )}
      </>
    )
  }

  const against = current
    ? penalties(numbers.build, numbers.worn).filter((one) => one.item.id === current.definition.id)
    : []
  const byHand =
    current &&
    (Object.keys(training ?? {}) as TrainingKey[]).find(
      (key) =>
        key ===
        (current.definition.category === 'shield'
          ? 'shield'
          : current.definition.category === 'armor'
            ? current.definition.properties.armorType
            : current.definition.properties.proficiency),
    )
  const whole = current && localizedDescription(current.definition, i18n.language)
  const description = current?.definition.properties.curse ? withoutCurse(whole!) : whole

  return (
    <Drawer
      opened
      onClose={() => (pending ? setAsked(true) : onClose())}
      position={phone ? 'bottom' : 'right'}
      size={phone ? 'auto' : 420}
      title={full ? t('worn.attune.fullTitle') : title}
      closeButtonProps={{
        'aria-label': t('common.close'),
        'aria-disabled': pending || undefined,
        size: 44,
      }}
      classNames={{ body: 'slot-sheet' }}
    >
      {error && !nothing && (
        <Alert color="red" role="alert" ref={alert}>
          {error}
        </Alert>
      )}
      {full ? (
        <>
          <Button
            variant="subtle"
            className="slot-back"
            leftSection={<ArrowLeft size={16} aria-hidden="true" />}
            onClick={() => goTo(null)}
          >
            {t('common.back')}
          </Button>
          <p className="slot-lead" tabIndex={-1} data-says="">
            {t('worn.attune.fullLead', { name: nameOf(full.entry) })}
          </p>
          <ul className="rows">
            {attuned.map((definition) => (
              <li key={definition.id} className="rows-line">
                <UnstyledButton
                  className="rows-press"
                  aria-disabled={pending || undefined}
                  aria-label={t('worn.attune.break', {
                    name: localizedName(definition, i18n.language),
                  })}
                  onClick={() => {
                    if (pending) return
                    setFull(null)
                    attune(full.entry, full.step, definition)
                  }}
                >
                  <span className="rows-face">
                    <ItemThing item={definition} size={48} />
                  </span>
                  <span className="rows-words">
                    <span className="rows-name user-copy">
                      {localizedName(definition, i18n.language)}
                    </span>
                    <span className="rows-note">{gives({ definition }).join(' · ')}</span>
                  </span>
                  <Gem state="attuned" />
                </UnstyledButton>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <>
          {current && (
            <section className="slot-current">
              <div className="slot-plate">
                <ItemPlate
                  item={current.definition}
                  image={stackImage(current.stack, current.definition)}
                  name={nameOf(current)}
                >
                  <h3 className="slot-name user-copy">{nameOf(current)}</h3>
                  <ul className="slot-gives">
                    {isSealed(current.definition) && <li>{t('secret.unidentified')}</li>}
                    {gives(current).map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ul>
                  {state(current)}
                </ItemPlate>
              </div>
              <CurseNote item={current.definition} />
              {against.map((one) => {
                const { what, how } = penalty(one)
                return (
                  <div key={one.kind} className="slot-bad">
                    <p>
                      <strong>{what}</strong>
                      {how && <span>{how}</span>}
                    </p>
                    {canEdit && 'key' in one && (
                      <Act
                        pending={pending}
                        variant="subtle"
                        aria-label={t('worn.knowNamed', { name: nameOf(current) })}
                        onAct={() => know(one.key, true)}
                      >
                        {t('worn.know')}
                      </Act>
                    )}
                  </div>
                )
              })}
              {canEdit && byHand && training?.[byHand] && (
                <div className="slot-bad" data-plain>
                  <p>{t('worn.knownByHand')}</p>
                  <Act pending={pending} variant="subtle" onAct={() => know(byHand, null)}>
                    {t('worn.forget')}
                  </Act>
                </div>
              )}
              {canEdit && (
                <Study
                  dm={dm}
                  item={current.definition}
                  stack={current.stack}
                  name={nameOf(current)}
                  pending={pending}
                  nothing={nothing}
                  onStep={(step) => onStudy(current, step)}
                />
              )}
              {secret?.(current)}
              {canEdit && (
                <div className="slot-acts">
                  {attuning(current)}
                  <Act
                    pending={pending}
                    variant="default"
                    aria-label={t('worn.takeOffNamed', { name: nameOf(current) })}
                    onAct={() => onTakeOff(current)}
                  >
                    {t('worn.takeOff')}
                  </Act>
                </div>
              )}
              {description && (
                <div className="slot-read">
                  <UnstyledButton
                    className="slot-read-key"
                    aria-expanded={reading}
                    aria-controls={readId}
                    onClick={() => setReading(!reading)}
                  >
                    {t('worn.read')}
                    <ChevronDown size={18} aria-hidden="true" />
                  </UnstyledButton>
                  <p id={readId} hidden={!reading} className="user-copy preserve-lines">
                    {description}
                  </p>
                </div>
              )}
            </section>
          )}
          {place === 'carried' && <p className="slot-lead">{t('worn.noSlot')}</p>}
          {held && (
            <p className="slot-lead">
              {t('worn.heldByBoth', {
                name: stackName(held.stack, held.definition, i18n.language),
              })}
            </p>
          )}
          {options.length > 0 && (
            <section>
              {place !== 'carried' && (
                <h3 className="slot-title">{t(current || held ? 'worn.change' : 'worn.inBag')}</h3>
              )}
              <ul className="rows">
                {options.map((entry) => {
                  const { definition, stack } = entry
                  const face = (
                    <span className="rows-face">
                      <ItemThing
                        item={definition}
                        image={stackImage(stack, definition)}
                        size={48}
                      />
                    </span>
                  )
                  if (place === 'carried')
                    return (
                      <li key={stack.id} className="rows-line slot-carried">
                        {face}
                        <div className="rows-words">
                          <span className="rows-name user-copy">{nameOf(entry)}</span>
                          <span className="rows-note">{gives(entry).join(' · ')}</span>
                          {state(entry)}
                        </div>
                        <div className="slot-acts">{attuning(entry)}</div>
                      </li>
                    )
                  const away = displacedBy(definition.slot_kind, place, numbers.worn.slots)
                  const other = away.filter((one) => one.stack.equipped_slot !== place)
                  const after = measure(wornWith(stacks, definitions, stack, place))
                  const mark = definition.properties.attunement
                    ? attunementOf(stacks, definition.id)
                    : 'attuned'
                  const twin =
                    Boolean(definition.properties.attunement) &&
                    mark === 'attuned' &&
                    [...numbers.worn.slots.values()].some(
                      (one) => one.definition.id === definition.id && !away.includes(one),
                    )
                  return (
                    <li key={stack.id} className="rows-line">
                      <UnstyledButton
                        className="rows-press"
                        aria-disabled={pending || undefined}
                        onClick={() => !pending && onWear(entry, place, away)}
                      >
                        {face}
                        <span className="rows-words">
                          <span className="rows-name user-copy">{nameOf(entry)}</span>
                          {isSealed(definition) && (
                            <span className="rows-note">{t('secret.unidentified')}</span>
                          )}
                          <WearLines
                            definition={definition}
                            before={numbers}
                            after={after}
                            away={other.map((one) => one.definition)}
                            manualAc={manualAc}
                            attunement={twin ? 'twin' : mark === 'attuned' ? 'works' : 'waits'}
                          />
                        </span>
                      </UnstyledButton>
                    </li>
                  )
                })}
              </ul>
            </section>
          )}
          {canEdit && options.length === 0 && place !== 'carried' && !held && (
            <p className="slot-lead">{t(current ? 'worn.noneFits' : 'inventory.socket.nothing')}</p>
          )}
          {!canEdit && !current && place !== 'carried' && !held && (
            <p className="slot-lead">{t('worn.nothing')}</p>
          )}
        </>
      )}
      {pending && <Waiting asked={asked} />}
    </Drawer>
  )
}
