import { useState } from 'react'
import { Button, Stack, Text, TextInput, Title } from '@mantine/core'
import { useQuery } from '@tanstack/react-query'
import { ChevronRight, Plus } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link, Navigate, useSearchParams } from 'react-router'
import { useAuth } from '@/features/auth'
import { QueryFeedback, showsData, StaleLine } from '@/features/campaigns'
import { focusWhenReady } from '@/shared/ui/focus-when-ready'
import { useMovingFocus } from '@/shared/ui/use-moving-focus'
import { EmptyPage } from '@/shared/ui/empty-page'
import { encountersQuery } from '../api'
import type { EncounterSummary } from '../domain/combat'
import { useRunner } from './helpers'
import { RunnerError } from './parts'
import { CrossedSwordsGlyph } from '@/shared/ui/glyphs/drawings/crossed-swords'
import { DragonGlyph } from '@/shared/ui/glyphs/drawings/dragon'

/** DM hub: the live encounter first, then prepared drafts, then history. The bestiary lives in
 * the DM Command Center (ADR 028); old `?tab=bestiary` links go there. */
export function EncounterList({ campaignId }: { campaignId: string }) {
  const { t } = useTranslation()
  const [params] = useSearchParams()
  const bestiaryPath = `/campaign/${campaignId}/members?panel=bestiary`
  if (params.get('tab') === 'bestiary') return <Navigate to={bestiaryPath} replace />
  return (
    <Stack gap="lg">
      <Encounters campaignId={campaignId} />
      <div className="combat-bestiary-link">
        <DragonGlyph size={28} />
        <Text size="sm">{t('combat.bestiaryLink.body')}</Text>
        <Button component={Link} to={bestiaryPath} variant="light">
          {t('combat.bestiaryLink.open')}
        </Button>
      </div>
    </Stack>
  )
}

function Encounters({ campaignId }: { campaignId: string }) {
  const { t } = useTranslation()
  const { state } = useAuth()
  const query = useQuery(encountersQuery(state.user!.id, campaignId))
  const { run, pending, error, trigger, clear } = useRunner(campaignId)
  const [name, setName] = useState('')
  // The first fight, also another DM's, takes the form from the invitation to its place over the list.
  const [field] = useMovingFocus<HTMLInputElement>()
  const all = query.data ?? []
  const live = all.filter((e) => e.status === 'initiative' || e.status === 'active')
  const drafts = all.filter((e) => e.status === 'draft')
  const ended = all.filter((e) => e.status === 'ended')
  const nothing = query.data !== undefined && all.length === 0
  const create = (
    <form
      className="combat-create"
      onSubmit={async (event) => {
        event.preventDefault()
        const value = name.trim()
        if (!value) return
        if (!(await run({ kind: 'create', name: value }))) return
        setName('')
        // Pressed with the button, the keyboard goes to the field for the next one.
        if (nothing) focusWhenReady('.combat-create input', { preventScroll: true })
      }}
    >
      <TextInput
        ref={field}
        label={t('combat.create.label')}
        placeholder={t('combat.create.placeholder')}
        value={name}
        maxLength={80}
        onChange={(event) => setName(event.currentTarget.value)}
      />
      <Button
        type="submit"
        leftSection={<Plus size={16} aria-hidden="true" />}
        disabled={pending || !name.trim()}
      >
        {t('combat.create.submit')}
      </Button>
    </form>
  )
  return (
    <Stack gap="lg">
      {/* Above the create form, so it is not read as that form's failure. */}
      <StaleLine queries={[query]} />
      {/* With nothing prepared yet it belongs to the invitation. */}
      {!query.isPending && !nothing && create}
      <RunnerError error={error} trigger={trigger} onClose={clear} />
      <QueryFeedback
        pending={query.isPending}
        error={!showsData(query)}
        cause={query.error}
        retry={() => void query.refetch()}
      />
      {nothing && (
        <EmptyPage
          painting="empty-pages/combat"
          title={t('combat.list.emptyTitle')}
          text={t('combat.list.empty')}
        >
          {create}
        </EmptyPage>
      )}
      {live.length > 0 && <EncounterGroup title={t('combat.list.live')} items={live} highlight />}
      {drafts.length > 0 && <EncounterGroup title={t('combat.list.drafts')} items={drafts} />}
      {ended.length > 0 && <EncounterGroup title={t('combat.list.ended')} items={ended} />}
    </Stack>
  )
}

export function EncounterGroup({
  title,
  items,
  highlight = false,
}: {
  title: string
  items: EncounterSummary[]
  highlight?: boolean
}) {
  const { t } = useTranslation()
  return (
    <section aria-label={title}>
      <Title order={2} className="combat-section-title">
        {title}
      </Title>
      <ul className="rows">
        {items.map((item) => (
          <li key={item.id} className="rows-line" data-current={highlight || undefined}>
            <Link
              to={item.id}
              className="rows-press"
              aria-label={t('combat.open', { name: item.name })}
            >
              <span className="rows-face">
                <CrossedSwordsGlyph size={24} />
              </span>
              <span className="rows-words">
                <span className="rows-name">{item.name}</span>
                <span className="rows-note tabular">
                  {[
                    t(`combat.status.${item.status}`),
                    item.status === 'active' && t('combat.round', { round: item.round }),
                    t('combat.combatants', { count: item.combatants }),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </span>
              {item.needs_initiative && (
                <span className="combat-mark-word">{t('combat.needsInitiative')}</span>
              )}
              <ChevronRight size={20} aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}
