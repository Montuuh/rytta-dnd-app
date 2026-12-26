import { useState } from 'react'
import { Button } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import type { Character } from '../domain/character'
import { CreationChooser } from './creation/chooser'
import { ScrollGlyph } from '@/shared/ui/glyphs/drawings/scroll'

/** A sheet still being made: the note and the one way forward. The character exists, so it
 * reuses the roster's keys (unfinished sheet, finish sheet) whether it is blank or started. */
export function SheetDraft({
  character,
  started,
  path,
  quiet = false,
}: {
  character: Character
  /** The sheet already has a class: it goes on in the full wizard. */
  started: boolean
  path: string
  /** In a list, where every line may offer it, or while another action of the page comes first. */
  quiet?: boolean
}) {
  const { t } = useTranslation()
  const [chooser, setChooser] = useState(false)
  const describedBy = `character-${character.id}`
  const variant = quiet ? 'default' : 'filled'
  return (
    <div className="party-draft">
      <p className="party-draft-note">
        <ScrollGlyph size={18} aria-hidden="true" />
        {t('roster.draft')}
      </p>
      {started ? (
        <Button
          component={Link}
          to={`${path}/create?mode=full`}
          variant={variant}
          aria-describedby={describedBy}
        >
          {t('roster.continueSheet')}
        </Button>
      ) : (
        <>
          {/* RYT-072: the three doors open over the party list. */}
          <Button
            variant={variant}
            aria-describedby={describedBy}
            aria-haspopup="dialog"
            onClick={() => setChooser(true)}
          >
            {t('roster.continueSheet')}
          </Button>
          <CreationChooser
            opened={chooser}
            onClose={() => setChooser(false)}
            name={character.name}
            characterPath={path}
          />
        </>
      )}
    </div>
  )
}
