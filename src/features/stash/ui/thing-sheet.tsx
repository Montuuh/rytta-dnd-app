import { useId, useState, type ComponentProps, type ReactNode } from 'react'
import { Button, UnstyledButton } from '@mantine/core'
import { Check, ChevronDown, Trash2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { WearPreview } from '@/features/characters'
import { slotsFor, Stepper, type InventoryPage } from '@/features/inventory'
import { localizedName } from '@/shared/lib/translations'
import type { StashWriter } from '../api'
import type { Stash, StashPerson } from '../domain/stash'
import { thingName, type StashThing } from '../domain/things'
import { Face, PersonName } from './face'
import { ActButton, StashSheet, WriteFailure } from './parts'
import { useKept } from './use-kept'

const takeFocus = (button: HTMLButtonElement | null) => button?.focus()

export type ReadoutPart = ComponentProps<
  NonNullable<ComponentProps<typeof InventoryPage>['stash']>['View']
>['Readout']

/**
 * RYT-265 (G4, G5): one thing of the stash. A Player takes it for their character; the DM gives it
 * to anybody or takes it out of the game. It follows what the others do while it is open.
 */
export function ThingSheet({
  campaignId,
  thing: thingNow,
  gone,
  went,
  stash: stashNow,
  acts,
  why,
  writer,
  Readout,
  onTake,
  onGive,
  onRemove,
  onClose,
}: {
  campaignId: string
  /** As it is now, or as it was last when `gone`. */
  thing: StashThing
  gone: boolean
  /** Where it went, in words, when it is `gone`. */
  went: string
  stash: Stash
  acts: boolean
  /** Why the reader cannot take it, when there is something to say. */
  why: string | null
  writer: StashWriter
  Readout: ReadoutPart
  /** `wear`: one of them, and puts it on (RYT-292). */
  onTake: (amount: number, wear?: boolean) => void
  onGive: (amount: number, person: StashPerson) => void
  onRemove: (amount: number) => void
  onClose: () => void
}) {
  const { t, i18n } = useTranslation()
  const id = useId()
  const thing = useKept(thingNow, writer.held)
  const stash = useKept(stashNow, writer.held)
  const [wanted, setWanted] = useState<number | null>(1)
  const [chosen, setChosen] = useState<string | null>(null)
  const [removing, setRemoving] = useState(false)
  // Which of the two ways of taking it was pressed: its button is the one that waits.
  const [wearing, setWearing] = useState(false)
  // Somebody took part of it while it was open: said once, beside the amount that came down.
  const [seen, setSeen] = useState(thing.quantity)
  const [fewer, setFewer] = useState(false)
  if (seen !== thing.quantity) {
    setSeen(thing.quantity)
    setFewer(thing.quantity < seen)
  }
  const total = thing.quantity
  const amount = Math.min(wanted ?? 1, total)
  const name = thingName(thing, i18n.language)
  const original = localizedName(thing.definition, i18n.language)
  const person = stash.people.find((entry) => entry.character_id === chosen)
  const over = gone && !writer.held
  const wearable = slotsFor(thing.definition.slot_kind).length > 0
  const stepper = total > 1 && (
    <Stepper
      label={t('stash.amount')}
      hideLabel
      min={1}
      max={total}
      required
      longPress
      disabled={writer.held}
      value={amount}
      onChange={setWanted}
    />
  )
  return (
    <StashSheet
      title={<span className="user-copy">{name}</span>}
      busy={writer.pending}
      content={over ? 'over' : removing ? 'removing' : 'thing'}
      onClose={onClose}
    >
      <div className="stash-readout">
        <Readout
          item={thing.definition}
          image={thing.image_path}
          value={stash.dm}
          head={
            <div className="stash-there">
              {/* What is left is said once: here, in place of how many there were. */}
              <p className="stash-there-count" role="status">
                {fewer && !over && !writer.held
                  ? t('stash.only', { count: total })
                  : t('stash.there', { n: over ? 0 : total })}
              </p>
              {name !== original && <p className="stash-there-real user-copy">{original}</p>}
            </div>
          }
        />
        {thing.notes && <p className="stash-note user-copy preserve-lines">{thing.notes}</p>}
      </div>
      {over ? (
        <>
          <p role="status" className="stash-line stash-line-strong user-copy">
            {went}
          </p>
          <Button variant="default" ref={takeFocus} onClick={onClose}>
            {t('common.close')}
          </Button>
        </>
      ) : (
        <>
          <WriteFailure writer={writer} />
          {acts && !stash.dm && wearable && stash.me && (
            <WearPreview
              campaignId={campaignId}
              characterId={stash.me.character_id}
              definition={thing.definition}
            />
          )}
          {acts && !stash.dm && (
            <div className="stash-act">
              {wearable && !(writer.held && !wearing) && (
                <ActButton
                  writer={writer}
                  kind="take"
                  busy={t('stash.taking')}
                  className="stash-act-main stash-act-wear"
                  onAct={() => {
                    setWearing(true)
                    onTake(1, true)
                  }}
                >
                  {t(total > 1 ? 'stash.takeOneAndWear' : 'stash.takeAndWear')}
                </ActButton>
              )}
              {stepper}
              {!(writer.held && wearing) && (
                <ActButton
                  writer={writer}
                  kind="take"
                  variant={wearable ? 'default' : 'filled'}
                  busy={t('stash.taking')}
                  className="stash-act-main"
                  onAct={() => {
                    setWearing(false)
                    onTake(amount)
                  }}
                >
                  {total > 1 ? t('stash.takeSome', { n: amount, total }) : t('stash.take')}
                </ActButton>
              )}
            </div>
          )}
          {!acts && why && <p className="stash-line user-copy">{why}</p>}
          {acts && stash.dm && (
            <>
              {stash.people.length > 0 && (
                <>
                  <fieldset className="stash-people">
                    <legend>{t('stash.giveTo')}</legend>
                    <div className="stash-people-faces">
                      {stash.people.map((entry) => (
                        <PersonChoice
                          key={entry.character_id}
                          campaignId={campaignId}
                          person={entry}
                          group={`${id}-who`}
                          chosen={entry.character_id === chosen}
                          disabled={writer.held}
                          onChoose={() => setChosen(entry.character_id)}
                        />
                      ))}
                    </div>
                  </fieldset>
                  {!person && (
                    <p id={`${id}-why`} className="stash-line">
                      {t('stash.chooseWho')}
                    </p>
                  )}
                </>
              )}
              <div className="stash-act">
                {stepper}
                {stash.people.length > 0 && (
                  <ActButton
                    writer={writer}
                    kind="take"
                    busy={t('stash.giving')}
                    blocked={!person}
                    describedBy={person ? undefined : `${id}-why`}
                    className="stash-act-main"
                    onAct={() => person && onGive(amount, person)}
                  >
                    {person
                      ? total > 1
                        ? t('stash.giveNamed', { n: amount, name: person.name })
                        : t('stash.giveOneNamed', { name: person.name })
                      : total > 1
                        ? t('stash.give', { n: amount })
                        : t('stash.giveOne')}
                  </ActButton>
                )}
              </div>
              <div className="stash-remove">
                <UnstyledButton
                  className="item-card-disclosure"
                  aria-expanded={removing}
                  aria-controls={`${id}-remove`}
                  aria-disabled={writer.held || undefined}
                  onClick={() => !writer.held && setRemoving(!removing)}
                >
                  <Trash2 size={18} aria-hidden="true" />
                  <span className="item-card-disclosure-word">{t('stash.remove')}</span>
                  <ChevronDown size={18} aria-hidden="true" className="item-card-chevron" />
                </UnstyledButton>
                <div id={`${id}-remove`} hidden={!removing} className="item-card-discard-body">
                  <p className="stash-line">{t('stash.removeAsk', { n: amount })}</p>
                  <ActButton
                    writer={writer}
                    kind="remove"
                    busy={t('stash.removing')}
                    variant="outline"
                    color="red"
                    onAct={() => onRemove(amount)}
                  >
                    {t('stash.removeSome', { n: amount })}
                  </ActButton>
                </div>
              </div>
            </>
          )}
        </>
      )}
    </StashSheet>
  )
}

function PersonChoice({
  campaignId,
  person,
  group,
  chosen,
  disabled,
  onChoose,
}: {
  campaignId: string
  person: StashPerson
  group: string
  chosen: boolean
  disabled: boolean
  onChoose: () => void
}) {
  const { t } = useTranslation()
  const away = !person.here && person.user_id !== null
  return (
    <label className="stash-person" data-on={chosen || undefined} data-away={away || undefined}>
      <input
        type="radio"
        className="visually-hidden"
        name={group}
        checked={chosen}
        disabled={disabled}
        onChange={onChoose}
      />
      <Face campaignId={campaignId} person={person} size={56}>
        {chosen && <Tick />}
      </Face>
      <PersonName>{person.name}</PersonName>
      {away && <small>{t('stash.away')}</small>}
    </label>
  )
}

export const Tick = (): ReactNode => (
  <span className="stash-tick">
    <Check size={14} strokeWidth={3.6} />
  </span>
)
