import { VisuallyHidden } from '@mantine/core'
import { Check, UserRound, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useClassEmblemOf } from '@/features/characters'
import { CharacterPortrait, useCampaignPortraits } from '@/features/inventory'
import type { Answer, NextPerson } from '../domain/next-session'
import './next-session.css'

const words = {
  yes: { me: 'next.going', other: 'next.comes' },
  no: { me: 'next.notGoing', other: 'next.notComes' },
  none: { me: 'next.noAnswer', other: 'next.noAnswer' },
} as const

/** The mark of an answer: a tick, a cross or an empty ring. The word beside it says it. */
export function AnswerMark({ answer }: { answer: Answer | null }) {
  return (
    <span className="next-mark" data-answer={answer ?? 'none'} aria-hidden="true">
      {answer === 'yes' && <Check size={15} strokeWidth={3.6} />}
      {answer === 'no' && <X size={14} strokeWidth={3.4} />}
    </span>
  )
}

/** A person's face: their character's, or the first letter of what they are called. */
export function PersonFace({
  person,
  campaignId,
}: {
  person: Pick<NextPerson, 'character' | 'name' | 'answer'>
  campaignId: string
}) {
  const portraits = useCampaignPortraits(campaignId)
  const emblemOf = useClassEmblemOf()
  const { character, name, answer } = person
  return (
    <span className="next-face" data-answer={answer ?? 'none'} aria-hidden="true">
      <span className="next-face-ring">
        {character ? (
          <CharacterPortrait
            campaignId={campaignId}
            characterId={character.id}
            name={character.name}
            path={portraits.get(character.id) ?? null}
            size={54}
            emblem={emblemOf(character.class_key)}
          />
        ) : (
          <span className="portrait-medallion">
            {name ? (
              <span className="portrait-initials" data-letters={[...name][0]!.toUpperCase()} />
            ) : (
              <UserRound size={26} />
            )}
          </span>
        )}
      </span>
      <AnswerMark answer={answer} />
    </span>
  )
}

/** RYT-263 (F4): the whole table, with name, face and answer, and the notes the others left. */
export function WhoComes({
  people,
  campaignId,
}: {
  people: readonly NextPerson[]
  campaignId: string
}) {
  const { t, i18n } = useTranslation()
  if (people.length === 0) return null
  const rows = people.map((person, at) => ({
    person,
    // Without a character two people may be called the same, or nothing.
    key: person.character?.id ?? `${at}:${person.name ?? ''}`,
    name: person.me ? t('next.you') : (person.character?.name ?? person.name ?? t('next.player')),
    word: t(words[person.answer ?? 'none'][person.me ? 'me' : 'other']),
  }))
  const notes = rows.filter(({ person }) => !person.me && person.note)
  return (
    <div className="next-who">
      <ul className="next-who-faces">
        {rows.map(({ person, key, name, word }) => (
          <li key={key}>
            <VisuallyHidden>{`${name}: ${word.toLocaleLowerCase(i18n.language)}`}</VisuallyHidden>
            <PersonFace person={person} campaignId={campaignId} />
            <span className="next-who-name user-copy" aria-hidden="true">
              {name}
            </span>
            <span
              className="next-who-word"
              data-answer={person.answer ?? 'none'}
              aria-hidden="true"
            >
              {word}
            </span>
          </li>
        ))}
      </ul>
      {notes.length > 0 && (
        <ul className="next-who-notes">
          {notes.map(({ person, key, name }) => (
            <li key={key} className="user-copy">
              {t('next.noteOf', { name, note: person.note })}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
