import { useState } from 'react'
import { UnstyledButton } from '@mantine/core'
import { Check, ChevronRight, PenLine } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { useCampaign } from '@/features/campaigns'
import { relativeTime } from '@/shared/lib/relative-time'
import type { CoverEntry, CoverPart, Step, StepName, ToldEntry, UntoldEntry } from '../domain/cover'
import { entryPath, placePath, writeEpisodePath } from '../domain/episode-route'
import { PictureImage } from './picture-thumb'
import { authorName } from './words'

/** H2 A: the three first steps, on the thread where the episodes will hang. */
export function FirstSteps({
  steps,
  lead,
  tell,
}: {
  steps: Step[]
  /** The filled one, if any. */
  lead: StepName | null
  tell: number
}) {
  const { t, i18n } = useTranslation()
  const campaign = useCampaign()
  const [now] = useState(() => Date.now())
  const to = {
    told: writeEpisodePath(campaign.id, { episode: tell }),
    met: placePath(campaign.id, 'cast', true),
    photo: placePath(campaign.id, 'album', true),
  }
  return (
    <ol className="cov-thread cov-steps" aria-label={t('cover.steps')}>
      {steps.map(({ name, state, by, at }) => {
        const label = t(`cover.step.${name}`)
        const when = at && relativeTime(Date.parse(at), now, i18n.language)
        const who = by && authorName(t, by)
        return (
          <li
            key={name}
            className="cov-step"
            data-state={state}
            data-lead={name === lead || undefined}
          >
            <span className="cov-knot" aria-hidden="true">
              {state === 'done' && <Check size={16} />}
            </span>
            {state === 'done' ? (
              <span className="cov-step-words">
                <span>{label}</span>
                {/* In words as well: the tick alone says nothing to a screen reader. */}
                <small>
                  {!who
                    ? t('cover.step.done')
                    : when
                      ? `${t('cover.step.doneBy', { name: who })}, ${when}`
                      : t('cover.step.doneBy', { name: who })}
                </small>
              </span>
            ) : (
              <Link
                to={to[name]}
                className={name === lead ? 'btn btn-metal cov-step-words' : 'cov-step-words'}
              >
                <span>{label}</span>
                {name === 'told' && <small>{t('cover.step.toldHint')}</small>}
                <ChevronRight size={18} aria-hidden="true" />
              </Link>
            )}
          </li>
        )
      })}
    </ol>
  )
}

/** The hollow knot of an episode nobody has told: it opens the editor on that number. */
export function UntoldKnot({ entry }: { entry: UntoldEntry }) {
  const { t } = useTranslation()
  const campaign = useCampaign()
  return (
    <li className="cov-entry is-untold">
      <span className="cov-knot" aria-hidden="true">
        {entry.episode}
      </span>
      <div className="cov-entry-words">
        <Link to={entryPath(campaign.id, entry)!}>
          {t('cover.tell', { number: entry.episode })}
          <PenLine size={18} aria-hidden="true" />
        </Link>
        {entry.title && <p className="user-copy">{entry.title}</p>}
      </div>
    </li>
  )
}

function ToldKnot({ entry, detailed }: { entry: ToldEntry; detailed: boolean }) {
  const { t } = useTranslation()
  const campaign = useCampaign()
  const title = entry.title || t('chronicles.episodes.untitled')
  return (
    <li className={`cov-entry${detailed ? '' : ' is-title'}`}>
      <span className="cov-knot" aria-hidden="true">
        {entry.episode ?? '⁂'}
      </span>
      <div className="cov-entry-words">
        <Link
          to={entryPath(campaign.id, entry)!}
          className="user-copy"
          aria-label={
            entry.episode === null ? undefined : t('cover.knot', { number: entry.episode, title })
          }
        >
          {title}
        </Link>
        {detailed && <p className="user-copy">{entry.summary}</p>}
      </div>
      {detailed && entry.cover && (
        <span className="cov-thumb">
          <PictureImage path={entry.cover.thumb_path} alt="" />
        </span>
      )}
    </li>
  )
}

/** T1: the recap the DM wrote in the journal, read whole where it hangs. */
function RecapKnot({ text }: { text: string }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  return (
    <li className="cov-entry">
      <span className="cov-knot" aria-hidden="true">
        ⁂
      </span>
      <div className="cov-entry-words">
        <UnstyledButton aria-expanded={open} onClick={() => setOpen((was) => !was)}>
          {t('cover.oldRecap')}
        </UnstyledButton>
        <p className={`user-copy${open ? ' is-open' : ''}`}>{text}</p>
      </div>
    </li>
  )
}

const knot = (entry: CoverEntry, detailed: ReadonlySet<string>) =>
  entry.kind === 'recap' ? (
    <RecapKnot key="recap" text={entry.text} />
  ) : entry.kind === 'untold' ? (
    <UntoldKnot key={`untold-${entry.episode}`} entry={entry} />
  ) : (
    <ToldKnot key={entry.id} entry={entry} detailed={detailed.has(entry.id)} />
  )

/** The earlier episodes, newest first, under the parts of the book. */
export function EpisodeThread({
  parts,
  detailed,
}: {
  parts: CoverPart[]
  detailed: ReadonlySet<string>
}) {
  const { t } = useTranslation()
  return parts.map((part, index) => (
    <section key={`${part.id}-${index}`} className="cov-part">
      {part.title && <h3 className="user-copy">{part.title}</h3>}
      <ol reversed className="cov-thread" aria-label={part.title || t('cover.earlierEpisodes')}>
        {part.entries.map((entry) => knot(entry, detailed))}
      </ol>
    </section>
  ))
}
