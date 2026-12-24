import { useId, type ReactNode } from 'react'
import { Button, UnstyledButton } from '@mantine/core'
import { useQuery } from '@tanstack/react-query'
import { Check } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/features/auth'
import { packImageOptions } from '@/shared/api/pack-images'
import { paintingUrl } from '@/shared/lib/paintings'
import { classThemeIds } from '@/shared/theme/class-themes'
import { artUrl, itemPaintingUrl } from '@/shared/ui/art-url'
import { usePackImagePath } from '@/shared/ui/pack-images-context'
import { SackIcon } from '@/shared/ui/sack-icon'
import { usePicture } from '@/shared/ui/use-picture'
import { toggled, type LootPerson } from '../domain/loot-lines'
import { CharacterPortrait } from './portrait'
import './destinations.css'

const face = 52

/** The group's sack: where what is for everybody goes. */
function Sack() {
  const painting = usePicture(itemPaintingUrl('sack'), artUrl('items/thumbs/gear'))
  return (
    <span className="dest-art dest-sack" aria-hidden="true">
      {painting.src ? (
        <img
          src={painting.src}
          alt=""
          width={face}
          height={face}
          decoding="async"
          draggable={false}
          onError={painting.onError}
        />
      ) : (
        <SackIcon size={24} strokeWidth={1.6} />
      )}
    </span>
  )
}

type Emblem = { thumb: string; full: string } | null
/** A character's face. The name under it says who, so it is not read twice. */
function Face({
  campaignId,
  person,
  emblem,
}: {
  campaignId: string
  person: { id: string; name: string; portraitPath: string | null }
  emblem: Emblem
}) {
  return (
    <span className="dest-art" aria-hidden="true">
      <CharacterPortrait
        campaignId={campaignId}
        characterId={person.id}
        name={person.name}
        path={person.portraitPath}
        size={face}
        emblem={emblem}
      />
    </span>
  )
}

const painted: ReadonlySet<string> = new Set(
  classThemeIds.filter((id) => id !== 'default' && id !== 'parchment'),
)
/** What a face wears until there is a portrait: the class of the campaign's pack, else the SRD's. */
function PersonFace({ campaignId, person }: { campaignId: string; person: LootPerson }) {
  const { state } = useAuth()
  const key = person.classKey
  const pack = useQuery(packImageOptions(state.user?.id, usePackImagePath('class', key)))
  const url = pack.data ?? (key && painted.has(key) ? paintingUrl(`classes/thumbs/${key}`) : null)
  return (
    <Face campaignId={campaignId} person={person} emblem={url ? { thumb: url, full: url } : null} />
  )
}

/** Names break between words only: one word too long for its column is smaller, or ends in "…". */
const fitOf = (name: string) => {
  const longest = Math.max(...name.split(/\s+/).map((word) => word.length))
  return longest > 10 ? 'cut' : longest > 7 ? 'small' : undefined
}

function Inside({
  art,
  name,
  away,
  chosen,
}: {
  art: ReactNode
  name: string
  away?: boolean
  chosen: boolean
}) {
  const { t } = useTranslation()
  return (
    <>
      <span className="dest-face">
        {art}
        {chosen && (
          <span className="dest-tick" aria-hidden="true">
            <Check size={14} strokeWidth={3.6} />
          </span>
        )}
      </span>
      <span className="dest-name" data-fit={fitOf(name)} title={name}>
        {name}
      </span>
      {away && <small> {t('loot.away')}</small>}
    </>
  )
}

/**
 * RYT-265 (G7, G8): where one thing goes. The sack stands for nobody in particular, so taking the
 * last face away marks it again: there is always a destination.
 */
export function Destinations({
  campaignId,
  people,
  value,
  label,
  onChange,
}: {
  campaignId: string
  people: readonly LootPerson[]
  value: readonly string[]
  label: string
  onChange: (next: string[]) => void
}) {
  const { t } = useTranslation()
  const all = people.length > 0 && people.every((person) => value.includes(person.id))
  const gone = value.filter((id) => !people.some((person) => person.id === id))
  return (
    <div className="dest-row" role="group" aria-label={label}>
      <div className="dest-first">
        <UnstyledButton
          className="dest"
          aria-pressed={value.length === 0}
          onClick={() => value.length > 0 && onChange([])}
        >
          <Inside art={<Sack />} name={t('loot.toStash')} chosen={value.length === 0} />
        </UnstyledButton>
        {people.length > 3 && (
          <UnstyledButton
            className="quiet-link dest-all"
            aria-pressed={all}
            onClick={() => onChange(all ? [] : people.map((person) => person.id))}
          >
            {t('loot.all')}
          </UnstyledButton>
        )}
      </div>
      <span className="dest-rule" aria-hidden="true" />
      <div className="dest-faces">
        {people.map((person) => (
          <UnstyledButton
            key={person.id}
            className="dest"
            data-away={person.away || undefined}
            aria-pressed={value.includes(person.id)}
            onClick={() => onChange(toggled(value, person.id))}
          >
            <Inside
              art={<PersonFace campaignId={campaignId} person={person} />}
              name={person.name}
              away={person.away}
              chosen={value.includes(person.id)}
            />
          </UnstyledButton>
        ))}
        {gone.map((id) => (
          <Button
            key={id}
            variant="default"
            className="dest-gone"
            onClick={() => onChange(value.filter((other) => other !== id))}
          >
            {t('loot.removeMissing')}
          </Button>
        ))}
      </div>
    </div>
  )
}

function Choice({
  group,
  chosen,
  away,
  onChoose,
  children,
}: {
  group: string
  chosen: boolean
  away?: boolean
  onChoose: () => void
  children: ReactNode
}) {
  return (
    <label className="dest" data-on={chosen || undefined} data-away={away || undefined}>
      <input
        type="radio"
        className="visually-hidden"
        name={group}
        checked={chosen}
        onChange={onChoose}
      />
      {children}
    </label>
  )
}

export const toStash = 'stash'
/** One destination for one gift: the stash or one person. Nothing is chosen for the DM. */
export function OneDestination({
  campaignId,
  people,
  value,
  label,
  disabled,
  onChange,
}: {
  campaignId: string
  people: readonly LootPerson[]
  /** A character, `toStash`, or nobody yet. */
  value: string | null
  label: string
  disabled?: boolean
  onChange: (next: string) => void
}) {
  const { t } = useTranslation()
  const group = useId()
  return (
    <fieldset className="dest-choice" disabled={disabled}>
      <legend>{label}</legend>
      <div className="dest-row">
        <div className="dest-first">
          <Choice group={group} chosen={value === toStash} onChoose={() => onChange(toStash)}>
            <Inside art={<Sack />} name={t('loot.toStash')} chosen={value === toStash} />
          </Choice>
        </div>
        <span className="dest-rule" aria-hidden="true" />
        <div className="dest-faces">
          {people.map((person) => (
            <Choice
              key={person.id}
              group={group}
              chosen={value === person.id}
              away={person.away}
              onChoose={() => onChange(person.id)}
            >
              <Inside
                art={<PersonFace campaignId={campaignId} person={person} />}
                name={person.name}
                away={person.away}
                chosen={value === person.id}
              />
            </Choice>
          ))}
        </div>
      </div>
    </fieldset>
  )
}

/** RYT-265 (G9): who gets the gold of a sale, the seller or the stash. */
export function PayeeChoice({
  campaignId,
  seller,
  emblem,
  toTheStash,
  disabled,
  onChange,
}: {
  campaignId: string
  seller: { id: string; name: string; portraitPath: string | null }
  emblem: Emblem
  toTheStash: boolean
  disabled?: boolean
  onChange: (toTheStash: boolean) => void
}) {
  const { t } = useTranslation()
  const group = useId()
  return (
    <fieldset className="dest-choice dest-payee" disabled={disabled}>
      <legend>{t('sell.payee')}</legend>
      <div className="dest-payees">
        <Choice group={group} chosen={!toTheStash} onChoose={() => onChange(false)}>
          <Inside
            art={<Face campaignId={campaignId} person={seller} emblem={emblem} />}
            name={t('sell.payeeYou')}
            chosen={!toTheStash}
          />
        </Choice>
        <Choice group={group} chosen={toTheStash} onChoose={() => onChange(true)}>
          <Inside art={<Sack />} name={t('sell.payeeStash')} chosen={toTheStash} />
        </Choice>
      </div>
    </fieldset>
  )
}
