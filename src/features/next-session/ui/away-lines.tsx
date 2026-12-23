import { useState, type ReactNode } from 'react'
import { Button, Loader, VisuallyHidden } from '@mantine/core'
import { Undo2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useCampaign } from '@/features/campaigns'
import { useCharacterAction } from '@/features/characters'
import type { NextPerson } from '../domain/next-session'
import type { AwayLine } from '../domain/people'
import { PersonFace } from './who-comes'
import './date-form.css'

/** RYT-263 (F9): who said they are not coming, to leave their character absent in one touch. */
export function AwayLines({
  lines,
  people,
}: {
  lines: readonly AwayLine[]
  /** For their faces. */
  people: readonly NextPerson[]
}): ReactNode {
  if (lines.length === 0) return null
  return (
    <ul className="next-away">
      {lines.map((line) => (
        <Away
          key={line.characterId}
          line={line}
          character={people.find(({ character }) => character?.id === line.characterId)?.character}
        />
      ))}
    </ul>
  )
}

function Away({ line, character }: { line: AwayLine; character?: NextPerson['character'] }) {
  const { t } = useTranslation()
  const campaign = useCampaign()
  const action = useCharacterAction(campaign.id)
  const [said, setSaid] = useState('')
  const [trouble, setTrouble] = useState('')
  const { name } = line
  const away = line.state === 'away'
  // The line turns as soon as the date is read again; the rest of the campaign may take longer.
  const busy =
    action.isPending && action.variables.kind === 'absent' && action.variables.absent !== away
  const press = () => {
    if (action.isPending) return
    const absent = !away
    setSaid('')
    setTrouble('')
    action.mutate(
      { kind: 'absent', characterId: line.characterId, absent },
      {
        onSuccess: () => setSaid(t(absent ? 'next.isAbsent' : 'roster.presentDone', { name })),
        onError: ({ message }) =>
          setTrouble(
            !navigator.onLine
              ? t('next.error.offline')
              : message === 'trading'
                ? t('roster.errorAbsentTrade', { name })
                : message === 'combat'
                  ? t('roster.errorAbsentCombat', { name })
                  : t('roster.errorAbsent'),
          ),
      },
    )
  }
  const label = t(away ? 'centre.waiting.undo' : 'next.leaveAbsent')
  return (
    <li>
      <PersonFace
        campaignId={campaign.id}
        person={{
          character: character ?? { id: line.characterId, name, class_key: null },
          name: null,
          answer: 'no',
        }}
      />
      <span className="next-away-name user-copy">
        {t(away ? 'next.isAbsent' : 'next.notToday', { name })}
      </span>
      {/* One button for both: the keyboard stays on it as it turns into its own undo. */}
      <Button
        variant={away ? 'subtle' : 'default'}
        aria-disabled={busy || undefined}
        leftSection={away ? <Undo2 size={18} aria-hidden="true" /> : undefined}
        rightSection={busy ? <Loader size={16} aria-hidden="true" /> : undefined}
        aria-label={`${label}: ${name}`}
        onClick={press}
      >
        {label}
      </Button>
      {trouble && (
        <p role="alert" className="next-away-error">
          {trouble}
        </p>
      )}
      <VisuallyHidden role="status">{said}</VisuallyHidden>
    </li>
  )
}
