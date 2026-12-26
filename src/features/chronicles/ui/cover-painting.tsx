import { useState } from 'react'
import { Title } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import { campaignPainting, useCampaign } from '@/features/campaigns'
import { artUrl } from '@/shared/ui/art-url'
import { NoteSlot } from '@/shared/ui/note-slot'
import type { CoverView } from '../domain/cover'
import { AddToChronicle } from './add-sheet'
import { authorName } from './words'

/**
 * The front of the book: the campaign's painting with the title on it. The band keeps its height
 * and its dark scrim whether the painting is there, on its way or lost, so the title never moves
 * and always reads.
 */
export function CoverPainting({ view }: { view: CoverView }) {
  const { t, i18n } = useTranslation()
  const campaign = useCampaign()
  const [lost, setLost] = useState(false)
  const names = view.kind === 'ready' ? view.authors.map((author) => authorName(t, author)) : []
  return (
    <header
      className={`cov-front dark-ground${view.kind === 'ready' && view.tall ? ' is-tall' : ''}`}
    >
      {!lost && (
        <img
          src={artUrl(`covers/${campaignPainting(campaign)}`)}
          alt=""
          decoding="async"
          fetchPriority="high"
          draggable={false}
          onError={() => setLost(true)}
        />
      )}
      <div className="cov-front-words">
        <Title order={1}>{t('module.chronicles')}</Title>
        {/* The line keeps its room while the book loads. */}
        <p>
          {names.length > 0 &&
            t('cover.by', { names: new Intl.ListFormat(i18n.language).format(names) })}
        </p>
      </div>
      <NoteSlot place="head" />
      {view.kind === 'ready' && view.add && <AddToChronicle episode={view.tell} />}
    </header>
  )
}
